"""Disposable local-only credentials; never accepts a production URL."""
import os
import sys
from pathlib import Path

if os.environ.get("DATABASE_URL") != "sqlite:////private/tmp/hsr-navigation-phase5-qa.db":
    raise SystemExit("Only the dedicated Phase 5 SQLite QA database is allowed")
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from main import app  # noqa: F401,E402
from database import Base, SessionLocal, engine
from deps import hash_password
import models

with engine.begin() as connection:
    for table in reversed(Base.metadata.sorted_tables):
        connection.execute(table.delete())
with SessionLocal() as db:
    db.add(models.Settings(id=1, username="qa.owner", password=hash_password("QA Owner Initial 2026!"),
        staff_username="qa.staff", staff_password=hash_password("QA Staff Initial 2026!")))
    db.commit()
print("Disposable Phase 5 Owner/Staff fixture ready; zero business records")
