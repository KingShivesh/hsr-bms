"""Hard-guarded disposable Phase 4 fixtures, never production."""
import json
import os
import sys
import time
import uuid
from pathlib import Path
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

if os.environ.get("DATABASE_URL") != "sqlite:////private/tmp/hsr-pos4-qa.db":
    raise SystemExit("Only the isolated Phase 4 database is permitted")
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from main import app  # noqa: E402,F401
from database import Base, SessionLocal, engine  # noqa: E402
from deps import hash_password  # noqa: E402
from sqlalchemy import select, func  # noqa: E402
import models  # noqa: E402

mode = sys.argv[1] if len(sys.argv) > 1 else "attention"
with engine.begin() as connection:
    for table in reversed(Base.metadata.sorted_tables):
        connection.execute(table.delete())
if mode != "cleanup":
    now = time.time() * 1000
    with SessionLocal() as db:
        db.add(models.Settings(id=1, username="admin", password=hash_password("admin123"), staff_username="staff",
            staff_password=hash_password("staff123"), min_session=0, gst_percent=0,
            session_controls_json=json.dumps({"halfHourAlertsEnabled": False, "overtimeThresholdMinutes": 180, "soundEnabled": True})))
        db.add(models.SecurityControl(manager_pin_hash=hash_password("2468"), alert_unbilled_minutes=180))
        for name, price, available, low in [("QA Tea", 20, True, True), ("QA Fries", 80, True, False), ("QA Sold Out", 40, False, False)]:
            db.add(models.MenuItem(name=name, price=price, available=available, low_stock=low, category="Snacks"))
        db.add(models.Member(customer_id="CUSPOS4", name="QA Feedback Member", phone="9876504001", hourly_rate=240))
        for table, elapsed, paused, since in [("t1", 177, False, 0), ("t2", 60, True, 20)]:
            if mode == "checkout" and table == "t2":
                continue
            if mode == "checkout":
                elapsed, paused, since = 60, True, 0
            db.add(models.ActiveSession(table_id=table, session_key=uuid.uuid4().hex, rate=240,
                start_time=now-(elapsed+since)*60000, started_at=now-(elapsed+since)*60000,
                paused=paused, paused_at=now-since*60000 if paused else 0, elapsed_ms=elapsed*60000 if paused else 0,
                total_paused_ms=0, tariff_mode="hourly", rate_multiplier=1, food_items="[]", food_total=0, players_json="[]"))
        if mode != "checkout":
            booking_time = (datetime.now(ZoneInfo("Asia/Kolkata"))+timedelta(minutes=8)).replace(tzinfo=None).isoformat(timespec="seconds")
            db.add(models.Booking(customer_name="QA Arriving Guest", table_id="t4", table_type="SNOOKER", booking_time=booking_time, duration_mins=60, status="booked"))
        db.commit()
with engine.connect() as connection:
    counts = {table.name: connection.scalar(select(func.count()).select_from(table)) for table in Base.metadata.sorted_tables}
if mode == "cleanup":
    assert not any(counts.values()), counts
print(json.dumps({"scope": "Disposable Phase 4 only", "mode": mode, "rows": counts, "totalRows": sum(counts.values())}))
