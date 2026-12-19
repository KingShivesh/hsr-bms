"""Corrupt-image fixture for the disposable local browser database only."""
import os
import sys
import uuid
from pathlib import Path

if os.environ.get("DATABASE_URL") != "sqlite:////private/tmp/hsr-navigation-phase1-qa.db":
    raise SystemExit("Only the isolated navigation QA database is permitted")
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from main import app  # noqa: E402,F401
from database import SessionLocal  # noqa: E402
import models  # noqa: E402
from menu_photos import detach_photo  # noqa: E402

with SessionLocal() as db:
    item = db.query(models.MenuItem).filter_by(name="QA Fries").one()
    detach_photo(db, item.id)
    db.add(models.MenuPhoto(id=uuid.uuid4().hex, menu_item_id=item.id, image=b"QA deliberately invalid WebP"))
    db.commit()
print("Seeded one deliberately corrupt photo for local QA Fries; no other records changed")
