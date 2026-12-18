"""Disposable navigation fixture. Refuses every other database."""
import json
import os
import sys
import time
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

if os.environ.get("DATABASE_URL") != "sqlite:////private/tmp/hsr-navigation-phase1-qa.db":
    raise SystemExit("Only the isolated navigation QA database is permitted")
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from main import app  # noqa: E402,F401
from database import Base, SessionLocal, engine  # noqa: E402
from deps import hash_password  # noqa: E402
from sqlalchemy import func, select  # noqa: E402
import models  # noqa: E402

cleanup = "--cleanup" in sys.argv
with engine.begin() as connection:
    for table in reversed(Base.metadata.sorted_tables):
        if cleanup and table.name == "settings":
            continue
        connection.execute(table.delete())
if not cleanup:
    now = time.time() * 1000
    with SessionLocal() as db:
        db.add(models.Settings(id=1, username="admin", password=hash_password("admin123"),
            staff_username="staff", staff_password=hash_password("staff123"),
            session_controls_json=json.dumps({"halfHourAlertsEnabled": False})))
        db.add(models.Member(customer_id="QA-NAV-1", name="QA Navigation Member", phone="9000000001"))
        for name, price, available in [("QA Tea", 20, True), ("QA Fries", 80, True), ("QA Sold Out", 40, False)]:
            db.add(models.MenuItem(name=name, price=price, category="QA Snacks", available=available))
        for table_id, paused in [("t1", False), ("t2", True)]:
            db.add(models.ActiveSession(table_id=table_id, session_key=uuid.uuid4().hex,
                rate=240, start_time=now-1200000, started_at=now-1200000,
                paused=paused, paused_at=now if paused else 0,
                elapsed_ms=1200000 if paused else 0, total_paused_ms=0,
                food_items="[]", food_total=0, players_json="[]", rate_multiplier=1))
        booking_time = (datetime.now(ZoneInfo("Asia/Kolkata")) + timedelta(minutes=30)).replace(tzinfo=None).isoformat(timespec="seconds")
        db.add(models.Booking(customer_name="QA Navigation Booking", table_id="t4", table_type="SNOOKER",
            booking_time=booking_time, duration_mins=60, status="booked"))
        db.commit()
with engine.connect() as connection:
    rows = {table.name: connection.scalar(select(func.count()).select_from(table)) for table in Base.metadata.sorted_tables}
business_rows = sum(count for name, count in rows.items() if name != "settings")
if cleanup:
    assert business_rows == 0, rows
print(json.dumps({"scope": "disposable local navigation QA", "cleanup": cleanup,
    "remaining_business_rows": business_rows, "qa_login_settings_rows": rows.get("settings", 0)}))
