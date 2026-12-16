"""Offline order guards on disposable databases; no schema change."""
import json
import time
import unittest
from datetime import datetime
from unittest.mock import patch
from zoneinfo import ZoneInfo
import test_session_engine as fixture
from database import SessionLocal
import models


class OrderRecoveryTests(unittest.TestCase):
    setUp = fixture.SessionEngineTests.setUp
    tearDown = fixture.SessionEngineTests.tearDown
    call = fixture.SessionEngineTests.call
    start = fixture.SessionEngineTests.start

    def body(self, **extra):
        return {"customer_name": "QA Recovery", "items": [{"item": "QA Engine Tea", "qty": 2}],
            "expected_total": 40, "submitted_at_ms": int(time.time() * 1000), **extra}

    def test_protocol_advertised(self):
        self.assertEqual(self.call("GET", "/ready")["order_recovery_version"], 1)

    def test_counter_replay_before_price_and_business_day_guards(self):
        body = self.body()
        headers = {"Idempotency-Key": "qa-recovery-counter-0001"}
        first = self.client.post("/food/send-saved", headers=headers, json=body)
        self.assertEqual(first.status_code, 200, first.text)
        with SessionLocal() as db:
            db.query(models.MenuItem).update({"price": 99, "available": False})
            db.commit()
        with patch("ordering.validate_recovered_order", side_effect=AssertionError("Replay must precede guards")):
            retry = self.client.post("/food/send-saved", headers=headers, json=body)
        self.assertEqual(retry.status_code, 200, retry.text)
        self.assertTrue(retry.json()["idempotent"])
        self.assertEqual(retry.json()["id"], first.json()["id"])
        with SessionLocal() as db:
            self.assertEqual(db.query(models.FoodOnlyOrder).count(), 1)
            self.assertEqual(db.query(models.OrderTicket).count(), 1)

    def test_price_change_rejects_without_records(self):
        self.call("POST", "/food/send-saved", expected=409, json=self.body(expected_total=20))
        with SessionLocal() as db:
            self.assertEqual(db.query(models.FoodOnlyOrder).count(), 0)
            self.assertEqual(db.query(models.MutationReceipt).count(), 0)

    def test_table_guard_rolls_back_all_appended_lines(self):
        session = self.start()
        body = self.body(session_key=session["session_key"], expected_total=20)
        self.call("POST", "/sessions/t1/send-saved-food", expected=409, json=body)
        with SessionLocal() as db:
            self.assertEqual(db.get(models.ActiveSession, "t1").food_total, 0)
            self.assertEqual(json.loads(db.get(models.ActiveSession, "t1").food_items), [])
            self.assertEqual(db.query(models.OrderTicket).count(), 0)

    def test_table_replay_is_bound_to_original_session_and_one_ticket(self):
        session = self.start()
        body = self.body(session_key=session["session_key"])
        headers = {"Idempotency-Key": "qa-recovery-table-000001"}
        for _ in range(3):
            response = self.client.post("/sessions/t1/send-saved-food", headers=headers, json=body)
            self.assertEqual(response.status_code, 200, response.text)
        self.call("POST", "/sessions/t2/send-saved-food", expected=409, json=body)
        with SessionLocal() as db:
            self.assertEqual(db.get(models.ActiveSession, "t1").food_total, 40)
            self.assertEqual(db.query(models.OrderTicket).count(), 1)

    def test_business_cutoff_future_and_old_submissions_reject(self):
        for timestamp in [int(time.time() * 1000) - 86400001, int(time.time() * 1000) + 120000]:
            self.call("POST", "/food/send-saved", expected=409, json=self.body(submitted_at_ms=timestamp))
        now = datetime.now(ZoneInfo("Asia/Kolkata")).replace(hour=3, minute=1, second=0)
        submitted = now.replace(hour=2, minute=59)
        with patch("ordering.time.time", return_value=now.timestamp()), patch("money.hsr_config.get_ist_now", return_value=now):
            self.call("POST", "/food/send-saved", expected=409, json=self.body(submitted_at_ms=int(submitted.timestamp() * 1000)))

    def test_legacy_fingerprint_still_replays_with_default_optional_fields(self):
        body = {"items": [{"item": "QA Engine Tea", "qty": 1}]}
        headers = {"Idempotency-Key": "qa-recovery-legacy-00001"}
        first = self.client.post("/food/send", headers=headers, json=body)
        second = self.client.post("/food/send", headers=headers, json={**body, "expected_total": None, "submitted_at_ms": None})
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertTrue(second.json()["idempotent"])

    def test_saved_endpoints_require_both_safety_fields(self):
        for path in ["/food/send-saved", "/sessions/t1/send-saved-food"]:
            self.call("POST", path, expected=428, json={"session_key": "qa", "items": [{"item": "QA Engine Tea", "qty": 1}]})

    def test_stale_tab_cannot_turn_old_draft_into_a_new_sale(self):
        body = self.body()
        headers = {"Idempotency-Key": "qa-stale-draft-lifetime-0001"}
        first = self.client.post("/food/send-saved", headers=headers, json=body)
        self.assertEqual(first.status_code, 200, first.text)
        stale = self.client.post("/food/send-saved", headers=headers, json={**body, "submitted_at_ms": body["submitted_at_ms"] + 1})
        self.assertEqual(stale.status_code, 409, stale.text)
        with SessionLocal() as db:
            self.assertEqual(db.query(models.FoodOnlyOrder).count(), 1)
            self.assertEqual(db.query(models.OrderTicket).count(), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
