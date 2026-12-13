"""Disposable fast-ordering fixtures; never accepts another database path."""
import json
import os
import sys
import time
import uuid
from pathlib import Path

if os.environ.get("DATABASE_URL") != "sqlite:////private/tmp/hsr-pos2-qa.db":
    raise SystemExit("Only the isolated Phase 2 browser database is permitted")
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from main import app  # noqa: E402,F401
from database import Base, SessionLocal, engine  # noqa: E402
from deps import hash_password  # noqa: E402
from hsr_config import format_ist_now  # noqa: E402
from sqlalchemy import select, func  # noqa: E402
import models  # noqa: E402

mode = sys.argv[1] if len(sys.argv) > 1 else "standard"
with engine.begin() as connection:
    for table in reversed(Base.metadata.sorted_tables):
        connection.execute(table.delete())
if mode != "cleanup":
    with SessionLocal() as db:
        db.add(models.Settings(id=1, username="admin", password=hash_password("admin123"), staff_username="staff", staff_password=hash_password("staff123")))
        db.add(models.SecurityControl(manager_pin_hash=hash_password("2468"), alert_unbilled_minutes=180))
        for name, price, category, available, low in [
            ("QA Tea", 20, "Hot Beverages", True, False), ("QA Fries", 80, "Veg Snacks", True, False),
            ("QA Lime Soda", 50, "Cold Beverages", True, True), ("QA Sold Out", 40, "Snacks", False, False),
            ("QA Water", 20, "Cold Beverages", True, False), ("QA Maggi", 60, "Maggie", True, False),
            ("QA Cigarettes", 0, "Cigarettes", True, False), ("QA Coffee", 40, "Hot Beverages", True, False),
        ] + [(f"QA Special {index:02d}", 30, "Specials", True, False) for index in range(1, 27)]:
            db.add(models.MenuItem(name=name, price=price, category=category, available=available, low_stock=low))
        now = time.time() * 1000
        for index, seconds in [(1, 70), (2, 20)]:
            db.add(models.ActiveSession(table_id=f"t{index}", start_time=now - seconds * 1000, started_at=now - seconds * 1000,
                rate=320, paused=False, elapsed_ms=0, total_paused_ms=0, rate_multiplier=1, tariff_mode="hourly",
                session_key=uuid.uuid4().hex, food_items="[]", players_json="[]"))
        db.add(models.FoodOnlyOrder(date=format_ist_now(), ts=now - 60000, customer_name="QA Previous Order",
            payment_method="Cash", total=240, items=json.dumps([{"item": "QA Tea", "qty": 8, "price": 160}, {"item": "QA Fries", "qty": 1, "price": 80}])))
        db.commit()
with engine.connect() as connection:
    counts = {table.name: connection.scalar(select(func.count()).select_from(table)) for table in Base.metadata.sorted_tables}
if mode == "cleanup":
    assert not any(counts.values()), counts
print(json.dumps({"mode": mode, "scope": "Disposable local Phase 2 database", "rows": counts, "totalRows": sum(counts.values())}))
