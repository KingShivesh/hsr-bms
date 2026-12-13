"""Fixtures confined to the POS browser-audit SQLite database."""
import json
import os
import sys
import time
import uuid
from datetime import timedelta
from pathlib import Path

if os.environ.get("DATABASE_URL") != "sqlite:////private/tmp/hsr-pos-flow-audit.db":
    raise SystemExit("Only the isolated local POS browser database is permitted")
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from main import app  # noqa: E402,F401
from database import Base, SessionLocal, engine  # noqa: E402
from deps import hash_password  # noqa: E402
from hsr_config import get_ist_now  # noqa: E402
import models  # noqa: E402

mode = sys.argv[1] if len(sys.argv) > 1 else "standard"
if mode == "boundary":
    with SessionLocal() as db:
        session = db.get(models.ActiveSession, "t1")
        session.start_time = time.time() * 1000 - 58_000
        session.started_at = session.start_time
        session.paused = False
        db.commit()
else:
    with engine.begin() as connection:
        for table in reversed(Base.metadata.sorted_tables):
            connection.execute(table.delete())
    if mode != "cleanup":
        with SessionLocal() as db:
            db.add(models.Settings(id=1, username="admin", password=hash_password("admin123"), staff_username="staff", staff_password=hash_password("staff123")))
            db.add(models.SecurityControl(manager_pin_hash=hash_password("2468"), alert_unbilled_minutes=180))
            db.add(models.MenuItem(name="QA Tea", price=20, category="Drinks", available=True))
            db.add(models.Member(customer_id="CUSPOSQA", name="QA POS Member", phone="9876500901"))
            if mode != "idle":
                now = time.time() * 1000
                for index, seconds in [(1, 65), (2, 20)]:
                    paused = mode == "states" and index == 2
                    db.add(models.ActiveSession(table_id=f"t{index}", start_time=now - seconds * 1000, started_at=now - seconds * 1000,
                        rate=320, paused=paused, elapsed_ms=seconds * 1000 if paused else 0, total_paused_ms=0,
                        paused_at=now if paused else 0, rate_multiplier=1, tariff_mode="hourly", session_key=uuid.uuid4().hex, food_items="[]", players_json="[]"))
                if mode == "states":
                    db.add(models.Booking(customer_name="QA Reserved", table_id="T3", booking_time=(get_ist_now() + timedelta(minutes=15)).isoformat(), status="booked"))
                    db.add(models.TableMaintenance(table_id="t4", reason="QA maintenance"))
            db.commit()
with engine.connect() as connection:
    from sqlalchemy import select, func
    counts = {table.name: connection.scalar(select(func.count()).select_from(table)) for table in Base.metadata.sorted_tables}
if mode == "cleanup":
    assert not any(counts.values()), counts
print(json.dumps({"mode": mode, "scope": "Disposable local POS browser DB", "rows": counts, "totalRows": sum(counts.values())}))
