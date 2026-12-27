"""Timing isolation, value exclusion and unchanged SQL on disposable databases."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import json
import os
import threading
import time
import unittest
from unittest.mock import patch
from uuid import UUID

import test_session_engine as fixtures
import test_closing_reads as closing_reads
import closing_timing as timing
from database import SessionLocal, engine
from sqlalchemy import event, text
from sqlalchemy.exc import TimeoutError


@contextmanager
def capture():
    with patch.object(timing.logger, "info") as logged:
        rows = []
        yield rows
        rows.extend(json.loads(call.args[1]) for call in logged.call_args_list)


class ClosingTimingTests(unittest.TestCase):
    tearDown = fixtures.SessionEngineTests.tearDown
    call = fixtures.SessionEngineTests.call
    receipt = closing_reads.ClosingReadTests.receipt
    metadata = closing_reads.ClosingReadTests.metadata

    def setUp(self):
        fixtures.SessionEngineTests.setUp(self)
        import models
        with SessionLocal() as db:
            db.add(models.SecurityControl(manager_pin_hash="", require_pin_for_resets=False, alert_unbilled_minutes=10))
            db.commit()

    def request(self, enabled, path="/reports/closing-report", **kwargs):
        with patch.dict(os.environ, {"HSR_CLOSING_TIMING": str(int(enabled))}), closing_reads.statements() as sql, capture() as logs:
            response = self.client.get(path, **kwargs)
        return response, sql, logs

    def test_response_sql_and_read_only_behavior_are_identical(self):
        for populated in (False, True):
            if populated:
                receipt = self.receipt(customer_name="PRIVATE_CUSTOMER", payment_reference="PRIVATE_PAYMENT")
                self.metadata(receipt)
            for path in ("/reports/closing-report", "/reports/closing-insights"):
                before, before_sql, disabled = self.request(False, path)
                after, after_sql, logs = self.request(True, path)
                self.assertEqual(after.status_code, 200, after.text)
                self.assertEqual(after.content, before.content)
                self.assertEqual(after_sql, before_sql)
                self.assertEqual(disabled, [])
                self.assertEqual(len(logs), 1)
                self.assertEqual(logs[0]["cursor_calls"], len(after_sql))
                self.assertEqual(logs[0]["cursor_errors"], 0)
                self.assertEqual(logs[0]["connection_attempts"], 2)
                self.assertEqual(logs[0]["connection_failures"], 0)
                self.assertEqual(logs[0]["request_id"], after.headers["x-request-id"])
                self.assertFalse(any(q.lstrip().upper().startswith(("INSERT", "UPDATE", "DELETE")) for q in after_sql))

    def test_log_schema_never_contains_values_or_untrusted_headers(self):
        self.receipt(customer_name="PRIVATE_CUSTOMER", payment_reference="PRIVATE_PAYMENT", total=9876543)
        response, _, logs = self.request(True,
            headers={"X-Client-Request-Id": "PRIVATE_HEADER"}, params={"ignored": "PRIVATE_QUERY"})
        self.assertEqual(response.status_code, 200)
        row = logs[0]
        self.assertEqual(set(row), {
            "event", "version", "trace_id", "request_id", "route", "status", "total_ms",
            "response_ready_ms", "after_handler_to_response_ms", "connection_acquire_upper_ms",
            "connection_attempts", "connection_failures", "cursor_calls", "cursor_errors",
            "cursor_ms", "phases", "cursors",
        })
        self.assertIsNone(row["request_id"])
        UUID(row["trace_id"])
        self.assertTrue(set(row["phases"]) <= timing._phases)
        self.assertTrue(set(row["cursors"]) <= timing._phases)
        raw = json.dumps(row)
        for forbidden in ("PRIVATE_", "9876543", "qa-engine", "Bearer", "SELECT", "password", "token_digest", "sqlite", "postgresql"):
            self.assertNotIn(forbidden, raw)

    def test_scope_is_exact_and_error_responses_still_have_one_record(self):
        for path in ("/health", "/reports/summary", "/reports/closing-report-other"):
            _, _, logs = self.request(True, path)
            self.assertEqual(logs, [])
        with capture() as logs:
            response = self.client.post("/reports/day-close", json={})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(logs, [])
        response, _, logs = self.request(True, params={"day": "invalid"})
        self.assertEqual(response.status_code, 422)
        self.assertEqual(len(logs), 1)
        self.assertEqual(logs[0]["status"], 422)
        self.assertIn("db_cleanup", logs[0]["phases"])
        self.client.headers.pop("Authorization")
        response, _, logs = self.request(True)
        self.assertEqual(response.status_code, 401)
        self.assertEqual(len(logs), 1)
        self.assertEqual(logs[0]["cursor_calls"], 0)

    def test_logging_failure_cannot_fail_the_report(self):
        before, _, _ = self.request(False)
        with patch.object(timing.logger, "info", side_effect=RuntimeError("PRIVATE_LOGGER_FAILURE")):
            response = self.client.get("/reports/closing-report")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), before.json())

    def test_concurrent_requests_do_not_mix_or_leak_profiles(self):
        with capture() as logs, ThreadPoolExecutor(max_workers=4) as pool:
            responses = list(pool.map(lambda _: self.client.get("/reports/closing-report"), range(12)))
        self.assertTrue(all(response.status_code == 200 for response in responses))
        self.assertEqual(len(logs), 12)
        self.assertEqual(len({row["trace_id"] for row in logs}), 12)
        self.assertEqual({row["request_id"] for row in logs}, {r.headers["x-request-id"] for r in responses})
        self.assertEqual(len({row["cursor_calls"] for row in logs}), 1)
        self.assertTrue(all(row["connection_attempts"] == 2 for row in logs))
        self.assertIsNone(timing._current.get())
        _, _, unrelated = self.request(True, "/health")
        self.assertEqual(unrelated, [])

    def test_connection_checkout_delay_is_measured_without_extra_calls(self):
        def delayed_checkout(*_):
            if timing._current.get() is not None:
                time.sleep(0.025)

        event.listen(engine, "checkout", delayed_checkout)
        try:
            response, _, logs = self.request(True)
        finally:
            event.remove(engine, "checkout", delayed_checkout)
        self.assertEqual(response.status_code, 200)
        self.assertGreaterEqual(logs[0]["connection_acquire_upper_ms"], 45)
        self.assertEqual(logs[0]["connection_attempts"], 2)
        print(f"checkout injection: attempts=2 acquire_upper_ms={logs[0]['connection_acquire_upper_ms']}")

    def test_cursor_delays_are_attributed_to_the_query_group(self):
        def slow_cursor(*_):
            if timing._phase.get() == "orphan_checks":
                time.sleep(0.015)

        event.listen(engine, "before_cursor_execute", slow_cursor)
        try:
            response, _, logs = self.request(True)
        finally:
            event.remove(engine, "before_cursor_execute", slow_cursor)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(logs[0]["cursors"]["orphan_checks"]["calls"], 3)
        self.assertGreaterEqual(logs[0]["cursors"]["orphan_checks"]["ms"], 40)
        print(f"cursor injection: calls=3 orphan_cursor_ms={logs[0]['cursors']['orphan_checks']['ms']}")

    def test_database_exception_is_counted_but_its_text_is_not_recorded(self):
        sample = timing.Timing("report")
        token = timing._current.set(sample)
        try:
            with self.assertRaises(Exception), SessionLocal() as db, timing.timing_phase("snapshot"):
                db.execute(text("SELECT * FROM qa_private_missing_relation"))
        finally:
            timing._current.reset(token)
        payload = sample.payload(500, None, None)
        self.assertEqual(payload["cursor_calls"], 1 + int(engine.dialect.name == "postgresql"))
        self.assertEqual(payload["cursor_errors"], 1)
        self.assertNotIn("qa_private_missing_relation", json.dumps(payload))

    def test_nested_phase_times_are_not_presented_as_additive(self):
        sample = timing.Timing("report")
        token = timing._current.set(sample)
        try:
            with timing.timing_phase("handler"):
                with timing.timing_phase("reconciliation"):
                    time.sleep(0.02)
        finally:
            timing._current.reset(token)
        phases = sample.payload(200, None, None)["phases"]
        self.assertGreaterEqual(phases["handler"]["ms"], phases["reconciliation"]["ms"])
        self.assertLess(phases["handler"]["self_ms"], phases["handler"]["ms"] - 15)
        self.assertIsNone(timing._span.get())

    def test_connection_failure_is_timed_without_logging_exception_values(self):
        def exhausted():
            time.sleep(0.02)
            raise TimeoutError("PRIVATE_POOL_FAILURE")

        with capture() as logs, patch.object(engine.pool, "connect", side_effect=exhausted):
            response = self.client.get("/reports/closing-report")
        self.assertEqual(response.status_code, 500)
        self.assertEqual(len(logs), 1)
        self.assertEqual(logs[0]["connection_attempts"], 1)
        self.assertEqual(logs[0]["connection_failures"], 1)
        self.assertGreaterEqual(logs[0]["connection_acquire_upper_ms"], 18)
        self.assertNotIn("PRIVATE_POOL_FAILURE", json.dumps(logs))

    def test_reinstalling_observers_does_not_duplicate_counts(self):
        before, _, before_logs = self.request(True)
        timing.install_database_timing(engine, SessionLocal)
        timing.install_database_timing(engine, SessionLocal)
        after, _, after_logs = self.request(True)
        self.assertEqual(after.content, before.content)
        self.assertEqual(after_logs[0]["cursor_calls"], before_logs[0]["cursor_calls"])
        self.assertEqual(after_logs[0]["connection_attempts"], 2)

    @unittest.skipUnless(engine.dialect.name == "postgresql", "Requires actual PostgreSQL lock wait")
    def test_advisory_wait_and_transaction_setup_are_separate_cursor_groups(self):
        entered = threading.Event()

        def report():
            entered.set()
            return self.client.get("/reports/closing-report")

        with capture() as logs, ThreadPoolExecutor(max_workers=1) as pool:
            with engine.begin() as holder:
                holder.execute(text("SELECT pg_advisory_xact_lock(48535201)"))
                pending = pool.submit(report)
                self.assertTrue(entered.wait(2))
                time.sleep(0.2)
                self.assertFalse(pending.done())
            self.assertEqual(pending.result(timeout=10).status_code, 200)
        row = logs[0]
        self.assertGreaterEqual(row["cursors"]["venue_lock"]["ms"], 150)
        self.assertEqual(row["cursors"]["venue_lock"]["calls"], 1)
        self.assertEqual(row["cursors"]["transaction_setup"]["calls"], 2)
        self.assertEqual(engine.pool.checkedout(), 0)
        print(f"advisory wait: lock_cursor_ms={row['cursors']['venue_lock']['ms']} setup_calls=2 checked_out=0")


if __name__ == "__main__":
    unittest.main(verbosity=2)
