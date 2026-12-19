from fastapi import APIRouter, BackgroundTasks, HTTPException, Depends
from pydantic import BaseModel, Field, model_validator, ConfigDict
from typing import Literal
import json
from pricing import tariff_catalog
from sqlalchemy.orm import Session
from database import get_db, get_mutation_db
from typing import Optional
import models
from audit import log_action, require_manager_pin
from deps import require_admin
from money import business_date, day_rows, assert_day_open
from realtime import queue_realtime_event
from session_controls import controls, DEFAULTS
from menu_photos import detach_photo, restore_photo

router = APIRouter()

class SessionControls(BaseModel):
    model_config = ConfigDict(extra="forbid")
    halfHourAlertsEnabled: bool = True
    halfHourAlertStartAt: int = Field(default=30, ge=30, le=360, multiple_of=30)
    overtimeThresholdMinutes: int = Field(default=180, ge=60, le=1440)
    soundEnabled: bool = True
    allowOwnerEditTime: bool = True
    allowStaffEditTime: bool = True
    showEditWarningOnReceipt: bool = False
    amountChangeThreshold: int = Field(default=500, ge=0, le=100000)
    dailyEditSoftCap: int = Field(default=5, ge=1, le=100)
    lateEditWindowHours: int = Field(default=24, ge=1, le=168)
    upiId: str = Field(default="", max_length=120, pattern=r"^$|^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+$")

@router.get("/session-controls")
def get_session_controls(db: Session = Depends(get_db)):
    return controls(get_or_create_settings(db))

@router.post("/session-controls")
def save_session_controls(body: SessionControls, background_tasks: BackgroundTasks, db: Session = Depends(get_db), user: dict = Depends(require_admin)):
    settings = get_or_create_settings(db)
    settings.session_controls_json = json.dumps({**DEFAULTS, **body.model_dump()})
    log_action(db, "session_controls_updated", "Session reminders and time-edit permissions updated", staff=user["username"])
    db.commit()
    queue_realtime_event(background_tasks, "session.alert", "floor", "session-alerts")
    return {"ok": True}


def get_or_create_settings(db: Session) -> models.Settings:
    settings = db.query(models.Settings).first()
    if settings:
        return settings
    settings = models.Settings()
    db.add(settings)
    db.flush()
    return settings

class Rates(BaseModel):
    wr: int = Field(ge=1, le=5000)
    pr: int = Field(ge=1, le=5000)
    sr: int = Field(ge=1, le=5000)

class FrameRates(BaseModel):
    wr: int = Field(default=0, ge=0, le=5000)
    sr: int = Field(default=0, ge=0, le=5000)
    pr: int = Field(default=0, ge=0, le=5000)

class PackagePrice(BaseModel):
    id: str = Field(min_length=1, max_length=100, pattern=r"^[a-zA-Z0-9_-]+$")
    name: str = Field(min_length=1, max_length=60)
    price: int = Field(ge=1, le=100000)
    table_group: Literal["any", "wr", "sr", "pr"] = "any"

class TariffCatalog(BaseModel):
    frame_rates: FrameRates
    packages: list[PackagePrice] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def validate_packages(self):
        if len({row.id for row in self.packages}) != len(self.packages):
            raise ValueError("Package IDs must be unique")
        for row in self.packages:
            row.name = " ".join(row.name.split())
            if not row.name:
                raise ValueError("Enter a package name")
        return self

@router.get("/tariffs")
def get_tariffs(db: Session = Depends(get_db)):
    return tariff_catalog(get_or_create_settings(db))

@router.post("/tariffs")
def save_tariffs(body: TariffCatalog, db: Session = Depends(get_db), _: dict = Depends(require_admin)):
    settings = get_or_create_settings(db)
    settings.tariffs_json = json.dumps(body.model_dump())
    log_action(db, "tariffs_update", "Frame rates and fixed packages updated")
    db.commit()
    return {"ok": True}

class MenuItemBody(BaseModel):
    name:     str = Field(min_length=1, max_length=80)
    price:    int = Field(ge=0, le=100000)
    category: str = Field(default="Snacks", max_length=50)

class RestoreMenuItemBody(MenuItemBody):
    available: bool = True
    low_stock: bool = False
    photo_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")

class RenameItem(BaseModel):
    old_name: str = Field(min_length=1, max_length=80)
    new_name: str = Field(min_length=1, max_length=80)
    price:    int = Field(ge=0, le=100000)
    category: str = Field(default="Snacks", max_length=50)
    low_stock: bool | None = None

class AvailabilityBody(BaseModel):
    available: bool

class MinSessionBody(BaseModel):
    min_session: int = Field(ge=0, le=240)

class BookingGraceBody(BaseModel):
    booking_grace_minutes: int = Field(ge=1, le=120)

@router.get("/rates")
def get_rates(db: Session = Depends(get_db)):
    s = get_or_create_settings(db)
    return {"wr": getattr(s, "wr", 320), "pr": s.pr, "sr": s.sr}

@router.post("/rates")
def save_rates(
    body: Rates,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin),
):
    s = get_or_create_settings(db)
    s.wr = body.wr
    s.pr = body.pr
    s.sr = body.sr
    db.commit()
    return {"ok": True}

@router.get("/min-session")
def get_min_session(db: Session = Depends(get_db)):
    s = get_or_create_settings(db)
    return {"min_session": s.min_session if s and hasattr(s, 'min_session') else 0}

@router.post("/min-session")
def save_min_session(
    body: MinSessionBody,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin),
):
    s = get_or_create_settings(db)
    s.min_session = body.min_session
    db.commit()
    return {"ok": True}

@router.get("/booking-grace")
def get_booking_grace(db: Session = Depends(get_db)):
    s = get_or_create_settings(db)
    return {"booking_grace_minutes": getattr(s, "booking_grace_minutes", 10) or 10}

@router.post("/booking-grace")
def save_booking_grace(
    body: BookingGraceBody,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin),
):
    s = get_or_create_settings(db)
    s.booking_grace_minutes = max(1, min(body.booking_grace_minutes, 120))
    db.commit()
    return {"ok": True}

@router.get("/menu")
def get_menu(db: Session = Depends(get_db)):
    items = db.query(models.MenuItem).all()
    photos = dict(db.query(models.MenuPhoto.menu_item_id, models.MenuPhoto.id).filter(models.MenuPhoto.menu_item_id.is_not(None)).all())
    # Return as dict for backward compat + full objects for new features
    return {
        item.name: {
            "id": item.id,
            "photo_id": photos.get(item.id),
            "price":     item.price,
            "category":  item.category or "Snacks",
            "available": item.available if item.available is not None else True,
            "low_stock": bool(item.low_stock),
        }
        for item in items
    }

@router.post("/menu")
def add_menu_item(
    body: MenuItemBody,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin),
):
    name = " ".join(body.name.strip().split())
    category = " ".join((body.category or "Snacks").strip().split()) or "Snacks"
    existing = db.query(models.MenuItem).filter(models.MenuItem.name == name).first()
    if existing:
        raise HTTPException(status_code=400, detail="Item already exists")
    db.add(models.MenuItem(name=name, price=body.price, category=category, available=True))
    db.commit()
    queue_realtime_event(background_tasks, "inventory.updated", "inventory", "menu")
    return {"ok": True}

@router.post("/menu/update")
def update_menu_item(
    body: RenameItem,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin),
):
    item = db.query(models.MenuItem).filter(models.MenuItem.name == body.old_name).first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    item.name     = " ".join(body.new_name.strip().split())
    item.price    = body.price
    item.category = " ".join((body.category or "Snacks").strip().split()) or "Snacks"
    if body.low_stock is not None:
        item.low_stock = body.low_stock
    db.commit()
    queue_realtime_event(background_tasks, "inventory.updated", "inventory", "menu")
    return {"ok": True}

@router.post("/menu/restore")
def restore_menu_item(
    body: RestoreMenuItemBody,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_mutation_db),
    _: dict = Depends(require_admin),
):
    name = " ".join(body.name.strip().split())
    category = " ".join((body.category or "Snacks").strip().split()) or "Snacks"
    existing = db.query(models.MenuItem).filter(models.MenuItem.name == name).first()
    if existing:
        existing.price = body.price
        existing.category = category
        existing.available = body.available
        existing.low_stock = body.low_stock
    else:
        existing = models.MenuItem(
            name=name,
            price=body.price,
            category=category,
            available=body.available,
            low_stock=body.low_stock,
        )
        db.add(existing)
        db.flush()
    if body.photo_id:
        restore_photo(db, existing.id, body.photo_id)
    db.commit()
    queue_realtime_event(background_tasks, "inventory.updated", "inventory", "menu")
    return {"ok": True}

@router.post("/menu/{item_name}/availability")
def set_availability(
    item_name: str,
    body: AvailabilityBody,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    _: dict = Depends(require_admin),
):
    item = db.query(models.MenuItem).filter(models.MenuItem.name == item_name).first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    item.available = body.available
    db.commit()
    queue_realtime_event(background_tasks, "inventory.updated", "inventory", "menu")
    return {"ok": True}

@router.delete("/menu/{item_name}")
def delete_menu_item(
    item_name: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_mutation_db),
    _: dict = Depends(require_admin),
):
    item = db.query(models.MenuItem).filter(models.MenuItem.name == item_name).first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    detach_photo(db, item.id)
    db.delete(item)
    db.commit()
    queue_realtime_event(background_tasks, "inventory.updated", "inventory", "menu")
    return {"ok": True}

@router.post("/reset-daily")
def reset_daily(
    manager_pin: str = "",
    db: Session = Depends(get_mutation_db),
    _: dict = Depends(require_admin),
):
    require_manager_pin(db, manager_pin)
    today = business_date()
    assert_day_open(db, day=today)
    ids = [row.id for row in day_rows(db, models.Transaction, today)]
    protected = db.query(models.MutationReceipt).filter(
        models.MutationReceipt.resource_kind == "transaction",
        models.MutationReceipt.resource_id.in_([str(value) for value in ids])).first()
    if protected or db.query(models.ClosedSessionFrame).filter(models.ClosedSessionFrame.transaction_id.in_(ids)).first():
        raise HTTPException(409, "Audited receipts and frame history cannot be erased by a daily reset")
    if db.query(models.CreditLedger).filter(models.CreditLedger.transaction_id.in_(ids)).first():
        raise HTTPException(409, "Credit history cannot be erased by a daily reset")
    db.query(models.Payment).filter(models.Payment.transaction_id.in_(ids)).delete(synchronize_session=False)
    deleted = db.query(models.Transaction).filter(
        models.Transaction.id.in_(ids)
    ).delete(synchronize_session=False)
    log_action(
        db,
        "daily_reset",
        f"Deleted {deleted} transactions for {today}",
        severity="critical",
        amount=deleted,
    )
    db.commit()
    return {"ok": True}

@router.post("/clear-all")
def clear_all(
    manager_pin: str = "",
    db: Session = Depends(get_mutation_db),
    _: dict = Depends(require_admin),
):
    require_manager_pin(db, manager_pin)
    if db.query(models.DayClose).first():
        raise HTTPException(409, "Closed financial history cannot be erased by Clear All")
    if db.query(models.ClosedSessionFrame).first() or db.query(models.MutationReceipt).filter(
        models.MutationReceipt.resource_kind.in_(["transaction", "food_order"])).first():
        raise HTTPException(409, "Audited financial history cannot be erased by Clear All")
    if db.query(models.CreditLedger).first():
        raise HTTPException(409, "Credit history cannot be erased by Clear All")
    tx_count = db.query(models.Transaction).count()
    db.query(models.Payment).delete()
    db.query(models.Transaction).delete()
    db.query(models.ActiveSession).delete()
    db.query(models.Member).delete()
    db.query(models.FoodOnlyOrder).delete()
    s = get_or_create_settings(db)
    s.pr = 170
    s.sr = 270
    log_action(
        db,
        "clear_all",
        "All operational data was cleared",
        severity="critical",
        amount=tx_count,
    )
    db.commit()
    return {"ok": True}
