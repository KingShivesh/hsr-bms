"""Closing query reuse, metadata coverage and locking on disposable fixtures only."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime
import json
import threading
import time
import unittest

import test_session_engine as fixtures
from database import SessionLocal, engine
from hsr_config import IST_TZ
from money import day_rows
from reconciliation import reconcile_day
from sqlalchemy import event, text
import models


@contextmanager
def statements():
    rows = []

    def record(_connection, _cursor, statement, _parameters, _context, _many):
        rows.append(statement)

    event.listen(engine, "before_cursor_execute", record)
    try:
        yield rows
    finally:
        event.remove(engine, "before_cursor_execute", record)


class ClosingReadTests(unittest.TestCase):
    setUp = fixtures.SessionEngineTests.setUp
    tearDown = fixtures.SessionEngineTests.tearDown
    call = fixtures.SessionEngineTests.call

    def receipt(self, method="Cash", total=100, **changes):
        data = dict(date=datetime.now(IST_TZ).strftime("%d/%m/%Y, %H:%M:%S"),
            ts=self.now, table_id="T1", customer_name="QA Closing", duration=60,
            play_charge=total, food_charge=0, gst_amt=0, total=total,
            payment_method=method, payment_status="credit" if method == "Credit" else "paid")
        data.update(changes)
        with SessionLocal() as db:
            row = models.Transaction(**data)
            db.add(row)
            db.flush()
            if method != "Credit" and total is not None:
                db.add(models.Payment(transaction_id=row.id, method=method,
                    amount=total, created_at=self.now))
            db.commit()
            return row.id

    def metadata(self, resource_id, *, kind="transaction", scope="admin:qa:/sessions/stop/t1", key="qa-closing-receipt"):
        with SessionLocal() as db:
            db.add(models.MutationReceipt(scope=scope, request_key=key,
                payload_hash="qa-fixture", response_json="{}", resource_kind=kind,
                resource_id=str(resource_id), created_at=self.now))
            db.commit()

    def test_shared_day_rows_match_standalone_reconciliation(self):
        cash = self.receipt()
        self.receipt("UPI", 200)
        self.receipt("Split", payment_split_json=json.dumps([
            {"method": "Cash", "amount": 40}, {"method": "UPI", "amount": 60}]))
        credit = self.receipt("Credit", member_id="QACREDIT")
        self.metadata(cash)
        self.metadata(credit, key="qa-closing-credit")
        with SessionLocal() as db:
            db.add(models.Member(customer_id="QACREDIT", name="QA Credit", current_balance=100))
            db.flush()
            db.add(models.CreditLedger(transaction_id=credit, member_id="QACREDIT",
                amount=100, balance_after=100, entry_type="debit", actor="qa", created_at=self.now))
            db.add_all([
                models.FoodOnlyOrder(date=datetime.now(IST_TZ).strftime("%d/%m/%Y, %H:%M:%S"),
                    ts=self.now, items='[{"item":"QA Tea","qty":1,"price":20}]', total=20, payment_method="Cash"),
                models.FoodOnlyOrder(date=datetime.now(IST_TZ).strftime("%d/%m/%Y, %H:%M:%S"),
                    ts=self.now, items="[]", total=999, payment_method="Cash", cancelled_at=self.now),
            ])
            db.commit()
        with SessionLocal() as db:
            standalone = reconcile_day(db)
            shared = reconcile_day(db, transactions=day_rows(db, models.Transaction),
                counter_orders=day_rows(db, models.FoodOnlyOrder))
        self.assertEqual(shared, standalone)
        self.assertTrue(shared["ok"], shared)
        self.assertEqual(shared["receipt_total"], 520)
        self.assertEqual(shared["payment_breakdown"], {"Cash": 160, "UPI": 260, "Card": 0, "Credit": 100})
        report = self.call("GET", "/reports/closing-report")
        self.assertEqual(report["reconciliation"], shared)
        self.assertEqual(report["food_only_revenue"], 20)

    def test_empty_supplied_rows_are_not_reloaded(self):
        self.receipt()
        with SessionLocal() as db:
            result = reconcile_day(db, transactions=[], counter_orders=[])
        self.assertEqual(result["transactions_checked"], 0)
        self.assertEqual(result["receipt_total"], 0)

    def test_metadata_kind_and_every_matching_scope_are_preserved(self):
        tid = self.receipt()
        self.metadata(tid, kind="food_order", key="qa-wrong-kind")
        with SessionLocal() as db:
            db.query(models.Payment).delete()
            db.commit()
            result = reconcile_day(db)
        self.assertTrue(result["ok"])
        self.assertIn("missing_payment", [row["code"] for row in result["warnings"]])
        self.metadata(tid)
        with SessionLocal() as db:
            result = reconcile_day(db)
        self.assertIn("missing_payment", [row["code"] for row in result["errors"]])
        with SessionLocal() as db:
            db.add(models.Payment(transaction_id=tid, method="Cash", amount=100, created_at=self.now))
            db.commit()
        self.metadata(tid, scope="admin:qa:/sessions/checkout/t1", key="qa-fast-scope")
        with SessionLocal() as db:
            result = reconcile_day(db)
        self.assertIn("payment_allocation_mismatch", [row["code"] for row in result["errors"]])

    def test_report_queries_each_day_dataset_once_and_batches_metadata(self):
        for _ in range(26):
            tid = self.receipt()
            self.metadata(tid, key=f"qa-metadata-{tid}")
        self.metadata(999999, key="qa-unrelated-metadata")
        with statements() as sql:
            report = self.call("GET", "/reports/closing-report")
        self.assertTrue(report["reconciliation"]["ok"], report)
        selects = [query for query in sql if query.lstrip().upper().startswith("SELECT")]
        self.assertEqual(len([query for query in selects if "FROM transactions" in query
            and "transactions.ts >=" in query]), 1)
        self.assertEqual(len([query for query in selects if "FROM food_only_orders" in query
            and "food_only_orders.ts >=" in query]), 1)
        metadata = [query for query in selects if "FROM mutation_receipts" in query]
        self.assertEqual(len(metadata), 1)
        self.assertIn("resource_id IN", metadata[0])
        self.assertNotIn("response_json", metadata[0])
        if engine.dialect.name == "sqlite":
            self.assertEqual(len(selects), 15)
        self.assertFalse(any(query.lstrip().upper().startswith(("INSERT", "UPDATE", "DELETE")) for query in sql))

    def test_empty_day_retains_global_guards_without_receipt_metadata_query(self):
        with statements() as sql:
            report = self.call("GET", "/reports/closing-report")
        selects = [query for query in sql if query.lstrip().upper().startswith("SELECT")]
        self.assertFalse(any("FROM mutation_receipts" in query for query in selects))
        orphan_checks = [query for query in selects if "LEFT OUTER JOIN transactions" in query]
        self.assertEqual(len(orphan_checks), 1)
        self.assertEqual(orphan_checks[0].count("LEFT OUTER JOIN transactions"), 3)
        self.assertEqual(orphan_checks[0].count("EXISTS"), 3)
        self.assertEqual(sum("UNION ALL" in query for query in selects), 1)
        self.assertTrue(any("FROM credit_ledger ORDER BY" in " ".join(query.split()) for query in selects))
        self.assertTrue(any("FROM members" in query for query in selects))
        self.assertEqual(report["reconciliation"]["transactions_checked"], 0)
        if engine.dialect.name == "sqlite":
            self.assertEqual(len(selects), 11)

    def test_malformed_undated_and_credit_guards_still_block_close(self):
        self.receipt(total=None)
        self.receipt(date="unverifiable", ts=0)
        with SessionLocal() as db:
            db.add(models.Member(customer_id="QAUNBACKED", name="QA", current_balance=10))
            db.commit()
        report = self.call("GET", "/reports/closing-report")
        codes = {row["code"] for row in report["reconciliation"]["errors"]}
        self.assertTrue({"invalid_receipt_amount", "undated_receipt", "member_balance_mismatch"} <= codes, codes)
        self.assertFalse(report["can_close_day"])
        self.call("POST", "/reports/day-close", expected=409, json={"acknowledge_legacy": True})

    def test_three_am_day_selection_reuses_the_correct_rows(self):
        before = datetime(2027, 1, 1, 2, 59, 59, tzinfo=IST_TZ)
        after = datetime(2027, 1, 1, 3, 0, 0, tzinfo=IST_TZ)
        self.receipt(date=before.strftime("%d/%m/%Y, %H:%M:%S"), ts=before.timestamp() * 1000)
        self.receipt(total=200, date=after.strftime("%d/%m/%Y, %H:%M:%S"), ts=after.timestamp() * 1000)
        for day, expected in [("31/12/2026", 100), ("01/01/2027", 200)]:
            report = self.call("GET", f"/reports/closing-report?day={day}")
            self.assertEqual(report["total_revenue"], expected)
            self.assertEqual(report["reconciliation"]["receipt_total"], expected)

    def test_closed_snapshot_stays_immutable(self):
        self.receipt()
        self.call("POST", "/reports/day-close", json={})
        before = self.call("GET", "/reports/closing-report")
        with SessionLocal() as db:
            db.query(models.Transaction).one().total = 999
            db.commit()
        with statements() as sql:
            after = self.call("GET", "/reports/closing-report")
        self.assertEqual(after, before)
        self.assertFalse(after["can_close_day"])
        self.assertFalse(any("FROM mutation_receipts" in query for query in sql))

    @unittest.skipUnless(engine.dialect.name == "postgresql", "Actual PostgreSQL advisory-lock check")
    def test_read_report_still_waits_for_the_venue_mutation_lock(self):
        started = threading.Event()

        def read():
            started.set()
            return self.client.get("/reports/closing-report")

        with ThreadPoolExecutor(max_workers=1) as pool:
            with engine.connect() as connection:
                transaction = connection.begin()
                connection.execute(text("SELECT pg_advisory_xact_lock(48535201)"))
                pending = pool.submit(read)
                self.assertTrue(started.wait(2))
                time.sleep(0.2)
                self.assertFalse(pending.done(), "Report bypassed the existing mutation lock")
                transaction.rollback()
            response = pending.result(timeout=10)
        self.assertEqual(response.status_code, 200, response.text)

    def test_report_sale_and_close_share_serialized_financial_state(self):
        def sale():
            return self.client.post("/food/order", headers={"Idempotency-Key": "qa-closing-race-sale"},
                json={"customer_name": "QA", "items": [{"item": "QA Engine Tea", "qty": 1}], "payment_method": "Cash"})

        with ThreadPoolExecutor(max_workers=3) as pool:
            report = pool.submit(self.client.get, "/reports/closing-report")
            order = pool.submit(sale)
            close = pool.submit(self.client.post, "/reports/day-close", json={})
            report, order, close = report.result(), order.result(), close.result()
        self.assertEqual(report.status_code, 200, report.text)
        self.assertEqual(close.status_code, 200, close.text)
        self.assertIn(order.status_code, [200, 409], order.text)
        final = self.call("GET", "/reports/closing-report")
        self.assertEqual(final["cash_total"], 20 if order.status_code == 200 else 0)
        self.assertTrue(final["day_close"]["closed"])
        self.assertFalse(final["can_close_day"])
        self.assertEqual(final, self.call("GET", "/reports/closing-report"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
