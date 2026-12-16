"""Isolated POS checkout fixtures. This cannot target any production database."""
import json
import os
import sys
import time
import uuid
from pathlib import Path

if os.environ.get("DATABASE_URL") not in {
    "sqlite:////private/tmp/hsr-pos3-qa.db",
    "sqlite:////private/tmp/hsr-pos6-qa.db",
}:
    raise SystemExit("Only isolated Phase 3/6 QA databases are permitted")
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from main import app  # noqa: E402,F401
from database import Base, SessionLocal, engine  # noqa: E402
from deps import hash_password  # noqa: E402
from sqlalchemy import select, func  # noqa: E402
import models  # noqa: E402

mode = sys.argv[1] if len(sys.argv) > 1 else "standard"
if mode not in {"standard", "sharing", "hold", "rate", "cycle", "cleanup"}:
    raise SystemExit("Unknown fixture mode")
with engine.begin() as connection:
    for table in reversed(Base.metadata.sorted_tables):
        connection.execute(table.delete())
if mode != "cleanup":
    now, key = time.time() * 1000, uuid.uuid4().hex
    lines = [{"id": uuid.uuid4().hex, "item": "QA Checkout Tea", "qty": 3, "price": 60, "unit_price": 20, "notes": "Less sugar", "served": True}]
    if mode == "sharing":
        lines[0]["player_name"] = "QA Player B"
    with SessionLocal() as db:
        db.add(models.Settings(id=1, username="admin", password=hash_password("admin123"),
            staff_username="staff", staff_password=hash_password("staff123"), min_session=0, gst_percent=0))
        db.add(models.SecurityControl(manager_pin_hash=hash_password("2468")))
        db.add(models.MenuItem(name="QA Checkout Tea", price=20, available=True))
        if mode == "cycle":
            db.add(models.MenuItem(name="QA Checkout Coffee", price=40, available=True, low_stock=True))
            db.add(models.MenuItem(name="QA Checkout Sold Out", price=60, available=False))
        db.add(models.Member(customer_id="CUSPOS3", name="QA Checkout Member", phone="9876503011", hourly_rate=180 if mode == "rate" else 240))
        if mode != "cycle":
            db.add(models.ActiveSession(table_id="t1", session_key=key, rate=240, start_time=now-3600000,
                started_at=now-3600000, paused=True, paused_at=now, elapsed_ms=3600000, total_paused_ms=0,
                tariff_mode="hourly", rate_multiplier=1, food_items=json.dumps(lines), food_total=60,
                billing_mode="sharing" if mode == "sharing" else "single", split=mode == "sharing",
                customer_name="QA Player A" if mode == "sharing" else None,
                players_json=json.dumps(["QA Player A","QA Player B"]) if mode == "sharing" else "[]"))
        if mode == "hold":
            db.add(models.OrderTicket(id=uuid.uuid4().hex, target="table", table_id="t1", session_key=key,
                created_at=now, updated_at=now, version=1, status="held", items_json=json.dumps([{"item":"QA Checkout Tea","qty":1,"notes":""}])))
        db.commit()
with engine.connect() as connection:
    rows = {table.name: connection.scalar(select(func.count()).select_from(table)) for table in Base.metadata.sorted_tables}
if mode == "cleanup":
    assert not any(rows.values())
print(json.dumps({"scope":"Disposable local Phase 3/6 QA only", "mode":mode, "rows":rows, "totalRows":sum(rows.values())}))
