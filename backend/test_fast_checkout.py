"""Atomic checkout regressions, only on guarded disposable databases."""
import hashlib
import json
import time
import unittest
import uuid
from unittest.mock import patch
import test_session_engine as fixture
from database import SessionLocal, engine, ensure_runtime_columns
from sqlalchemy import text
from money import record_business_date
from reconciliation import reconcile_day
import models

class FastCheckoutTests(unittest.TestCase):
    setUp = fixture.SessionEngineTests.setUp
    tearDown = fixture.SessionEngineTests.tearDown
    call = fixture.SessionEngineTests.call
    start = fixture.SessionEngineTests.start

    def body(self, method="Cash", **extra):
        self.start()
        with SessionLocal() as db:
            db.get(models.ActiveSession,"t1").rate=240
            db.commit()
        self.now += 3600000
        quote = self.call("GET", "/sessions/quote/t1")
        return {"session_key":quote["session_key"],"closed_at_ms":quote["session_ended_at"],"checkout_token_value":quote["checkout_token"],
            "expected_total":quote["tot"],"payment_method":method,"cash_tendered":300,**extra}

    def close(self, body, expected=200):
        return self.call("POST", "/sessions/checkout/t1", expected=expected, json=body)

    def no_money(self):
        with SessionLocal() as db:
            self.assertEqual(db.query(models.Transaction).count(),0)
            self.assertEqual(db.query(models.Payment).count(),0)
            self.assertEqual(db.query(models.CreditLedger).count(),0)
            self.assertEqual(db.query(models.MutationReceipt).filter_by(resource_kind="transaction").count(),0)
            self.assertIsNotNone(db.get(models.ActiveSession,"t1"))

    def test_cash_change_is_saved_on_receipt_ledger_and_reprint(self):
        result=self.close(self.body())
        self.assertEqual(result["tot"],240)
        self.assertEqual(result["payment_details"],[{"method":"Cash","amount":240,"tendered":300,"change":60}])
        history=self.call("GET","/reports/history")
        self.assertEqual(history[0]["payment_details"],result["payment_details"])
        with SessionLocal() as db:
            self.assertTrue(reconcile_day(db,record_business_date(db.query(models.Transaction).one()))["ok"])

    def test_upi_requires_staff_acknowledgement_not_a_bank_assertion(self):
        body=self.body("UPI")
        self.close(body,422);self.no_money()
        reply=self.close({**body,"upi_received":True,"payment_reference":"QA-UPI-3"})
        self.assertEqual(reply["payment_details"],[{"method":"UPI","amount":240,"received":True,"reference":"QA-UPI-3"}])

    def test_split_reconciles_cash_upi_and_never_member_debt(self):
        reply=self.close(self.body("Split",payment_split=[{"method":"Cash","amount":80},{"method":"UPI","amount":160}],upi_received=True))
        self.assertEqual(reply["payment_status"],"paid")
        with SessionLocal() as db:
            self.assertEqual(db.query(models.Payment).count(),1)
            self.assertEqual(db.query(models.CreditLedger).count(),0)
            report=reconcile_day(db,record_business_date(db.query(models.Transaction).one()))
            self.assertTrue(report["ok"],report)
            self.assertEqual(report["payment_breakdown"],{"Cash":80,"UPI":160,"Card":0,"Credit":0})

    def test_invalid_split_never_creates_partial_financial_rows(self):
        body=self.body("Split",upi_received=True)
        for parts in [[{"method":"Cash","amount":80},{"method":"UPI","amount":159}],
            [{"method":"Cash","amount":240},{"method":"UPI","amount":0}],
            [{"method":"Cash","amount":120},{"method":"Cash","amount":120}],
            [{"method":"Credit","amount":80},{"method":"UPI","amount":160}],
            [{"method":"Cash","amount":True},{"method":"UPI","amount":239}],
            [{"method":"Cash","amount":80.5},{"method":"UPI","amount":159.5}]]:
            self.close({**body,"payment_split":parts},422);self.no_money()

    def test_short_invalid_and_boolean_cash_are_rejected(self):
        body=self.body()
        for value in [239,-1,True,240.5,"300"]:
            self.close({**body,"cash_tendered":value},422);self.no_money()

    def test_credit_requires_member_and_records_only_debt(self):
        body=self.body("Credit")
        self.close(body,422);self.no_money()
        with SessionLocal() as db:
            db.add(models.Member(customer_id="CUSFAST3",name="QA Checkout Credit"));db.commit()
        reply=self.close({**body,"customer":{"member_id":"CUSFAST3","recalculate_rate":False}})
        self.assertEqual(reply["payment_status"],"credit")
        with SessionLocal() as db:
            self.assertEqual(db.query(models.Member).filter_by(customer_id="CUSFAST3").one().current_balance,240)
            self.assertEqual(db.query(models.CreditLedger).one().amount,240)
            self.assertEqual(db.query(models.Payment).count(),0)

    def test_duplicate_submission_and_changed_payload_key_are_guarded(self):
        body=self.body()
        headers={"Idempotency-Key":"qa-checkout-same-0001"}
        first=self.client.post("/sessions/checkout/t1",headers=headers,json=body)
        retry=self.client.post("/sessions/checkout/t1",headers=headers,json=body)
        changed=self.client.post("/sessions/checkout/t1",headers=headers,json={**body,"cash_tendered":500})
        self.assertEqual(first.status_code,200)
        self.assertEqual(retry.status_code,200)
        self.assertTrue(retry.json()["idempotent"])
        self.assertEqual(changed.status_code,409)
        with SessionLocal() as db:
            self.assertEqual(db.query(models.Transaction).count(),1)
            self.assertEqual(db.query(models.Payment).count(),1)

    def test_rollback_keeps_session_open_and_no_money_or_intent(self):
        body=self.body("Split",payment_split=[{"method":"Cash","amount":80},{"method":"UPI","amount":160}],upi_received=True)
        with patch("routers.sessions.archive_closed_frames",side_effect=RuntimeError("QA forced rollback")):
            self.close(body,500)
        self.no_money()

    def test_stale_total_and_held_order_block_checkout(self):
        body=self.body()
        self.close({**body,"expected_total":239},409);self.no_money()
        with SessionLocal() as db:
            db.add(models.OrderTicket(id=uuid.uuid4().hex,target="table",table_id="t1",session_key=body["session_key"],created_at=self.now,updated_at=self.now,status="held",version=1,items_json="[]"));db.commit()
        self.close(body,409);self.no_money()

    def test_legacy_proposal_receipt_fingerprint_replays_without_new_fields(self):
        body=self.body();body.pop("expected_total");body.pop("cash_tendered")
        old={"customer":None,"time_override":None,"session_key":body["session_key"],"closed_at_ms":body["closed_at_ms"],"checkout_token_value":body["checkout_token_value"],"payment_method":"Cash","payment_reference":"","expected_total":None,"discount_type":"none","discount_value":0}
        digest=hashlib.sha256(json.dumps({"query":[],"body":old},sort_keys=True,separators=(",",":")).encode()).hexdigest()
        with SessionLocal() as db:
            db.add(models.MutationReceipt(scope="admin:qa-engine:/sessions/stop/t1",request_key="qa-old-close-key-0001",payload_hash=digest,response_json=json.dumps({"ok":True,"tot":240}),resource_kind="transaction",resource_id="991",created_at=self.now));db.commit()
        r=self.client.post("/sessions/stop/t1",headers={"Idempotency-Key":"qa-old-close-key-0001"},json=body)
        self.assertEqual(r.status_code,200,r.text)
        self.assertTrue(r.json()["idempotent"])

    def test_allocation_corruption_blocks_daily_close(self):
        self.close(self.body())
        with SessionLocal() as db:
            row=db.query(models.Transaction).one();day=record_business_date(row)
            db.query(models.Payment).one().allocation_json='[{"method":"Cash","amount":240,"tendered":300,"change":61}]';db.commit()
            report=reconcile_day(db,day)
            self.assertIn("payment_allocation_mismatch",[e["code"] for e in report["errors"]])

    def test_upgrade_keeps_existing_payment_and_adds_empty_legacy_details(self):
        body=self.body()
        self.call("POST","/sessions/stop/t1",json=body)
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE payments DROP COLUMN allocation_json"))
        ensure_runtime_columns()
        with SessionLocal() as db:
            self.assertEqual(db.query(models.Payment).one().allocation_json,"[]")
            self.assertTrue(reconcile_day(db,record_business_date(db.query(models.Transaction).one()))["ok"])

if __name__=="__main__":
    unittest.main(verbosity=2)
