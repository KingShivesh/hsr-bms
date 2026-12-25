"""Navigation verification fixture. Every operation is confined to this QA file."""
import json
import os
from pathlib import Path
import sqlite3
import sys
import time
import uuid
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

URL = "sqlite:////private/tmp/hsr-navigation-phase6-qa.db"
if os.environ.get("DATABASE_URL") != URL:
    raise SystemExit("Only the dedicated navigation Phase 6 SQLite QA database is permitted")
mode = sys.argv[1] if len(sys.argv) > 1 else "snapshot"
if mode not in {"seed", "decorate", "undecorate", "snapshot", "cleanup"}:
    raise SystemExit("Unknown QA fixture mode")
if mode == "snapshot":
    with sqlite3.connect("file:/private/tmp/hsr-navigation-phase6-qa.db?mode=ro", uri=True) as connection:
        connection.row_factory = sqlite3.Row
        tables = [r[0] for r in connection.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")]
        counts = {name: connection.execute('SELECT count(*) FROM "' + name.replace('"', '""') + '"').fetchone()[0] for name in tables}
        transactions = [dict(r) for r in connection.execute("SELECT id,session_key,total,food_charge,payment_method,payment_status FROM transactions ORDER BY id")]
        payments = [dict(r) for r in connection.execute("SELECT transaction_id,method,amount FROM payments ORDER BY id")]
        credits = [dict(r) for r in connection.execute("SELECT transaction_id,amount,balance_after FROM credit_ledger ORDER BY id")]
        members = [dict(r) for r in connection.execute("SELECT customer_id,current_balance FROM members ORDER BY id")]
    print(json.dumps({"scope": "disposable local navigation Phase 6", "counts": counts, "transactions": transactions, "payments": payments, "credits": credits, "members": members}))
    raise SystemExit(0)

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from main import app  # noqa: E402,F401
from database import Base, SessionLocal, engine  # noqa: E402
from deps import hash_password  # noqa: E402
from sqlalchemy import func, select  # noqa: E402
import models  # noqa: E402

if mode in {"seed", "cleanup"}:
    with engine.begin() as connection:
        for table in reversed(Base.metadata.sorted_tables):
            connection.execute(table.delete())
if mode == "seed":
    with SessionLocal() as db:
        db.add(models.Settings(id=1, username="qa.nav6.owner", password=hash_password("QA Navigation Owner 2026!"),
            staff_username="qa.nav6.staff", staff_password=hash_password("QA Navigation Staff 2026!"),
            wr=240, sr=240, pr=240, min_session=0, gst_percent=0,
            session_controls_json=json.dumps({"halfHourAlertsEnabled": False})))
        db.add(models.SecurityControl(manager_pin_hash=hash_password("2468")))
        db.add(models.Member(customer_id="QA-NAV6-MEMBER", name="QA Navigation Member", phone="9000000601", hourly_rate=240))
        photos = Path(__file__).resolve().parents[2] / "docs/navigation-phase-3/photo-review/thumbnails"
        for name, price, available, low, photo in [
            ("QA Navigation Tea", 20, True, False, "tea.webp"),
            ("QA Navigation Coffee", 40, True, True, "coffee.webp"),
            ("QA Navigation Sold Out", 60, False, False, None),
        ]:
            item = models.MenuItem(name=name, price=price, available=available, low_stock=low, category="QA Drinks")
            db.add(item)
            db.flush()
            if photo:
                db.add(models.MenuPhoto(id=uuid.uuid4().hex, menu_item_id=item.id, image=(photos / photo).read_bytes()))
        db.commit()
if mode == "decorate":
    now = time.time() * 1000
    with SessionLocal() as db:
        if db.query(models.ActiveSession).count():
            raise SystemExit("Decorate requires no existing sessions")
        for table, paused in [("t3", False), ("t5", True)]:
            db.add(models.ActiveSession(table_id=table, session_key="qa-nav6-visual-" + uuid.uuid4().hex,
                customer_name="QA Running Guest" if not paused else "QA Paused Guest", rate=240,
                start_time=now-900000, started_at=now-900000, paused=paused,
                paused_at=now if paused else 0, elapsed_ms=900000 if paused else 0,
                total_paused_ms=0, food_total=0, food_items="[]", players_json="[]", rate_multiplier=1))
        stamp = datetime.now(ZoneInfo("Asia/Kolkata"))
        db.add(models.Booking(customer_name="QA Navigation Booking", table_id="t4", table_type="SNOOKER",
            booking_time=(stamp+timedelta(minutes=30)).replace(tzinfo=None).isoformat(timespec="seconds"),
            duration_mins=60, notes="QA-NAV6-DECORATION", status="booked", created_at=stamp.isoformat(), ts=stamp.timestamp()))
        db.add(models.WaitlistEntry(customer_name="QA Navigation Queue", party_size=2, preferred_type="SNOOKER",
            notes="QA-NAV6-DECORATION", status="waiting", created_at=stamp.isoformat(), ts=stamp.timestamp()))
        db.commit()
if mode == "undecorate":
    with SessionLocal() as db:
        db.query(models.ActiveSession).filter(models.ActiveSession.session_key.startswith("qa-nav6-visual-")).delete(synchronize_session=False)
        db.query(models.Booking).filter_by(notes="QA-NAV6-DECORATION").delete()
        db.query(models.WaitlistEntry).filter_by(notes="QA-NAV6-DECORATION").delete()
        db.commit()
with engine.connect() as connection:
    rows = {table.name: connection.scalar(select(func.count()).select_from(table)) for table in Base.metadata.sorted_tables}
if mode == "cleanup" and any(rows.values()):
    raise SystemExit("QA cleanup left rows behind")
print(json.dumps({"scope": "disposable local navigation Phase 6", "mode": mode, "rows": rows, "totalRows": sum(rows.values())}))
