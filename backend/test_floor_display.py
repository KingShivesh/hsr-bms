"""Read-only display projections and guarded movement on disposable databases."""
import unittest
import test_session_engine as fixture
from database import SessionLocal
from live_state import serialize_session, live_charge, table_frames
import models


class FloorDisplayTests(unittest.TestCase):
    setUp = fixture.SessionEngineTests.setUp
    tearDown = fixture.SessionEngineTests.tearDown
    call = fixture.SessionEngineTests.call
    start = fixture.SessionEngineTests.start
    tariffs = fixture.SessionEngineTests.tariffs
    peak = fixture.SessionEngineTests.peak

    def snapshot(self, elapsed=59_000):
        with SessionLocal() as db:
            session = db.get(models.ActiveSession, "t1")
            return serialize_session(db, session, now_ms=session.started_at + elapsed)

    def test_hourly_points_match_authoritative_rounding_tax_and_food(self):
        self.peak(1.25)
        with SessionLocal() as db:
            db.query(models.Settings).first().gst_percent = 18
            db.commit()
        self.start(rate=270)
        self.call("POST", "/sessions/t1/food", json={"item": "QA Engine Tea", "qty": 1})
        snapshot = self.snapshot()
        self.assertEqual(snapshot["display_projection"]["valid_for_ms"], 120_000)
        with SessionLocal() as db:
            session = db.get(models.ActiveSession, "t1")
            settings = db.query(models.Settings).first()
            frames = table_frames(db, session)
            for point in snapshot["display_projection"]["points"]:
                expected = live_charge(db, session, point["after_elapsed_ms"] + 1, settings, frames)
                self.assertEqual({key: point[key] for key in expected}, expected)
            self.assertEqual(db.query(models.Transaction).count(), 0)
            self.assertEqual(db.query(models.Payment).count(), 0)

    def test_minimum_duration_and_twelve_hour_cap_are_preserved(self):
        self.start()
        with SessionLocal() as db:
            db.query(models.Settings).first().min_session = 30
            db.commit()
        early = self.snapshot()
        self.assertTrue(all(point["total"] == early["running_total"] for point in early["display_projection"]["points"]))
        capped = self.snapshot(12 * 3600_000)
        self.assertTrue(all(point["total"] == capped["running_total"] for point in capped["display_projection"]["points"]))

    def test_paused_projection_does_not_advance(self):
        self.start()
        self.call("POST", "/sessions/pause/t1")
        self.assertEqual(self.snapshot()["display_projection"]["points"], [])

    def test_frame_and_package_have_no_time_projection(self):
        self.tariffs()
        self.start(tariff_mode="frame")
        self.assertEqual(self.snapshot()["display_projection"]["points"], [])
        with SessionLocal() as db:
            db.get(models.ActiveSession, "t1").tariff_mode = "package"
            db.get(models.ActiveSession, "t1").tariff_price = 500
            db.commit()
        snapshot = self.snapshot()
        self.assertEqual(snapshot["running_total"], 500)
        self.assertEqual(snapshot["display_projection"]["points"], [])

    def test_move_rejects_stale_source_without_mutating(self):
        self.start()
        self.call("POST", "/sessions/transfer/t1", expected=409, json={"target_table_id": "t2", "session_key": "qa-stale"})
        with SessionLocal() as db:
            self.assertIsNotNone(db.get(models.ActiveSession, "t1"))
            self.assertIsNone(db.get(models.ActiveSession, "t2"))

    def test_guarded_move_keeps_identity_food_and_existing_destination_rate_rule(self):
        started = self.start()
        self.call("POST", "/sessions/t1/food", json={"item": "QA Engine Tea", "qty": 1})
        self.call("POST", "/sessions/transfer/t1", json={"target_table_id": "t3", "session_key": started["session_key"]})
        with SessionLocal() as db:
            moved = db.get(models.ActiveSession, "t3")
            self.assertEqual(moved.session_key, started["session_key"])
            self.assertEqual(moved.food_total, 20)
            self.assertEqual(moved.rate, 270)
            self.assertEqual(moved.tariff_mode, "hourly")


if __name__ == "__main__":
    unittest.main(verbosity=2)
