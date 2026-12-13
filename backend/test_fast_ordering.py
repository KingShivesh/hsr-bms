"""Fast ordering on guarded disposable fixtures, never production data."""
import json
import unittest
import uuid
import hashlib
import test_session_engine as fixture
from database import SessionLocal, engine, ensure_runtime_columns
from sqlalchemy import text
from deps import create_token
import models


class FastOrderingTests(unittest.TestCase):
    setUp = fixture.SessionEngineTests.setUp
    tearDown = fixture.SessionEngineTests.tearDown
    call = fixture.SessionEngineTests.call
    start = fixture.SessionEngineTests.start

    def hold(self, **extra):
        return self.call("POST", "/food/tickets/hold", json={"draft_key": uuid.uuid4().hex,
            "target": "counter", "items": [{"item": "QA Engine Tea", "qty": 2, "notes": "Less sugar"}], **extra})

    def send(self, **extra):
        return self.call("POST", "/food/order", json={"customer_name": "QA Counter", "items": [
            {"item": "QA Engine Tea", "qty": 2, "notes": "Extra ice"}], **extra})

    def test_hold_is_durable_and_has_no_financial_side_effects(self):
        held = self.hold()
        self.assertEqual(self.call("GET", "/food/tickets")["tickets"][0]["id"], held["id"])
        with SessionLocal() as db:
            for model in [models.FoodOnlyOrder, models.Transaction, models.Payment, models.CreditLedger, models.MutationReceipt]:
                self.assertEqual(db.query(model).count(), 0)

    def test_uncertain_hold_retry_is_one_draft(self):
        key = uuid.uuid4().hex
        first, retry = self.hold(draft_key=key), self.hold(draft_key=key)
        self.assertEqual(first, retry)
        with SessionLocal() as db:
            self.assertEqual(db.query(models.OrderTicket).count(), 1)

    def test_hold_update_and_send_guard_versions(self):
        held = self.hold()
        updated = self.hold(ticket_id=held["id"], ticket_version=held["version"])
        self.assertEqual(updated["version"], held["version"] + 1)
        self.call("POST", "/food/order", expected=409, json={"items": [{"item": "QA Engine Tea", "qty": 1}],
            "ticket_id": held["id"], "ticket_version": held["version"]})
        sent = self.send(ticket_id=updated["id"], ticket_version=updated["version"])
        self.assertEqual(sent["ticket"]["id"], held["id"])
        self.assertEqual(sent["ticket"]["status"], "new")
        self.assertEqual(sent["items"][0]["notes"], "Extra ice")

    def test_counter_send_replay_is_one_charge_and_one_ticket(self):
        body = {"items": [{"item": "QA Engine Tea", "qty": 2, "notes": "Less sugar"}]}
        replies = [self.client.post("/food/order", headers={"Idempotency-Key": "qa-fast-repeat-001"}, json=body) for _ in range(3)]
        self.assertTrue(all(r.status_code == 200 for r in replies))
        self.assertEqual(replies[0].json(), {key: value for key, value in replies[-1].json().items() if key != "idempotent"})
        with SessionLocal() as db:
            self.assertEqual(db.query(models.FoodOnlyOrder).count(), 1)
            self.assertEqual(db.query(models.OrderTicket).count(), 1)

    def test_table_batch_notes_atomicity_and_ticket_service(self):
        session = self.start()
        reply = self.call("POST", "/sessions/t1/food-order", json={"session_key": session["session_key"], "items": [
            {"item": "QA Engine Tea", "qty": 2, "notes": "Less sugar"}, {"item": "QA Engine Tea", "qty": 1, "notes": "Extra ice"}]})
        self.assertEqual(reply["food_total"], 60)
        ticket = reply["ticket"]
        for status in ["preparing", "ready", "served"]:
            ticket = self.call("PATCH", f"/food/tickets/{ticket['id']}", json={"version": ticket["version"], "status": status})
        with SessionLocal() as db:
            lines = json.loads(db.get(models.ActiveSession, "t1").food_items)
            self.assertTrue(all(row["served"] for row in lines))
            self.assertEqual([row["notes"] for row in lines], ["Less sugar", "Extra ice"])
            self.assertEqual(db.get(models.ActiveSession, "t1").food_total, 60)
            self.assertEqual(db.query(models.Transaction).count(), 0)

    def test_out_of_stock_rejects_whole_batch_and_leaves_hold_unbilled(self):
        session = self.start()
        with SessionLocal() as db:
            db.add(models.MenuItem(name="QA Sold Out", price=40, available=False))
            db.commit()
        held = self.hold(target="table", table_id="t1", session_key=session["session_key"], items=[{"item": "QA Sold Out", "qty": 1}])
        self.call("POST", "/sessions/t1/food-order", expected=400, json={"session_key": session["session_key"],
            "ticket_id": held["id"], "ticket_version": held["version"], "items": [{"item": "QA Engine Tea", "qty": 1}, {"item": "QA Sold Out", "qty": 1}]})
        with SessionLocal() as db:
            self.assertEqual(db.get(models.ActiveSession, "t1").food_total, 0)
            self.assertEqual(db.get(models.OrderTicket, held["id"]).status, "held")

    def test_held_table_follows_transfer_but_not_a_replacement_session(self):
        session = self.start()
        held = self.hold(target="table", table_id="t1", session_key=session["session_key"])
        self.call("POST", "/sessions/transfer/t1", json={"target_table_id": "t3", "session_key": session["session_key"]})
        moved = self.call("GET", "/food/tickets")["tickets"][0]
        self.assertEqual(moved["table_id"], "t3")
        self.assertGreater(moved["version"], held["version"])
        self.call("POST", "/sessions/t1/food-order", expected=409, json={"session_key": session["session_key"],
            "ticket_id": held["id"], "ticket_version": held["version"], "items": [{"item": "QA Engine Tea", "qty": 1}]})

    def test_status_conflict_does_not_skip_or_charge(self):
        ticket = self.send()["ticket"]
        self.call("PATCH", f"/food/tickets/{ticket['id']}", expected=409, json={"version": ticket["version"], "status": "served"})
        self.call("PATCH", f"/food/tickets/{ticket['id']}", json={"version": ticket["version"], "status": "preparing"})
        self.call("PATCH", f"/food/tickets/{ticket['id']}", expected=409, json={"version": ticket["version"], "status": "preparing"})
        with SessionLocal() as db:
            self.assertEqual(db.query(models.FoodOnlyOrder).count(), 1)

    def test_cancel_restore_counter_updates_ticket_without_duplicate_charge(self):
        order = self.send()
        self.call("DELETE", f"/food/orders/{order['id']}")
        self.assertEqual(self.call("GET", "/food/tickets")["tickets"][0]["status"], "cancelled")
        self.call("POST", f"/food/orders/{order['id']}/restore", json={})
        self.assertEqual(self.call("GET", "/food/tickets")["tickets"][0]["status"], "new")
        with SessionLocal() as db:
            self.assertEqual(db.query(models.FoodOnlyOrder).count(), 1)

    def test_discard_held_draft_cannot_cancel_a_sent_bill(self):
        held = self.hold()
        self.call("DELETE", f"/food/tickets/{held['id']}?version={held['version']}")
        sent = self.send()["ticket"]
        self.call("DELETE", f"/food/tickets/{sent['id']}?version={sent['version']}", expected=409)

    def test_notes_limits_and_low_stock_owner_boundary(self):
        self.call("POST", "/food/order", expected=422, json={"items": [{"item": "QA Engine Tea", "qty": 1, "notes": "x" * 241}]})
        body = {"old_name": "QA Engine Tea", "new_name": "QA Engine Tea", "price": 20, "low_stock": True}
        self.client.headers["Authorization"] = f"Bearer {create_token('qa-staff', 'staff')}"
        self.call("POST", "/settings/menu/update", expected=403, json=body)
        self.client.headers["Authorization"] = f"Bearer {create_token('qa-engine', 'admin')}"
        self.call("POST", "/settings/menu/update", json=body)
        self.assertTrue(self.call("GET", "/settings/menu")["QA Engine Tea"]["low_stock"])
        self.assertEqual(self.send()["total"], 40)

    def test_legacy_counter_receipt_still_replays_after_optional_fields_added(self):
        body = {"customer_name": "QA Legacy", "items": [{"item": "QA Engine Tea", "qty": 1}], "payment_method": "Cash"}
        old_payload = {**body, "items": [{**body["items"][0], "mrp": None}]}
        fingerprint = hashlib.sha256(json.dumps({"query": [], "body": old_payload}, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        response = {"ok": True, "id": 991, "total": 20, "items": [{"item": "QA Engine Tea", "qty": 1, "price": 20}], "payment_method": "Cash"}
        with SessionLocal() as db:
            db.add(models.MutationReceipt(scope="admin:qa-engine:/food/order", request_key="qa-legacy-retry-0001", payload_hash=fingerprint,
                response_json=json.dumps(response), resource_kind="food_order", resource_id="991", created_at=self.now))
            db.commit()
        replay = self.client.post("/food/order", headers={"Idempotency-Key": "qa-legacy-retry-0001"}, json=body)
        self.assertEqual(replay.status_code, 200, replay.text)
        self.assertTrue(replay.json()["idempotent"])
        self.assertEqual(replay.json()["id"], 991)
        with SessionLocal() as db:
            self.assertEqual(db.query(models.OrderTicket).count(), 0)

    def test_ticket_listing_scopes_pages_and_statuses(self):
        first = self.hold()
        second = self.hold()
        page = self.call("GET", "/food/tickets?status=held&limit=1")
        self.assertEqual(len(page["tickets"]), 1)
        self.assertTrue(page["has_more"])
        next_page = self.call("GET", "/food/tickets?status=held&limit=1&offset=1")["tickets"]
        self.assertEqual({page["tickets"][0]["id"], next_page[0]["id"]}, {first["id"], second["id"]})
        self.assertEqual(self.call("GET", "/food/tickets?session_key=not-this-session")["tickets"], [])

    def test_legacy_menu_upgrade_adds_false_flag_without_replacing_items(self):
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE menu_items DROP COLUMN low_stock"))
        ensure_runtime_columns()
        menu = self.call("GET", "/settings/menu")["QA Engine Tea"]
        self.assertEqual(menu["price"], 20)
        self.assertFalse(menu["low_stock"])

    def test_ticket_aware_aliases_share_atomic_handlers_and_replay(self):
        counter = {"items": [{"item": "QA Engine Tea", "qty": 1, "notes": "Extra ice"}]}
        first = self.client.post("/food/send", headers={"Idempotency-Key": "qa-new-send-repeat-01"}, json=counter)
        second = self.client.post("/food/send", headers={"Idempotency-Key": "qa-new-send-repeat-01"}, json=counter)
        self.assertEqual(first.status_code, 200, first.text)
        self.assertEqual(second.json()["ticket"]["id"], first.json()["ticket"]["id"])
        session = self.start()
        sent = self.call("POST", "/sessions/t1/send-food", json={"session_key": session["session_key"], "items": counter["items"]})
        self.assertEqual(sent["food_total"], 20)
        self.assertEqual(sent["items"][0]["notes"], "Extra ice")


if __name__ == "__main__":
    unittest.main(verbosity=2)
