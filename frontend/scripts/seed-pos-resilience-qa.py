"""Only the disposable Phase 5 database can be modified by this fixture."""
import json
import os
import sys
import time
import uuid
from pathlib import Path

if os.environ.get("DATABASE_URL") not in {"sqlite:////private/tmp/hsr-pos5-qa.db", "sqlite:////private/tmp/hsr-pos5-latency.db"}:
    raise SystemExit("Only isolated Phase 5 QA is permitted")
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from main import app  # noqa: E402,F401
from database import Base, SessionLocal, engine  # noqa: E402
from deps import hash_password  # noqa: E402
from sqlalchemy import select, func  # noqa: E402
import models  # noqa: E402

mode = sys.argv[1] if len(sys.argv) > 1 else "seed"
with engine.begin() as connection:
    for table in reversed(Base.metadata.sorted_tables):
        connection.execute(table.delete())
if mode != "cleanup":
    now = time.time() * 1000
    with SessionLocal() as db:
        db.add(models.Settings(id=1, username="admin", password=hash_password("admin123"), staff_username="staff", staff_password=hash_password("staff123"), min_session=0, gst_percent=0,
            session_controls_json=json.dumps({"halfHourAlertsEnabled": False, "overtimeThresholdMinutes": 180, "soundEnabled": False})))
        for name, price, available in [("QA Tea", 20, True), ("QA Fries", 80, True), ("QA Sold Out", 40, False)]:
            db.add(models.MenuItem(name=name, price=price, available=available, low_stock=False, category="Snacks"))
        db.add(models.ActiveSession(table_id="t1", session_key=uuid.uuid4().hex, rate=240, start_time=now-3600000, started_at=now-3600000, paused=False,
            paused_at=0, elapsed_ms=0, total_paused_ms=0, tariff_mode="hourly", rate_multiplier=1, food_items="[]", food_total=0, players_json="[]"))
        db.commit()
with engine.connect() as connection:
    counts = {table.name: connection.scalar(select(func.count()).select_from(table)) for table in Base.metadata.sorted_tables}
if mode == "cleanup":
    assert not any(counts.values())
print(json.dumps({"scope": "Disposable Phase 5 only", "mode": mode, "rows": counts, "totalRows": sum(counts.values())}))
