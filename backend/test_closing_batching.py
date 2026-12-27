"""Batched Closing reads retain every integrity check on disposable data only."""
from datetime import datetime
import json
import os
from pathlib import Path
import subprocess
import sys
import unittest

from sqlalchemy import insert

import test_closing_reads as reads
import test_session_engine as fixtures
from database import SessionLocal, engine
from hsr_config import IST_TZ
import models


class ClosingBatchingTests(unittest.TestCase):
    setUp = fixtures.SessionEngineTests.setUp
    tearDown = fixtures.SessionEngineTests.tearDown
    call = fixtures.SessionEngineTests.call
    receipt = reads.ClosingReadTests.receipt
    metadata = reads.ClosingReadTests.metadata

    def counter(self, **changes):
        values = dict(date=datetime.now(IST_TZ).strftime("%d/%m/%Y, %H:%M:%S"),
            ts=self.now, items='[{"item":"QA Tea","qty":1,"price":20}]',
            total=20, payment_method="Cash", cancelled_at=0)
        values.update(changes)
        with SessionLocal() as db:
            row = models.FoodOnlyOrder(**values)
            db.add(row)
            db.commit()
            return row.id

    def test_empty_and_populated_statement_budgets(self):
        for populated, expected in ((False, 14), (True, 18)):
            if populated:
                for number in range(26):
                    self.metadata(self.receipt(), key=f"qa-batch-budget-{number}")
            with reads.statements() as statements:
                report = self.call("GET", "/reports/closing-report")
            self.assertTrue(report["reconciliation"]["ok"], report)
            self.assertEqual(len(statements), expected if engine.dialect.name == "postgresql" else expected - 2)
            self.assertEqual(sum("EXISTS" in query for query in statements), 1)
            self.assertEqual(sum("UNION ALL" in query for query in statements), 1)
            self.assertFalse(any(query.lstrip().upper().startswith(("INSERT", "UPDATE", "DELETE")) for query in statements))

    def seed_orphans(self, kinds):
        if "credit_ledger" in kinds:
            with SessionLocal() as db:
                db.add(models.Member(customer_id="QAORPHAN", name="QA Orphan", current_balance=30))
                db.commit()
        # Intentionally corrupt only the guarded local fixture; restore enforcement before reads.
        with engine.connect() as connection:
            try:
                if engine.dialect.name == "postgresql":
                    connection.exec_driver_sql("SET LOCAL session_replication_role = replica")
                else:
                    connection.exec_driver_sql("PRAGMA foreign_keys=OFF")
                    connection.commit()
                if "payments" in kinds:
                    connection.execute(insert(models.Payment).values(transaction_id=999991, method="Cash", amount=20, created_at=self.now))
                if "credit_ledger" in kinds:
                    connection.execute(insert(models.CreditLedger).values(transaction_id=999992,
                        member_id="QAORPHAN", entry_type="debit", amount=30, balance_after=30,
                        actor="qa", created_at=self.now))
                if "closed_session_frames" in kinds:
                    connection.execute(insert(models.ClosedSessionFrame), [
                        {"transaction_id": 999993}, {"transaction_id": None}])
                connection.commit()
            finally:
                connection.rollback()
                if engine.dialect.name == "sqlite":
                    connection.exec_driver_sql("PRAGMA foreign_keys=ON")
                    self.assertEqual(connection.exec_driver_sql("PRAGMA foreign_keys").scalar_one(), 1)
                else:
                    self.assertEqual(connection.exec_driver_sql("SHOW session_replication_role").scalar_one(), "origin")

    def assert_orphans(self, *kinds):
        self.seed_orphans(kinds)
        report = self.call("GET", "/reports/closing-report")
        issues = [row for row in report["reconciliation"]["errors"] if row["code"] == "orphan_ledger"]
        self.assertEqual([row["resource"] for row in issues], list(kinds))
        self.assertTrue(all(row["id"] is None for row in issues))
        self.assertFalse(report["can_close_day"])
        self.call("POST", "/reports/day-close", expected=409, json={"acknowledge_legacy": True})

    def test_payment_orphan_still_blocks_closing(self):
        self.assert_orphans("payments")

    def test_credit_orphan_still_blocks_closing(self):
        self.assert_orphans("credit_ledger")

    def test_frame_orphan_including_null_receipt_still_blocks_closing(self):
        self.assert_orphans("closed_session_frames")

    def test_all_orphan_kinds_are_reported_once_in_original_kind_order(self):
        self.assert_orphans("payments", "credit_ledger", "closed_session_frames")

    def seed_undated_matrix(self):
        expected = set()
        for model in (models.Transaction, models.FoodOnlyOrder):
            with SessionLocal() as db:
                for timestamp in (None, 0, -1):
                    for date in (None, "unverifiable", "20/11/2026, 02:59", "20/11/2026, 03:00:00"):
                        for total in (None, 0, -5, 20):
                            values = {"ts": timestamp, "date": date, "total": total}
                            if model is models.FoodOnlyOrder:
                                values["cancelled_at"] = self.now
                            row = model(**values)
                            db.add(row)
                            db.flush()
                            if total and date in (None, "unverifiable"):
                                expected.add((model.__tablename__, row.id))
                db.commit()
        return expected

    def test_undated_projection_preserves_kinds_amounts_and_cancelled_orders(self):
        expected = self.seed_undated_matrix()
        report = self.call("GET", "/reports/closing-report")
        issues = [row for row in report["reconciliation"]["errors"] if row["code"] == "undated_receipt"]
        self.assertEqual({(row["resource"], row["id"]) for row in issues}, expected)
        self.assertEqual(len(issues), len(expected))
        self.assertEqual([row["resource"] for row in issues],
            sorted([row["resource"] for row in issues], key=lambda kind: kind != "transactions"))
        self.assertFalse(report["can_close_day"])
        self.call("POST", "/reports/day-close", expected=409, json={"acknowledge_legacy": True})

    def test_legacy_rows_in_both_kinds_retain_three_am_boundaries(self):
        before = "01/01/2027, 02:59"
        after = "01/01/2027, 03:00:00"
        self.receipt(date=before, ts=None)
        self.receipt(date=after, ts=0, total=200)
        self.counter(date=before, ts=0)
        self.counter(date=after, ts=None, total=30, items='[{"item":"QA Tea","qty":1,"price":30}]')
        for day, expected in (("31/12/2026", 120), ("01/01/2027", 230)):
            report = self.call("GET", "/reports/closing-report", params={"day": day})
            self.assertEqual(report["reconciliation"]["receipt_total"], expected)
            self.assertTrue(report["reconciliation"]["ok"], report)
            self.assertFalse(any(row["code"] == "undated_receipt" for row in report["reconciliation"]["errors"]))

    def test_empty_day_keeps_venue_wide_member_validation(self):
        with SessionLocal() as db:
            db.add(models.Member(customer_id="QAUNBACKED", name="QA", current_balance=17))
            db.commit()
        with reads.statements() as statements:
            report = self.call("GET", "/reports/closing-report")
        self.assertTrue(any(row["code"] == "member_balance_mismatch" for row in report["reconciliation"]["errors"]))
        self.assertFalse(any("transaction_id IN" in query for query in statements))
        self.assertFalse(report["can_close_day"])

    def test_counter_only_day_still_checks_strict_receipt_metadata(self):
        order_id = self.counter(items="[]")
        self.metadata(order_id, kind="food_order", scope="admin:qa:/food/send", key="qa-batch-counter")
        with reads.statements() as statements:
            report = self.call("GET", "/reports/closing-report")
        issues = report["reconciliation"]["errors"]
        self.assertTrue(any(row["code"] == "food_lines_mismatch" and row["resource"] == "food_order" for row in issues))
        self.assertFalse(any("transaction_id IN" in query for query in statements))
        self.assertEqual(sum("FROM mutation_receipts" in query for query in statements), 1)

    def test_saved_snapshot_does_not_recalculate_the_batched_guards(self):
        self.call("POST", "/reports/day-close", json={})
        before = self.call("GET", "/reports/closing-report")
        self.counter(date="unverifiable", ts=0)
        with reads.statements() as statements:
            after = self.call("GET", "/reports/closing-report")
        self.assertEqual(after, before)
        self.assertFalse(any("EXISTS" in query or "UNION ALL" in query for query in statements))
        self.assertEqual(len(statements), 6 if engine.dialect.name == "postgresql" else 4)


class BenchmarkSafetyTests(unittest.TestCase):
    def test_benchmark_fixture_selects_disposable_database_before_engine_import(self):
        environment = {key: value for key, value in os.environ.items()
            if key not in {"HSR_TEST_DATABASE_URL", "APP_ENV", "RENDER", "ENVIRONMENT", "ENV"}}
        environment["DATABASE_URL"] = "intentionally-invalid-inherited-url"
        probe = subprocess.run([sys.executable, "-c",
            "import json,profile_closing_batching as p; import test_session_engine as f; "
            "print(json.dumps({'database':p.engine.dialect.name,'same_fixture_url':str(p.engine.url)==f.test_url,"
            "'temporary':f.temp_db is not None}))"], cwd=Path(__file__).parent,
            env=environment, capture_output=True, text=True, timeout=30)
        self.assertEqual(probe.returncode, 0, probe.stderr)
        self.assertEqual(json.loads(probe.stdout), {"database": "sqlite", "same_fixture_url": True, "temporary": True})


if __name__ == "__main__":
    unittest.main(verbosity=2)
