from fastapi import APIRouter, BackgroundTasks, HTTPException, Depends, Request
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from database import get_db, get_mutation_db
from datetime import datetime, timedelta
from routers.members import update_member_on_checkout
import models, time, math, json, uuid
from typing import Optional, Literal
from audit import log_action, require_manager_pin
from pricing import calc_checkout, get_peak_multiplier, snapshot_tariff, session_tariff
from deps import ALGORITHM, SECRET_KEY, get_current_claims, require_admin
from jose import JWTError, jwt
from hsr_config import TABLE_RATES, format_ist_now, get_ist_now, rate_for_table
from live_state import build_live_floor_state, build_table_state, serialize_session as serialize_live_session, session_elapsed_ms, session_started_at
from realtime import queue_realtime_event
from session_identity import is_active_session
from routers.bookings import eligible_booking, booking_prices
from session_controls import CheckoutProposal, checkout_context, controls
from session_food import session_food_lines, store_session_food
from money import MoneyRequest, assert_day_open
from ordering import locked_held, sent_ticket, sync_session_line, request_payload
from fast_checkout import allocate, receipt_details, request_payload as checkout_request_payload

router = APIRouter()
MAX_SESSION_DURATION_MINUTES = 12 * 60
PAYMENT_METHODS = {"Cash", "UPI", "Credit", "Split"}
DISCOUNT_TYPES = {"none", "percent_5", "percent_10", "rupee"}
GENERIC_SESSION_PLAYER_NAMES = {"player one", "player two", "walk in customer"}

@router.get("/alerts")
def get_session_alerts(db: Session = Depends(get_db), user: dict = Depends(get_current_claims)):
    sessions = {session.session_key: session for session in db.query(models.ActiveSession).all() if is_active_session(session)}
    totals = {key: serialize_live_session(db, session)["running_total"] for key, session in sessions.items()}
    rows = db.query(models.SessionAlert).filter(models.SessionAlert.session_key.in_(list(sessions)), models.SessionAlert.acknowledged_at.is_(None)).order_by(models.SessionAlert.id).all()
    summaries = db.query(models.SessionWeeklySummary).filter(models.SessionWeeklySummary.acknowledged_at.is_(None)).order_by(models.SessionWeeklySummary.week_start.desc()).limit(8).all() if user["role"] == "admin" else []
    return {"config": controls(db.query(models.Settings).first()), "owner_summaries": [json.loads(row.payload_json) for row in summaries], "alerts": [
        {"id": row.id, "session_key": row.session_key, "table_id": sessions[row.session_key].table_id,
         "threshold_minutes": row.threshold_minutes, "intensity": row.intensity, "alert_type": row.alert_type,
         "paused": bool(sessions[row.session_key].paused), "fired_at": row.fired_at, "accrued_amount": totals[row.session_key]}
        for row in rows]}

@router.post("/weekly-summary/{week_start}/acknowledge")
def acknowledge_weekly_summary(week_start: str, db: Session = Depends(get_mutation_db), _: dict = Depends(require_admin)):
    row = db.get(models.SessionWeeklySummary, week_start)
    if not row:
        raise HTTPException(404, "Summary not found")
    row.acknowledged_at = time.time() * 1000
    db.commit()
    return {"ok": True}

@router.post("/alerts/{alert_id}/acknowledge")
def acknowledge_alert(alert_id: int, background_tasks: BackgroundTasks, db: Session = Depends(get_mutation_db)):
    row = db.query(models.SessionAlert).filter(models.SessionAlert.id == alert_id).with_for_update().first()
    if not row:
        raise HTTPException(404, "Alert not found")
    row.acknowledged_at = row.acknowledged_at or time.time() * 1000
    db.commit()
    queue_realtime_event(background_tasks, "session.alert", "floor", "session-alerts")
    return {"ok": True}

class StartSession(BaseModel):
    table_id:      str
    customer_name: str | None = Field(default=None, max_length=80)
    rate:          int = 0
    player_type: Literal["guest", "member", "booking"] = "guest"
    member_id: str | None = None
    booking_id: int | None = None
    player_count: int = Field(default=2, ge=1, le=20)
    split:         bool = False
    split_name:    str  = ""
    billing_mode:  str  = "single"
    players:       list[str] = Field(default_factory=list)
    tariff_mode:   Literal["hourly", "frame", "package"] = "hourly"
    package_id:    str = Field(default="", max_length=100)

    @field_validator("customer_name", mode="before")
    @classmethod
    def trim_name(cls, value):
        return value.strip() or None if isinstance(value, str) else value

    @model_validator(mode="after")
    def validate_identity(self):
        if self.player_type == "member" and (not self.member_id or self.booking_id is not None):
            raise ValueError("Select a member; do not supply a booking ID")
        if self.player_type == "booking" and (self.booking_id is None or self.member_id is not None):
            raise ValueError("Select a booking; its member is resolved by the server")
        if self.player_type == "guest" and (self.member_id is not None or self.booking_id is not None):
            raise ValueError("Guest sessions cannot supply a member or booking ID")
        return self

class FoodItem(BaseModel):
    item: str = Field(min_length=1, max_length=80)
    qty:  int = Field(ge=1, le=100)
    mrp:  int | None = Field(default=None, ge=1, le=100000)
    session_key: str | None = None
    player_name: str = ""
    notes: str = Field(default="", max_length=240)


class FoodCart(BaseModel):
    session_key: str = Field(min_length=1)
    player_name: str = Field(default="", max_length=80)
    items: list[FoodItem] = Field(min_length=1, max_length=100)
    ticket_id: str | None = None
    ticket_version: int | None = Field(default=None, ge=1)
    expected_total: int | None = Field(default=None, ge=0, le=100000000, strict=True)
    submitted_at_ms: int | None = Field(default=None, ge=1, le=32503680000000, strict=True)


class PauseState(BaseModel):
    session_key: str = Field(min_length=1)
    paused: bool

class SessionFoodUpdate(BaseModel):
    session_key: str = Field(min_length=1)
    quantity: int | None = Field(default=None, ge=1, le=100)
    served: bool | None = None

    @model_validator(mode="after")
    def has_change(self):
        if self.quantity is None and self.served is None:
            raise ValueError("Choose a quantity or served status")
        return self

class Reservation(BaseModel):
    name: str
    time: str

class UpdateNotes(BaseModel):
    notes: str

class CloseFrameBody(BaseModel):
    loser_name: str = ""
    frame_id: int | None = None

class TransferTableBody(BaseModel):
    target_table_id: str
    session_key: str | None = None

class MaintenanceBody(BaseModel):
    reason: str = "Under maintenance"

def normalize_person_name(name: str) -> str:
    return " ".join((name or "").strip().split())

def normalize_table_id(table_id: str) -> str:
    return (table_id or "").strip().lower()

def require_known_table_id(table_id: str) -> str:
    normalized = normalize_table_id(table_id)
    if normalized not in TABLE_RATES:
        raise HTTPException(status_code=400, detail="Unknown table.")
    return normalized

def active_session_for_table(db: Session, table_id: str, *, lock: bool = False):
    normalized = normalize_table_id(table_id)
    if not normalized:
        return None
    query = db.query(models.ActiveSession).filter(
        func.lower(models.ActiveSession.table_id) == normalized
    )
    rows = (query.with_for_update() if lock else query).all()
    return next((row for row in rows if is_active_session(row)), None) or (rows[0] if rows else None)

def maintenance_for_table(db: Session, table_id: str):
    normalized = normalize_table_id(table_id)
    if not normalized:
        return None
    return db.query(models.TableMaintenance).filter(
        func.lower(models.TableMaintenance.table_id) == normalized
    ).first()

def booking_datetime_from_clock(clock_value: str) -> datetime:
    try:
        hour, minute = [int(part) for part in (clock_value or "").split(":", 1)]
    except ValueError:
        raise HTTPException(status_code=400, detail="Reservation time must be HH:MM.")
    now = get_ist_now()
    booking_dt = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if booking_dt < now - timedelta(minutes=5):
        booking_dt = booking_dt + timedelta(days=1)
    return booking_dt


def is_generic_session_player(name: str) -> bool:
    return normalize_person_name(name).lower() in GENERIC_SESSION_PLAYER_NAMES

def merge_session_player(players: list[str], player_name: str) -> tuple[list[str], str]:
    clean_name = normalize_person_name(player_name)
    lookup = {normalize_person_name(player).lower(): player for player in players}
    existing = lookup.get(clean_name.lower())
    if existing:
        return players, existing
    return [*players, clean_name], clean_name

def is_cigarette_item(name: str) -> bool:
    return "cigarette" in (name or "").lower() or "cigg" in (name or "").lower()

def normalize_billing_mode(mode: str | None, split: bool) -> str:
    mode = (mode or "").strip().lower()
    if mode in {"single", "sharing", "lp"}:
        return mode
    return "lp" if split else "single"

def default_players_for_mode(billing_mode: str) -> list[str]:
    if billing_mode == "single":
        return ["Walk In Customer"]
    return ["Player One", "Player Two"]

def clean_players(primary: str, extra_players: list[str] | None, split_name: str = "") -> list[str]:
    raw = [primary]
    raw.extend(extra_players or [])
    if split_name:
        raw.extend(part.strip() for part in split_name.split(","))

    players = []
    seen = set()
    for name in raw:
        cleaned = " ".join((name or "").strip().split())
        if not cleaned:
            continue
        key = cleaned.lower()
        if key not in seen:
            players.append(cleaned)
            seen.add(key)
    return players

def distribute_amount(amount: int, count: int) -> list[int]:
    if count <= 0:
        return []
    base = amount // count
    remainder = amount % count
    return [base + (1 if index < remainder else 0) for index in range(count)]

def calculate_discount(raw_total: int, discount_type: str | None, discount_value: int | None) -> tuple[str, int, int]:
    normalized_type = (discount_type or "none").strip().lower()
    if normalized_type not in DISCOUNT_TYPES:
        raise HTTPException(status_code=400, detail="Invalid discount type")

    safe_total = max(0, int(raw_total or 0))
    safe_value = max(0, int(discount_value or 0))
    if normalized_type == "percent_5":
        discount_amount = round(safe_total * 0.05)
    elif normalized_type == "percent_10":
        discount_amount = round(safe_total * 0.10)
    elif normalized_type == "rupee":
        discount_amount = min(safe_value, 50, safe_total)
    else:
        discount_amount = 0

    return normalized_type, discount_amount, max(0, safe_total - discount_amount)

def assert_discount_allowed(discount_type: str, discount_amount: int, user: dict) -> None:
    requested_discount = discount_type != "none" or discount_amount > 0
    if requested_discount and (user or {}).get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required for discounts.")

def allocate_by_weight(weights: dict[str, int], amount: int) -> dict[str, int]:
    names = list(weights.keys())
    if amount <= 0 or not names:
        return {name: 0 for name in names}
    total_weight = sum(max(0, int(value or 0)) for value in weights.values())
    if total_weight <= 0:
        shares = distribute_amount(amount, len(names))
        return {name: shares[index] for index, name in enumerate(names)}

    allocations = {}
    fractions = []
    for name in names:
        raw = amount * max(0, int(weights.get(name, 0) or 0)) / total_weight
        floor_value = int(math.floor(raw))
        allocations[name] = floor_value
        fractions.append((raw - floor_value, name))

    remainder = amount - sum(allocations.values())
    for _, name in sorted(fractions, reverse=True)[:remainder]:
        allocations[name] += 1
    return allocations

def player_food_totals(food_items: list[dict], players: list[str], fallback_name: str) -> dict[str, int]:
    names = players or ([fallback_name] if fallback_name else [])
    if not names:
        names = ["Unassigned"]
    lookup = {name.lower(): name for name in names}
    fallback = fallback_name if fallback_name in names else names[0]
    totals = {name: 0 for name in names}

    for item in food_items:
        price = int(item.get("price") or 0)
        raw_player = " ".join((item.get("player_name") or "").strip().split())
        player = lookup.get(raw_player.lower(), fallback) if raw_player else fallback
        totals[player] = totals.get(player, 0) + price
    return totals

def build_player_breakdown(
    *,
    players: list[str],
    billing_mode: str,
    payer: str,
    display_customer: str,
    final_total: int,
    food_items: list[dict],
    loss_counts: dict[str, list[int]] | None = None,
) -> list[dict]:
    bill_players = players or ([display_customer] if display_customer else [])
    if billing_mode == "single":
        bill_players = [display_customer or (bill_players[0] if bill_players else "Guest")]

    food_by_player = player_food_totals(food_items, bill_players, display_customer)
    billed_food_total = sum(food_by_player.values())
    if billed_food_total > final_total:
        food_by_player = allocate_by_weight(food_by_player, final_total)
        billed_food_total = final_total

    table_total = max(0, final_total - billed_food_total)
    if billing_mode == "lp":
        loss_weights = {
            player: len((loss_counts or {}).get(player, []))
            for player in bill_players
        }
        table_shares = allocate_by_weight(loss_weights, table_total)
        return [
            {
                "name": player,
                "table": table_shares.get(player, 0),
                "food": food_by_player.get(player, 0),
                "total": table_shares.get(player, 0) + food_by_player.get(player, 0),
            }
            for player in bill_players
        ]

    if billing_mode == "sharing":
        table_shares = distribute_amount(table_total, len(bill_players))
        return [
            {
                "name": player,
                "table": table_shares[index],
                "food": food_by_player.get(player, 0),
                "total": table_shares[index] + food_by_player.get(player, 0),
            }
            for index, player in enumerate(bill_players)
        ]

    payer_name = payer if payer in bill_players else (display_customer or bill_players[0])
    return [
        {
            "name": player,
            "table": table_total if player == payer_name else 0,
            "food": food_by_player.get(player, 0),
            "total": (table_total if player == payer_name else 0) + food_by_player.get(player, 0),
        }
        for player in bill_players
    ]

def new_session_key(table_id: str) -> str:
    return f"{table_id}:{uuid.uuid4().hex}"

def transaction_for_session_key(db: Session, session_key: str | None) -> models.Transaction | None:
    key = (session_key or "").strip()
    if not key:
        return None
    return db.query(models.Transaction).filter(
        models.Transaction.session_key == key
    ).order_by(models.Transaction.id.desc()).first()

def safe_json_list(raw: str | None) -> list:
    try:
        parsed = json.loads(raw or "[]")
    except json.JSONDecodeError:
        return []
    return parsed if isinstance(parsed, list) else []

def closed_frames_for_transaction(db: Session, transaction_id: int) -> list[models.ClosedSessionFrame]:
    return db.query(models.ClosedSessionFrame).filter(
        models.ClosedSessionFrame.transaction_id == transaction_id
    ).order_by(models.ClosedSessionFrame.frame_no.asc()).all()

def transaction_checkout_response(
    db: Session,
    t: models.Transaction,
    *,
    idempotent: bool = False,
    raw_total: int | None = None,
    discount_amount: int = 0,
    discount_type: str = "none",
    checkout: dict | None = None,
    actual_minutes: int | None = None,
    duration_capped: bool = False,
    payment_split: list[dict] | None = None,
    player_breakdown: list[dict] | None = None,
    frames: list[dict] | None = None,
    split_per_head: int | None = None,
    share_count: int | None = None,
) -> dict:
    payment_split = payment_split if payment_split is not None else safe_json_list(t.payment_split_json)
    components = [t.play_charge, t.food_charge, t.gst_amt]
    saved_raw = sum(components) if all(type(value) is int for value in components) else t.total
    saved_discount = max(0, saved_raw - t.total) if type(saved_raw) is int and type(t.total) is int else 0
    frames = frames if frames is not None else [
        serialize_closed_frame(frame)
        for frame in closed_frames_for_transaction(db, t.id)
    ]
    players = safe_json_list(t.players_json)
    share_count = share_count if share_count is not None else (len(players) if t.billing_mode == "sharing" else 1)
    split_per_head = split_per_head if split_per_head is not None else (
        math.ceil((t.total or 0) / share_count) if share_count > 1 else (t.total or 0)
    )
    return {
        "id": t.id,
        "date": t.date,
        "tariff_mode": t.tariff_mode or "hourly",
        "tariff_price": t.tariff_price,
        "tariff_label": t.tariff_label or "",
        "package_id": t.package_id or "",
        "frame_count": t.frame_count or 0,
        "ts": t.ts,
        "tbl": t.table_id,
        "nm": t.customer_name,
        "customer_phone": t.customer_phone,
        "time_edit": json.loads(t.time_edit_json or "{}") or None,
        "edit_count_today": db.query(models.SessionEvent).filter(models.SessionEvent.event_type == "session_time_edited", models.SessionEvent.actor == (json.loads(t.time_edit_json or "{}").get("staff", "")), models.SessionEvent.date.like(get_ist_now().strftime("%d/%m/%Y") + "%")).count() if t.time_edit_json not in {None, "", "{}"} else 0,
        "edit_soft_cap": controls(db.query(models.Settings).first())["dailyEditSoftCap"],
        "player_type": t.player_type,
        "member_id": t.member_id,
        "booking_id": t.booking_id,
        "player_count": t.player_count,
        "dur": t.duration,
        "ply": t.play_charge,
        "actual_dur": actual_minutes if actual_minutes is not None else t.duration,
        "duration_capped": duration_capped,
        "famt": t.food_charge,
        "food": t.food_items,
        "tot": t.total,
        "notes": t.notes,
        "raw_total": raw_total if raw_total is not None else saved_raw,
        "discount_amount": discount_amount if raw_total is not None else saved_discount,
        "discount_type": discount_type,
        "subtotal": checkout.get("subtotal", t.play_charge + t.food_charge) if checkout else t.play_charge + t.food_charge,
        "gst_amt": checkout.get("gst_amt", t.gst_amt) if checkout else t.gst_amt,
        "gst_percent": checkout.get("gst_percent", 0) if checkout else 0,
        "peak_surcharge": checkout.get("peak_surcharge", t.peak_surcharge) if checkout else t.peak_surcharge,
        "peak_label": checkout.get("peak_label", "") if checkout else "",
        "payment_method": t.payment_method,
        "payment_status": t.payment_status,
        "payment_reference": t.payment_reference or "",
        "payment_split": payment_split,
        "payment_details": receipt_details(db, t.id),
        "food_items": safe_json_list(t.food_json),
        "discount_reason": t.discount_reason,
        "billing_mode": t.billing_mode,
        "session_key": t.session_key,
        "session_started_at": t.session_started_at,
        "session_ended_at": t.session_ended_at,
        "players": players,
        "payer_name": t.payer_name,
        "split_per_head": split_per_head,
        "share_count": share_count,
        "player_breakdown": player_breakdown or [],
        "frames": frames,
        "idempotent": idempotent,
    }

def ensure_session_key(db: Session, sess: models.ActiveSession) -> str:
    key = getattr(sess, "session_key", "") or ""
    if key:
        return key
    key = f"{sess.table_id}:{int(sess.start_time or time.time() * 1000)}"
    sess.session_key = key
    db.query(models.SessionFrame).filter(
        models.SessionFrame.table_id == sess.table_id,
        models.SessionFrame.session_key == "",
        models.SessionFrame.session_started_at == sess.start_time,
    ).update({"session_key": key}, synchronize_session=False)
    db.flush()
    return key

def active_session_frames(db: Session, sess: models.ActiveSession) -> list[models.SessionFrame]:
    key = ensure_session_key(db, sess)
    return db.query(models.SessionFrame).filter(
        models.SessionFrame.table_id == sess.table_id,
        or_(
            models.SessionFrame.session_key == key,
            (
                (models.SessionFrame.session_key == "")
                & (models.SessionFrame.session_started_at == sess.start_time)
            ),
        ),
    ).order_by(models.SessionFrame.frame_no.asc()).all()

def serialize_frame(frame: models.SessionFrame) -> dict:
    return {
        "id": frame.id,
        "table_id": frame.table_id,
        "frame_no": frame.frame_no,
        "started_at": frame.started_at,
        "ended_at": frame.ended_at,
        "loser_name": frame.loser_name or "",
        "status": frame.status or "open",
    }

def serialize_closed_frame(frame: models.ClosedSessionFrame) -> dict:
    return {
        "id": frame.id,
        "transaction_id": frame.transaction_id,
        "table_id": normalize_table_id(frame.table_id),
        "session_key": frame.session_key or "",
        "frame_no": frame.frame_no,
        "started_at": frame.started_at,
        "ended_at": frame.ended_at,
        "loser_name": frame.loser_name or "",
        "status": frame.status or "closed",
    }

def serialize_session_event(event: models.SessionEvent) -> dict:
    try:
        payload = json.loads(event.payload_json or "{}")
    except json.JSONDecodeError:
        payload = {}
    return {
        "id": event.id,
        "date": event.date,
        "ts": event.ts,
        "table_id": normalize_table_id(event.table_id),
        "session_key": event.session_key or "",
        "event_type": event.event_type,
        "actor": event.actor or "system",
        "detail": event.detail or "",
        "amount": event.amount or 0,
        "payload": payload,
    }

def frame_loss_summary(frames: list[models.SessionFrame]) -> dict[str, list[int]]:
    summary = {}
    for frame in frames:
        if frame.status == "closed" and frame.loser_name:
            summary.setdefault(frame.loser_name, []).append(frame.frame_no)
    return summary

def frame_summary_note(frames: list[models.SessionFrame]) -> str:
    closed = [frame for frame in frames if frame.status == "closed" and frame.loser_name]
    if not closed:
        return ""
    return "Frame losses: " + "; ".join(
        f"F{frame.frame_no} lost by {frame.loser_name}" for frame in closed
    )

def billable_minutes(elapsed_ms: float, min_mins: int = 0) -> int:
    minutes = max(1, int(math.ceil(max(0, elapsed_ms) / 1000 / 60)))
    if min_mins > 0 and minutes < min_mins:
        minutes = min_mins
    return minutes

def checkout_clock_ms(sess: models.ActiveSession, requested_ms: float | None = None, *, token: str = "", issuing: bool = False) -> float:
    now_ms = time.time() * 1000
    if requested_ms is not None:
        if not math.isfinite(requested_ms):
            raise HTTPException(400, "Invalid checkout time.")
        if token:
            try:
                payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM], options={"require_exp": True})
                valid = (payload.get("purpose") == "checkout" and payload.get("session_key") == sess.session_key
                         and payload.get("closed_at_ms") == requested_ms and 0 <= now_ms - requested_ms <= 600_000)
                if valid:
                    return requested_ms
            except JWTError:
                pass
        elif issuing and abs(now_ms - requested_ms) <= 5000:
            return now_ms
        raise HTTPException(409, "Checkout quote expired or invalid. Close checkout and reopen it to refresh the bill.")
    return now_ms


def checkout_token(sess: models.ActiveSession, closed_at_ms: float) -> str:
    return jwt.encode({"purpose": "checkout", "session_key": sess.session_key,
                       "closed_at_ms": closed_at_ms, "exp": int(closed_at_ms / 1000 + 600)}, SECRET_KEY, algorithm=ALGORITHM)

def initialize_session_timing(db: Session, sess: models.ActiveSession) -> None:
    if sess.started_at is None:
        sess.started_at = session_started_at(db, sess)
    if sess.total_paused_ms is None:
        sess.total_paused_ms = max(0, (sess.start_time or sess.started_at) - sess.started_at)
    if sess.paused_at is None:
        sess.paused_at = (sess.start_time + (sess.elapsed_ms or 0)) if sess.paused else 0

def create_frame_for_session(
    db: Session,
    sess: models.ActiveSession,
    frame_no: int,
) -> models.SessionFrame:
    frame = models.SessionFrame(
        table_id=sess.table_id,
        session_key=ensure_session_key(db, sess),
        session_started_at=session_started_at(db, sess),
        frame_no=frame_no,
        started_at=time.time() * 1000,
        ended_at=0,
        loser_name="",
        status="open",
    )
    db.add(frame)
    return frame

def record_session_event(
    db: Session,
    *,
    event_type: str,
    table_id: str = "",
    session_key: str = "",
    detail: str = "",
    amount: int = 0,
    payload: dict | None = None,
    actor: str = "system",
) -> None:
    db.add(models.SessionEvent(
        date=format_ist_now(),
        ts=time.time() * 1000,
        table_id=normalize_table_id(table_id).upper() if table_id else "",
        session_key=session_key or "",
        event_type=event_type,
        actor=actor,
        detail=detail,
        amount=amount or 0,
        payload_json=json.dumps(payload or {}),
    ))

def archive_closed_frames(
    db: Session,
    *,
    transaction: models.Transaction,
    frames: list[models.SessionFrame],
) -> None:
    for frame in frames:
        db.add(models.ClosedSessionFrame(
            transaction_id=transaction.id,
            table_id=normalize_table_id(frame.table_id).upper(),
            session_key=frame.session_key or transaction.session_key or "",
            session_started_at=frame.session_started_at or transaction.session_started_at or 0,
            frame_no=frame.frame_no,
            started_at=frame.started_at,
            ended_at=frame.ended_at,
            loser_name=frame.loser_name or "",
            status=frame.status or "closed",
        ))

@router.post("/start")
def start_session(
    body: StartSession,
    background_tasks: BackgroundTasks,
    request: Request,
    db: Session = Depends(get_mutation_db),
    user: dict = Depends(get_current_claims),
):
    intent = MoneyRequest(db, request, user, body.model_dump())
    if intent.replay is not None:
        return intent.replay
    assert_day_open(db)
    table_id = require_known_table_id(body.table_id)
    billing_mode = normalize_billing_mode(body.billing_mode, body.split)
    fallback_players = default_players_for_mode(billing_mode)
    customer_name = body.customer_name
    member_id = None
    booking = None
    if body.player_type == "member":
        member = db.query(models.Member).filter(models.Member.customer_id == body.member_id).with_for_update().first()
        if not member:
            raise HTTPException(404, "Member not found")
        customer_name, member_id = member.name, member.customer_id
    elif body.player_type == "booking":
        booking = db.query(models.Booking).filter(models.Booking.id == body.booking_id).with_for_update().first()
        if not booking:
            raise HTTPException(404, "Booking not found")
        if booking.status != "booked" or booking.session_key:
            raise HTTPException(409, "Booking already started or no longer available")
        if not eligible_booking(booking, table_id):
            raise HTTPException(409, "Booking must match this table and be within 30 minutes")
        customer_name, member_id = booking.customer_name, booking.member_id
        if member_id and not db.query(models.Member).filter(models.Member.customer_id == member_id).first():
            raise HTTPException(404, "Booking member not found")
    players = clean_players("" if billing_mode != "single" and body.players else customer_name, body.players, body.split_name)
    if billing_mode != "single" and len(players) < 2:
        players = clean_players(players[0] if players else fallback_players[0], fallback_players[1:], "")
    if billing_mode != "single" and len(players) < 2:
        raise HTTPException(status_code=400, detail="Enter at least two players for Sharing or LP.")
    if billing_mode == "single":
        players = [customer_name] if customer_name else []
    split_name = ", ".join(players[1:])
    settings = db.query(models.Settings).first()
    rate = rate_for_table(table_id, body.rate, settings)
    if booking and booking.pricing_json:
        saved = json.loads(booking.pricing_json).get(table_id)
        if not saved:
            raise HTTPException(409, "No booking price for this table")
        rate, tariff = saved["rate"], saved["tariff"]
    else:
        tariff = snapshot_tariff(settings, table_id, "hourly" if booking else body.tariff_mode, "" if booking else body.package_id)
    maint = maintenance_for_table(db, table_id)
    if maint:
        raise HTTPException(status_code=400, detail=f"Table is under maintenance: {maint.reason}")

    existing = active_session_for_table(db, table_id, lock=True)
    if is_active_session(existing):
        raise HTTPException(status_code=409, detail="Session already running")

    sess = existing or models.ActiveSession(table_id=table_id)
    sess.table_id      = table_id
    sess.start_time    = time.time() * 1000
    sess.started_at    = sess.start_time
    sess.paused_at     = 0
    sess.total_paused_ms = 0
    sess.rate_multiplier, sess.rate_label = get_peak_multiplier(db)
    sess.customer_name = customer_name
    sess.customer_phone = None
    sess.player_type = body.player_type
    sess.member_id = member_id
    sess.booking_id = booking.id if booking else None
    sess.player_count = body.player_count
    sess.rate          = rate
    for key, value in tariff.items():
        setattr(sess, key, value)
    sess.food_total    = 0
    sess.food_items    = "[]"
    sess.paused        = False
    sess.elapsed_ms    = 0
    sess.reservation   = None
    sess.notes         = ""
    sess.split         = billing_mode != "single"
    sess.split_name    = split_name
    sess.billing_mode  = billing_mode
    sess.players_json  = json.dumps(players)
    sess.session_key   = new_session_key(table_id)
    if not existing:
        db.add(sess)
    first_frame = create_frame_for_session(db, sess, 1) if sess.tariff_mode == "frame" else None
    if booking:
        booking.status, booking.session_key = "completed", sess.session_key
    record_session_event(
        db,
        event_type="session_started",
        table_id=table_id,
        session_key=sess.session_key,
        actor=user["username"],
        detail=f"{table_id.upper()} started as {billing_mode}, {sess.tariff_mode}",
        payload={
            **tariff,
            "billing_mode": billing_mode,
            "player_type": body.player_type,
            "member_id": member_id,
            "booking_id": sess.booking_id,
            "players": players,
            "rate": rate,
            "rate_multiplier": sess.rate_multiplier,
            "rate_label": sess.rate_label,
            "started_at": sess.start_time,
        },
    )
    log_action(
        db,
        "session_start",
        f"{table_id.upper()} started as {billing_mode}, {sess.tariff_mode}",
        table_id=table_id,
        staff=user["username"],
    )
    db.flush()
    response = intent.remember({"ok": True, "session_key": sess.session_key, "player_type": sess.player_type,
        "frames": [serialize_frame(first_frame)] if first_frame else []}, kind="session", resource_id=sess.session_key)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Session already running")
    queue_realtime_event(background_tasks, "table.updated", "floor", "live-floor")
    if booking:
        queue_realtime_event(background_tasks, "reservation.changed", "reservations", "bookings")
    return response

@router.post("/pause/{table_id}")
def pause_session(
    table_id: str,
    background_tasks: BackgroundTasks,
    request: Request,
    body: PauseState | None = None,
    db: Session = Depends(get_mutation_db),
    user: dict = Depends(get_current_claims),
):
    intent = MoneyRequest(db, request, user, body.model_dump() if body else None)
    if intent.replay is not None:
        return intent.replay
    assert_day_open(db)
    sess = active_session_for_table(db, table_id, lock=True)
    if not sess:
        raise HTTPException(status_code=404, detail="No active session")
    if body and body.session_key != sess.session_key:
        raise HTTPException(409, "This pause request is for an earlier session. Refresh the table.")
    if body and body.paused == bool(sess.paused):
        response = intent.remember({"ok": True, "paused": bool(sess.paused)})
        db.commit()
        return response
    initialize_session_timing(db, sess)
    now_ms = time.time() * 1000
    if not sess.paused:
        sess.elapsed_ms = session_elapsed_ms(sess, now_ms)
        sess.paused_at = now_ms
        sess.paused     = True
        action = "session_pause"
        event_type = "session_paused"
    else:
        sess.total_paused_ms += max(0, now_ms - sess.paused_at)
        sess.paused_at = 0
        sess.start_time = now_ms - sess.elapsed_ms
        sess.paused     = False
        action = "session_resume"
        event_type = "session_resumed"
    record_session_event(
        db,
        event_type=event_type,
        table_id=sess.table_id,
        session_key=ensure_session_key(db, sess),
        detail=f"{normalize_table_id(table_id).upper()} {action.replace('session_', '')}",
        payload={
            "paused": sess.paused,
            "elapsed_ms": sess.elapsed_ms,
            "start_time": sess.start_time,
            "session_started_at": sess.started_at,
            "paused_at": sess.paused_at,
            "total_paused_ms": sess.total_paused_ms,
        },
    )
    log_action(db, action, f"{normalize_table_id(table_id).upper()} {action.replace('session_', '')}", table_id=table_id)
    response = intent.remember({"ok": True, "paused": sess.paused})
    db.commit()
    queue_realtime_event(background_tasks, "table.updated", "floor", "live-floor")
    return response

@router.get("/quote/{table_id}")
def quote_session(
    table_id:       str,
    payment_method: str = "Cash",
    discount_type:  str = "none",
    discount_value: int = 0,
    closed_at_ms:   float | None = None,
    checkout_token_value: str = "",
    proposal: CheckoutProposal | None = None,
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_claims),
):
    table_id = require_known_table_id(table_id)
    sess = active_session_for_table(db, table_id)
    if not sess:
        raise HTTPException(status_code=404, detail="No active session")

    settings   = db.query(models.Settings).first()
    min_mins   = settings.min_session if settings else 0
    ensure_session_key(db, sess)
    if proposal and proposal.session_key != sess.session_key:
        raise HTTPException(409, "This checkout is stale. Refresh the table.")
    if payment_method not in PAYMENT_METHODS:
        raise HTTPException(422, "Choose UPI, Cash or Credit")
    quoted_at_ms = checkout_clock_ms(sess, closed_at_ms, token=checkout_token_value, issuing=True)
    frames = active_session_frames(db, sess)
    context = checkout_context(db, sess, quoted_at_ms, settings, frames, user, proposal)
    if payment_method == "Credit" and not context["member_id"]:
        raise HTTPException(422, "Credit requires a linked member")
    if payment_method == "Credit" and not db.query(models.Member).filter_by(customer_id=context["member_id"], record_type="lp_member").first():
        raise HTTPException(422, "Credit requires a linked member")
    started_at = context["started_at"]
    elapsed_ms = context["elapsed_ms"]
    elapsed_ms = max(0, elapsed_ms)

    hourly = (sess.tariff_mode or "hourly") == "hourly"
    minutes = billable_minutes(elapsed_ms, min_mins if hourly else 0)
    actual_minutes = minutes
    duration_capped = hourly and minutes > MAX_SESSION_DURATION_MINUTES
    if duration_capped:
        minutes = MAX_SESSION_DURATION_MINUTES

    checkout = context["checkout"]
    play      = checkout["play"]
    food      = checkout["food"]
    raw_total = checkout["total"]
    discount_type, discount_amount, total = calculate_discount(
        raw_total,
        discount_type,
        discount_value,
    )
    assert_discount_allowed(discount_type, discount_amount, user)

    food_items = session_food_lines(sess)
    food_str   = ", ".join(f"{x['item']} x{x['qty']}" for x in food_items) or "None"
    billing_mode = normalize_billing_mode(getattr(sess, "billing_mode", "single"), sess.split)
    players = json.loads(getattr(sess, "players_json", "[]") or "[]")
    if not players:
        players = clean_players(sess.customer_name, [], sess.split_name or "")
    billable_frames = [frame for frame in frames if frame.status == "closed"]
    losses_by_player = frame_loss_summary(billable_frames)
    if billing_mode == "single":
        payer = sess.customer_name
    else:
        payer = ""

    if billing_mode == "lp":
        recorded_lp_players = [player for player in players if not is_generic_session_player(player)]
        display_customer = recorded_lp_players[0] if recorded_lp_players else "LP Session"
    else:
        display_customer = payer or sess.customer_name
    if sess.customer_name is None:
        display_customer = None
    share_count = len(players) if billing_mode == "sharing" else 1
    split_per_head = math.ceil(total / share_count) if share_count > 1 else total
    player_breakdown = build_player_breakdown(
        players=players,
        billing_mode=billing_mode,
        payer=payer,
        display_customer=display_customer,
        final_total=total,
        food_items=food_items,
        loss_counts=losses_by_player,
    )
    for item in player_breakdown:
        item["lost_frames"] = losses_by_player.get(item["name"], [])
    if billing_mode == "lp":
        player_breakdown = [
            item for item in player_breakdown
            if not (
                is_generic_session_player(item["name"])
                and item["total"] == 0
                and not item["lost_frames"]
            )
        ]

    return {
        "tbl": normalize_table_id(table_id).upper(),
        **session_tariff(sess, frames),
        "checkout_blocked": (sess.tariff_mode == "frame" or billing_mode == "lp") and any(frame.status == "open" for frame in frames),
        "nm": context["name"],
        "customer_phone": context["phone"],
        "can_edit_time": context["can_edit_time"],
        "can_discount": user["role"] == "admin",
        "paused_minutes": context["paused_minutes"],
        "original_rate": context["original_rate"], "rate": context["rate"],
        "original_total": context["original_total"], "rate_delta": context["rate_delta"],
        "time_edit": context["time_edit"], "pin_required": context["pin_required"],
        "player_type": ("member" if context["member_id"] else "walk_in" if context["name"] else "guest") if proposal and proposal.customer is not None else sess.player_type,
        "member_id": context["member_id"],
        "booking_id": sess.booking_id,
        "dur": minutes,
        "actual_dur": actual_minutes,
        "duration_capped": duration_capped,
        "ply": play,
        "famt": food,
        "food": food_str,
        "tot": total,
        "raw_total": raw_total,
        "discount_amount": discount_amount,
        "discount_type": discount_type,
        "subtotal": checkout["subtotal"],
        "gst_amt": checkout["gst_amt"],
        "gst_percent": checkout["gst_percent"],
        "peak_surcharge": checkout["peak_surcharge"],
        "peak_label": checkout["peak_label"],
        "payment_method": payment_method,
        "payment_methods": ["Cash", "UPI", "Credit", "Split"],
        "fast_checkout_version": 1,
        "held_order_count": db.query(models.OrderTicket).filter_by(session_key=sess.session_key, status="held").count(),
        "food_items": food_items,
        "upi_id": controls(settings)["upiId"],
        "billing_mode": billing_mode,
        "session_key": ensure_session_key(db, sess),
        "session_started_at": started_at,
        "session_ended_at": quoted_at_ms,
        "players": players,
        "payer_name": payer,
        "split_per_head": split_per_head,
        "share_count": share_count,
        "player_breakdown": player_breakdown,
        "frames": [serialize_frame(frame) for frame in billable_frames],
        "quote": True,
        "checkout_token": checkout_token(sess, quoted_at_ms),
    }

@router.post("/checkout-preview/{table_id}")
def preview_checkout(table_id: str, body: CheckoutProposal, db: Session = Depends(get_db), user: dict = Depends(get_current_claims)):
    return quote_session(table_id, payment_method=body.payment_method, discount_type=body.discount_type,
        discount_value=body.discount_value, closed_at_ms=body.closed_at_ms,
        checkout_token_value=body.checkout_token_value, proposal=body, db=db, user=user)

@router.post("/checkout/{table_id}")
@router.post("/stop/{table_id}")
def stop_session(
    table_id:       str,
    background_tasks: BackgroundTasks,
    request: Request,
    payment_method: str = "Cash",   # Cash / UPI
    payer_name:     str = "",
    discount_type:  str = "none",
    discount_value: int = 0,
    closed_at_ms:   float | None = None,
    discount_reason: str = "",
    payment_split_json: str = "",
    session_key: str = "",
    checkout_token_value: str = "",
    proposal: CheckoutProposal | None = None,
    db: Session = Depends(get_mutation_db),
    user: dict = Depends(get_current_claims),
):
    intent = MoneyRequest(db, request, user, checkout_request_payload(proposal))
    if intent.replay is not None:
        return intent.replay
    table_id = require_known_table_id(table_id)
    expected_session_key = proposal.session_key if proposal else (session_key or "").strip()
    sess = active_session_for_table(db, table_id, lock=True)
    if not sess:
        existing_transaction = transaction_for_session_key(db, expected_session_key)
        if existing_transaction:
            return transaction_checkout_response(db, existing_transaction, idempotent=True)
        raise HTTPException(status_code=404, detail="No active session")
    actual_session_key = ensure_session_key(db, sess)
    if proposal:
        if proposal.session_key != actual_session_key:
            raise HTTPException(409, "This checkout is stale. Refresh the table.")
        payment_method, discount_type, discount_value = proposal.payment_method, proposal.discount_type, proposal.discount_value
        closed_at_ms, checkout_token_value = proposal.closed_at_ms, proposal.checkout_token_value
    if payment_method not in PAYMENT_METHODS:
        raise HTTPException(422, "Choose UPI, Cash or Credit")
    if payment_split_json:
        raise HTTPException(422, "Choose one payment method for session close")
    if expected_session_key and expected_session_key != actual_session_key:
        raise HTTPException(status_code=409, detail="This checkout is stale. Refresh the table and try again.")
    existing_transaction = transaction_for_session_key(db, actual_session_key)
    if existing_transaction:
        for frame in active_session_frames(db, sess):
            db.delete(frame)
        db.delete(sess)
        db.commit()
        queue_realtime_event(background_tasks, "table.updated", "floor", "live-floor")
        return transaction_checkout_response(db, existing_transaction, idempotent=True)

    assert_day_open(db)
    fast = request.url.path.startswith("/sessions/checkout/")
    if fast and (proposal is None or proposal.expected_total is None):
        raise HTTPException(422, "Review the current bill before fast checkout")
    if db.query(models.OrderTicket).filter_by(session_key=actual_session_key, status="held").first():
        raise HTTPException(409, "Resolve held orders before checkout; held food has not been billed")
    # Minimum session check
    settings   = db.query(models.Settings).first()
    min_mins   = settings.min_session if settings else 0
    closed_at_ms = checkout_clock_ms(sess, closed_at_ms, token=checkout_token_value)
    frames = active_session_frames(db, sess)
    context = checkout_context(db, sess, closed_at_ms, settings, frames, user, proposal, enforce_pin=True)
    started_at = context["started_at"]
    elapsed_ms = context["elapsed_ms"]
    elapsed_ms = max(0, elapsed_ms)

    hourly = (sess.tariff_mode or "hourly") == "hourly"
    minutes = billable_minutes(elapsed_ms, min_mins if hourly else 0)
    actual_minutes = minutes
    duration_capped = hourly and minutes > MAX_SESSION_DURATION_MINUTES
    if duration_capped:
        minutes = MAX_SESSION_DURATION_MINUTES
    if (sess.tariff_mode == "frame" or sess.billing_mode == "lp") and any(frame.status == "open" for frame in frames):
        raise HTTPException(409, "Close the open frame before checkout.")
    checkout = context["checkout"]

    if proposal and proposal.customer is not None:
        sess.customer_name, sess.customer_phone, sess.member_id = context["name"], context["phone"], context["member_id"]
        sess.player_type = "member" if context["member_id"] else "walk_in" if context["name"] else "guest"
        if sess.billing_mode == "single":
            sess.players_json = json.dumps([sess.customer_name] if sess.customer_name else [])

    play            = checkout["play"]
    food            = checkout["food"]
    raw_total       = checkout["total"]
    discount_type, discount_amount, total = calculate_discount(
        raw_total,
        discount_type,
        discount_value,
    )
    assert_discount_allowed(discount_type, discount_amount, user)
    discount_reason = normalize_person_name(discount_reason)
    if proposal and proposal.expected_total is not None and proposal.expected_total != total:
        raise HTTPException(409, "The canteen bill changed on another device. Reopen checkout to review the latest total.")
    if discount_amount > 0 and not discount_reason:
        raise HTTPException(status_code=400, detail="Enter a reason for the discount.")
    credit_member = None
    if payment_method == "Credit":
        credit_member = db.query(models.Member).filter(models.Member.customer_id == sess.member_id, models.Member.record_type == "lp_member").with_for_update().first() if sess.member_id else None
        if not credit_member:
            raise HTTPException(422, "Credit requires a linked member")
    payment_split, payment_details = allocate(total, payment_method, proposal, fast=fast)

    food_items = session_food_lines(sess)
    food_str   = ", ".join(f"{x['item']} x{x['qty']}" for x in food_items) or "None"
    billing_mode = normalize_billing_mode(getattr(sess, "billing_mode", "single"), sess.split)
    players = json.loads(getattr(sess, "players_json", "[]") or "[]")
    if not players:
        players = clean_players(sess.customer_name, [], sess.split_name or "")
    billable_frames = [frame for frame in frames if frame.status == "closed"]
    losses_by_player = frame_loss_summary(billable_frames)
    if billing_mode == "single":
        payer = sess.customer_name
    elif billing_mode == "lp":
        payer = ""
    else:
        payer = ""

    if billing_mode == "lp":
        recorded_lp_players = [player for player in players if not is_generic_session_player(player)]
        display_customer = recorded_lp_players[0] if recorded_lp_players else "LP Session"
    else:
        display_customer = payer or sess.customer_name
    if sess.customer_name is None:
        display_customer = None
    share_count = len(players) if billing_mode == "sharing" else 1
    split_per_head = math.ceil(total / share_count) if share_count > 1 else total
    player_breakdown = build_player_breakdown(
        players=players,
        billing_mode=billing_mode,
        payer=payer,
        display_customer=display_customer,
        final_total=total,
        food_items=food_items,
        loss_counts=losses_by_player,
    )
    for item in player_breakdown:
        item["lost_frames"] = losses_by_player.get(item["name"], [])
    if billing_mode == "lp":
        player_breakdown = [
            item for item in player_breakdown
            if not (
                is_generic_session_player(item["name"])
                and item["total"] == 0
                and not item["lost_frames"]
            )
        ]
    transaction_players = (
        [item["name"] for item in player_breakdown]
        if billing_mode == "lp" and player_breakdown
        else players
    )
    notes = sess.notes or ""
    if duration_capped:
        cap_note = f"Duration capped at {minutes} min; actual elapsed {actual_minutes} min"
        notes = f"{notes} | {cap_note}" if notes else cap_note
    if billing_mode == "lp" and billable_frames:
        lp_note = "Frame losses determine payer allocation"
        notes = f"{notes} | {lp_note}" if notes else lp_note
    elif billing_mode == "sharing":
        share_note = f"Sharing between {share_count} players; approx ₹{split_per_head} each"
        notes = f"{notes} | {share_note}" if notes else share_note
    if discount_amount > 0:
        discount_note = f"Discount ₹{discount_amount} applied; original total ₹{raw_total}; reason: {discount_reason}"
        notes = f"{notes} | {discount_note}" if notes else discount_note
    if len(player_breakdown) > 1 or any(item["food"] for item in player_breakdown):
        settlement_note = "Settlement: " + "; ".join(
            f"{item['name']} ₹{item['total']} (table ₹{item['table']}, food ₹{item['food']})"
            for item in player_breakdown
        )
        notes = f"{notes} | {settlement_note}" if notes else settlement_note
    frames_note = frame_summary_note(billable_frames)
    if frames_note:
        notes = f"{notes} | {frames_note}" if notes else frames_note
    serialized_frames = [serialize_frame(frame) for frame in billable_frames]

    t = models.Transaction(
        **session_tariff(sess, frames),
        date          = format_ist_now(),
        ts            = time.time() * 1000,
        table_id      = table_id.upper(),
        customer_name = display_customer,
        player_type = sess.player_type,
        member_id = sess.member_id,
        booking_id = sess.booking_id,
        player_count = sess.player_count,
        customer_phone = sess.customer_phone,
        time_edit_json = json.dumps(context["time_edit"] or {}),
        duration      = minutes,
        play_charge   = play,
        food_charge   = food,
        food_items    = food_str,
        food_json     = json.dumps(food_items),
        total         = total,
        notes         = notes,
        split         = billing_mode != "single",
        split_names   = ", ".join(transaction_players[1:]),
        billing_mode  = billing_mode,
        players_json  = json.dumps(transaction_players),
        payer_name    = payer,
        gst_amt       = checkout["gst_amt"],
        peak_surcharge = checkout["peak_surcharge"],
        payment_method = payment_method,
        payment_status = "credit" if credit_member else "paid",
        payment_reference = (proposal.payment_reference.strip() if proposal and payment_method in {"UPI", "Split"} else ""),
        payment_split_json = json.dumps(payment_split),
        discount_reason = discount_reason,
        session_key    = actual_session_key,
        session_started_at = started_at,
        session_ended_at = closed_at_ms,
    )
    db.add(t)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        existing_transaction = transaction_for_session_key(db, actual_session_key)
        if existing_transaction:
            stale_session = active_session_for_table(db, table_id)
            if stale_session:
                for frame in active_session_frames(db, stale_session):
                    db.delete(frame)
                db.delete(stale_session)
                db.commit()
                queue_realtime_event(background_tasks, "table.updated", "floor", "live-floor")
            return transaction_checkout_response(db, existing_transaction, idempotent=True)
        raise HTTPException(status_code=409, detail="Session was already checked out. Refresh the table.")
    if credit_member:
        credit_member.current_balance = (credit_member.current_balance or 0) + total
        db.add(models.CreditLedger(transaction_id=t.id, member_id=credit_member.customer_id,
            amount=total, balance_after=credit_member.current_balance, actor=user["username"], created_at=t.ts))
        log_action(db, "credit_charge", f"{table_id.upper()} charged to member credit", amount=total, table_id=table_id, staff=user["username"])
    else:
        db.add(models.Payment(transaction_id=t.id, method=payment_method, amount=total, reference=t.payment_reference,
            allocation_json=json.dumps(payment_details), created_at=t.ts))
    if sess.member_id:
        member_amount = total if billing_mode == "single" else sum(item["total"] for item in player_breakdown if normalize_person_name(item["name"]).casefold() == normalize_person_name(sess.customer_name).casefold())
        update_member_on_checkout(sess.member_id, member_amount, db)

    archive_closed_frames(db, transaction=t, frames=frames)
    if context["time_edit"]:
        metadata = {**context["time_edit"], "transaction_id": t.id}
        record_session_event(db, event_type="session_time_edited", table_id=table_id,
            session_key=actual_session_key, actor=user["username"], amount=metadata["delta"],
            detail=f"{metadata['category']}: {metadata['reason_label']}", payload=metadata)
        log_action(db, "session_time_edited", f"{table_id.upper()} {metadata['reason_label']}; {metadata['original_duration']} -> {metadata['new_duration']} min; delta {metadata['delta']}" + ("; Late Edit" if metadata["late_edit"] else ""),
            table_id=table_id, staff=user["username"], amount=metadata["delta"], severity="warning")
    if discount_amount > 0:
        record_session_event(
            db,
            event_type="discount_applied",
            table_id=sess.table_id,
            session_key=t.session_key,
            detail=f"Discount ₹{discount_amount} applied",
            amount=discount_amount,
            payload={
                "discount_type": discount_type,
                "discount_value": discount_value,
                "discount_reason": discount_reason,
                "raw_total": raw_total,
                "final_total": total,
            },
        )
    record_session_event(
        db,
        event_type="payment_selected",
        table_id=sess.table_id,
        session_key=t.session_key,
        detail=f"Payment selected: {payment_method}",
        amount=total,
        payload={
            "payment_method": payment_method,
            "payment_split": payment_split,
        },
    )
    record_session_event(
        db,
        event_type="session_closed",
        table_id=sess.table_id,
        session_key=t.session_key,
        detail=f"{table_id.upper()} closed for ₹{total} via {payment_method}",
        amount=total,
        payload={
            "transaction_id": t.id,
            "duration": minutes,
            "actual_duration": actual_minutes,
            "play_charge": play,
            "food_charge": food,
            "total": total,
            "session_started_at": started_at,
            "session_ended_at": closed_at_ms,
            "billing_mode": billing_mode,
            "players": transaction_players,
            "frames": serialized_frames,
        },
    )
    for frame in frames:
        db.delete(frame)
    db.delete(sess)
    log_action(
        db,
        "session_close",
        f"{table_id.upper()} closed for ₹{total} via {payment_method}",
        amount=total,
        table_id=table_id,
    )
    db.flush()
    response = intent.remember(transaction_checkout_response(
        db, t, idempotent=False, raw_total=raw_total, discount_amount=discount_amount,
        discount_type=discount_type, checkout=checkout, actual_minutes=actual_minutes,
        duration_capped=duration_capped, payment_split=payment_split,
        player_breakdown=player_breakdown, frames=serialized_frames,
        split_per_head=split_per_head, share_count=share_count,
    ), kind="transaction", resource_id=t.id)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing_transaction = transaction_for_session_key(db, actual_session_key)
        if existing_transaction:
            return transaction_checkout_response(db, existing_transaction, idempotent=True)
        raise HTTPException(status_code=409, detail="Session was already checked out. Refresh the table.")

    queue_realtime_event(background_tasks, "table.updated", "floor", "live-floor")
    queue_realtime_event(background_tasks, "order.placed", "orders", "orders", "sales", "closing-report")
    if context["time_edit"]:
        queue_realtime_event(background_tasks, "session.time_edited", "floor", "live-floor")

    return response

@router.post("/transfer/{table_id}")
def transfer_session(
    table_id: str,
    body: TransferTableBody,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_mutation_db),
):
    source_id = require_known_table_id(table_id)
    target_id = require_known_table_id(body.target_table_id)
    if source_id == target_id:
        raise HTTPException(status_code=400, detail="Choose a different table.")

    sess = active_session_for_table(db, source_id, lock=True)
    if not sess:
        raise HTTPException(status_code=404, detail="No active session")
    if body.session_key is not None and body.session_key != ensure_session_key(db, sess):
        raise HTTPException(status_code=409, detail="The table session changed. Reload before moving it.")
    if active_session_for_table(db, target_id):
        raise HTTPException(status_code=400, detail="Target table already has a running session.")
    maint = maintenance_for_table(db, target_id)
    if maint:
        raise HTTPException(status_code=400, detail=f"Target table is under maintenance: {maint.reason}")

    settings = db.query(models.Settings).first()
    old_rate = sess.rate
    new_rate = rate_for_table(target_id, old_rate, settings)
    old_key = ensure_session_key(db, sess)
    new_key = old_key
    frames = active_session_frames(db, sess)

    sess.table_id = target_id
    sess.rate = new_rate
    sess.session_key = old_key
    for frame in frames:
        frame.table_id = target_id
        frame.session_key = new_key
    for ticket in db.query(models.OrderTicket).filter_by(session_key=old_key).all():
        ticket.table_id = target_id
        ticket.version += 1
        ticket.updated_at = time.time() * 1000
    record_session_event(
        db,
        event_type="session_transferred",
        table_id=target_id,
        session_key=new_key,
        detail=f"{source_id.upper()} transferred to {target_id.upper()}",
        payload={
            "from_table": source_id,
            "to_table": target_id,
            "previous_session_key": old_key,
            "previous_rate": old_rate,
            "new_rate": new_rate,
        },
    )

    log_action(
        db,
        "session_transfer",
        f"{source_id.upper()} transferred to {target_id.upper()} (₹{old_rate}/hr to ₹{new_rate}/hr)",
        table_id=source_id,
    )
    log_action(
        db,
        "session_transfer",
        f"{source_id.upper()} transferred to {target_id.upper()}",
        table_id=target_id,
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Target table already has a running session.")
    queue_realtime_event(background_tasks, "table.updated", "floor", "live-floor")
    db.refresh(sess)
    return {
        "ok": True,
        "from": source_id,
        "to": target_id,
        "rate": new_rate,
        "session_key": new_key,
        "previous_session_key": old_key,
    }

@router.post("/reset/{table_id}")
def reset_session(
    table_id: str,
    background_tasks: BackgroundTasks,
    manager_pin: str = "",
    db: Session = Depends(get_mutation_db),
    _: dict = Depends(require_admin),
):
    require_manager_pin(db, manager_pin)
    table_id = require_known_table_id(table_id)
    sess = active_session_for_table(db, table_id, lock=True)
    if sess:
        elapsed_ms = sess.elapsed_ms if sess.paused else time.time() * 1000 - sess.start_time
        log_action(
            db,
            "session_reset",
            f"{table_id.upper()} reset while assigned to {sess.customer_name or 'Guest'}",
            severity="critical",
            amount=math.ceil((elapsed_ms / 1000) / 60),
            table_id=table_id,
        )
        for frame in active_session_frames(db, sess):
            db.delete(frame)
        record_session_event(
            db,
            event_type="session_reset",
            table_id=table_id,
            session_key=ensure_session_key(db, sess),
            detail=f"{table_id.upper()} reset while assigned to {sess.customer_name or 'Guest'}",
            amount=math.ceil((elapsed_ms / 1000) / 60),
            payload={
                "customer_name": sess.customer_name,
                "elapsed_ms": elapsed_ms,
            },
        )
        db.delete(sess)
        db.commit()
        queue_realtime_event(background_tasks, "table.updated", "floor", "live-floor")
    return {"ok": True}

@router.post("/{table_id}/frames/start")
def start_frame(
    table_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_mutation_db),
):
    table_id = require_known_table_id(table_id)
    sess = active_session_for_table(db, table_id, lock=True)
    if not sess:
        raise HTTPException(status_code=404, detail="No active session")
    if sess.paused:
        raise HTTPException(status_code=400, detail="Resume the table before starting a frame.")
    frames = active_session_frames(db, sess)
    open_frame = next((frame for frame in frames if frame.status == "open"), None)
    if open_frame:
        return {"ok": True, "frame": serialize_frame(open_frame), "frames": [serialize_frame(frame) for frame in frames]}

    frame = create_frame_for_session(
        db,
        sess,
        max((existing.frame_no for existing in frames), default=0) + 1,
    )
    record_session_event(
        db,
        event_type="frame_started",
        table_id=table_id,
        session_key=ensure_session_key(db, sess),
        detail=f"Frame {frame.frame_no} started",
        payload={"frame_no": frame.frame_no, "started_at": frame.started_at},
    )
    log_action(db, "frame_start", f"Frame {frame.frame_no} started", table_id=table_id)
    db.commit()
    queue_realtime_event(background_tasks, "table.updated", "floor", "live-floor")
    db.refresh(frame)
    frames = active_session_frames(db, sess)
    return {"ok": True, "frame": serialize_frame(frame), "frames": [serialize_frame(item) for item in frames]}

@router.post("/{table_id}/frames/close")
def close_frame(
    table_id: str,
    body: CloseFrameBody,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_mutation_db),
):
    table_id = require_known_table_id(table_id)
    sess = active_session_for_table(db, table_id, lock=True)
    if not sess:
        raise HTTPException(status_code=404, detail="No active session")
    if sess.paused:
        raise HTTPException(status_code=400, detail="Resume the table before closing a frame.")
    loser_name = normalize_person_name(body.loser_name)
    if not loser_name and sess.billing_mode == "lp":
        raise HTTPException(status_code=400, detail="Enter who lost this frame.")
    players = json.loads(getattr(sess, "players_json", "[]") or "[]")
    if not players:
        players = clean_players(sess.customer_name, [], sess.split_name or "")
    if loser_name:
        players, loser_name = merge_session_player(players, loser_name)
    sess.players_json = json.dumps(players)
    sess.split_name = ", ".join(players[1:])

    frames = active_session_frames(db, sess)
    open_frame = next((frame for frame in frames if frame.status == "open"), None)
    if not open_frame:
        raise HTTPException(status_code=400, detail="Start a frame before closing it.")
    if body.frame_id is not None and body.frame_id != open_frame.id:
        raise HTTPException(409, "This frame has changed. Refresh before completing it.")
    open_frame.status = "closed"
    open_frame.ended_at = time.time() * 1000
    open_frame.loser_name = loser_name
    detail = f"Frame {open_frame.frame_no} lost by {loser_name}" if loser_name else f"Frame {open_frame.frame_no} completed"
    record_session_event(
        db,
        event_type="frame_closed",
        table_id=table_id,
        session_key=ensure_session_key(db, sess),
        detail=detail,
        payload={
            "frame_no": open_frame.frame_no,
            "started_at": open_frame.started_at,
            "ended_at": open_frame.ended_at,
            "loser_name": loser_name,
            "players": players,
        },
    )
    log_action(db, "frame_close", detail, table_id=table_id)
    db.commit()
    queue_realtime_event(background_tasks, "table.updated", "floor", "live-floor")
    frames = active_session_frames(db, sess)
    return {
        "ok": True,
        "frame": serialize_frame(open_frame),
        "frames": [serialize_frame(frame) for frame in frames],
        "players": players,
    }

@router.post("/{table_id}/food")
def add_food(
    table_id: str,
    body: FoodItem,
    background_tasks: BackgroundTasks,
    request: Request,
    db: Session = Depends(get_mutation_db),
    user: dict = Depends(get_current_claims),
):
    intent = MoneyRequest(db, request, user, request_payload(body))
    if intent.replay is not None:
        return intent.replay
    table_id = require_known_table_id(table_id)
    sess = active_session_for_table(db, table_id, lock=True)
    if not sess:
        raise HTTPException(status_code=404, detail="No active session")
    assert_day_open(db)
    line = append_food_line(db, sess, body, user["username"])
    response = intent.remember({"ok": True, "food_total": sess.food_total, "item": line},
        kind="session_food", resource_id=sess.session_key)
    db.commit()
    queue_realtime_event(background_tasks, "session.orders.updated", "floor", "live-floor", "session-orders")
    queue_realtime_event(background_tasks, "table.updated", "floor", "live-floor")
    return response


@router.post("/{table_id}/send-saved-food")
@router.post("/{table_id}/send-food")
@router.post("/{table_id}/food-order")
def add_food_cart(table_id: str, body: FoodCart, background_tasks: BackgroundTasks, request: Request,
    db: Session = Depends(get_mutation_db), user: dict = Depends(get_current_claims)):
    from ordering import require_recovery_fields
    require_recovery_fields(request, body)
    intent = MoneyRequest(db, request, user, request_payload(body))
    if intent.replay is not None:
        return intent.replay
    table_id = require_known_table_id(table_id)
    sess = active_session_for_table(db, table_id, lock=True)
    if not sess or sess.session_key != body.session_key:
        raise HTTPException(409, "This cart is for an earlier session. Refresh the table.")
    assert_day_open(db)
    held = locked_held(db, body.ticket_id, body.ticket_version, target="table", table_id=table_id, session_key=sess.session_key)
    lines = [append_food_line(db, sess, FoodItem(**{
        **item.model_dump(), "session_key": body.session_key, "player_name": body.player_name,
    }), user["username"]) for item in body.items]
    from ordering import validate_recovered_order
    validate_recovered_order(body, sum(line["price"] for line in lines))
    ticket = sent_ticket(db, held, target="table", table_id=table_id, session_key=sess.session_key,
        player_name=body.player_name, items=lines, actor=user["username"])
    response = intent.remember({"ok": True, "food_total": sess.food_total, "items": lines, "ticket": ticket},
        kind="session_food", resource_id=sess.session_key)
    db.commit()
    queue_realtime_event(background_tasks, "session.orders.updated", "floor", "live-floor", "session-orders")
    queue_realtime_event(background_tasks, "table.updated", "floor", "live-floor")
    return response


def append_food_line(db, sess, body, actor):
    table_id = sess.table_id
    if body.session_key and body.session_key != sess.session_key:
        raise HTTPException(409, "This order is for an earlier session. Refresh the table.")
    menu_item = db.query(models.MenuItem).filter(
        models.MenuItem.name == body.item
    ).first()
    if not menu_item:
        raise HTTPException(status_code=404, detail="Item not in menu")
    if not menu_item.available:
        raise HTTPException(status_code=400, detail=f"{body.item} is currently unavailable")
    item_name = body.item
    if is_cigarette_item(body.item):
        if not body.mrp or body.mrp <= 0:
            raise HTTPException(status_code=400, detail="Enter cigarette price")
        unit_price = body.mrp + 3
        item_name = f"{body.item} (MRP ₹{body.mrp} + ₹3)"
    else:
        unit_price = menu_item.price
    if not isinstance(unit_price, int) or unit_price < 0:
        raise HTTPException(409, "This menu price needs owner review before ordering")
    price           = unit_price * body.qty
    items = session_food_lines(sess, include_cancelled=True)
    player_name = " ".join((body.player_name or "").strip().split())
    if player_name:
        players = json.loads(getattr(sess, "players_json", "[]") or "[]")
        if not players:
            players = clean_players(sess.customer_name, [], sess.split_name or "")
        player_lookup = {player.lower(): player for player in players}
        if player_name.lower() not in player_lookup:
            raise HTTPException(status_code=400, detail="Select a valid player for this table.")
        player_name = player_lookup[player_name.lower()]
    line = {"id": uuid.uuid4().hex, "item": item_name, "qty": body.qty, "price": price, "unit_price": unit_price, "served": False}
    if body.notes.strip():
        line["notes"] = body.notes.strip()
    if player_name:
        line["player_name"] = player_name
    items.append(line)
    store_session_food(sess, items)
    record_session_event(
        db,
        event_type="food_added",
        table_id=table_id,
        session_key=ensure_session_key(db, sess),
        detail=f"{table_id.upper()} added {line['item']} x{body.qty}",
        amount=price,
        payload={
            "item": line["item"],
            "qty": body.qty,
            "price": price,
            "player_name": player_name,
            "food_total": sess.food_total,
        },
        actor=actor,
    )
    log_action(
        db,
        "food_add",
        f"{table_id.upper()} added {line['item']} x{body.qty}",
        amount=price,
        table_id=table_id,
        staff=actor,
    )
    return line

def change_session_food(db, table_id, order_id, session_key, *, quantity=None, served=None, cancel=False, actor):
    table_id = require_known_table_id(table_id)
    sess = active_session_for_table(db, table_id, lock=True)
    if not sess or sess.session_key != session_key:
        raise HTTPException(409, "This order is for an earlier session. Refresh the table.")
    assert_day_open(db)
    rows = session_food_lines(sess, include_cancelled=True)
    line = next((row for row in rows if row["id"] == order_id), None)
    if not line:
        raise HTTPException(404, "Session order not found")
    if line.get("cancelled_at"):
        if cancel:
            return sess, False
        raise HTTPException(409, "This order was cancelled")
    before = dict(line)
    if quantity is not None:
        unit = line.get("unit_price", line["price"] // line["qty"])
        line.update(qty=quantity, price=unit * quantity, unit_price=unit)
    if served is not None:
        line["served"] = served
    if cancel:
        line["cancelled_at"] = time.time() * 1000
    if before == line:
        return sess, False
    store_session_food(sess, rows)
    sync_session_line(db, sess.session_key, line)
    record_session_event(db, event_type="food_cancelled" if cancel else "food_updated", table_id=table_id,
        session_key=sess.session_key, actor=actor, detail=f"{line['item']} {'cancelled' if cancel else 'updated'}", payload={"before": before, "after": line})
    log_action(db, "food_cancel" if cancel else "food_update", f"{table_id.upper()} {line['item']} {'cancelled' if cancel else 'updated'}", table_id=table_id, staff=actor)
    return sess, True

@router.patch("/{table_id}/food/{order_id}")
def update_session_food(table_id: str, order_id: str, body: SessionFoodUpdate, background_tasks: BackgroundTasks,
    db: Session = Depends(get_mutation_db), user: dict = Depends(get_current_claims)):
    sess, changed = change_session_food(db, table_id, order_id, body.session_key, quantity=body.quantity, served=body.served, actor=user["username"])
    db.commit()
    if changed:
        queue_realtime_event(background_tasks, "session.orders.updated", "floor", "live-floor", "session-orders")
        queue_realtime_event(background_tasks, "table.updated", "floor", "live-floor")
    return {"ok": True, "food_total": sess.food_total}

@router.delete("/{table_id}/food/{order_id}")
def cancel_session_food(table_id: str, order_id: str, session_key: str, background_tasks: BackgroundTasks,
    db: Session = Depends(get_mutation_db), user: dict = Depends(get_current_claims)):
    sess, changed = change_session_food(db, table_id, order_id, session_key, cancel=True, actor=user["username"])
    db.commit()
    if changed:
        queue_realtime_event(background_tasks, "session.orders.updated", "floor", "live-floor", "session-orders")
        queue_realtime_event(background_tasks, "table.updated", "floor", "live-floor")
    return {"ok": True, "food_total": sess.food_total}

@router.post("/{table_id}/notes")
def update_notes(
    table_id: str,
    body: UpdateNotes,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_mutation_db),
):
    table_id = require_known_table_id(table_id)
    sess = active_session_for_table(db, table_id, lock=True)
    if not sess:
        raise HTTPException(status_code=404, detail="No active session")
    sess.notes = body.notes
    db.commit()
    queue_realtime_event(background_tasks, "table.updated", "floor", "live-floor")
    return {"ok": True}

@router.post("/{table_id}/reserve")
def reserve(
    table_id: str,
    body: Reservation,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_mutation_db),
):
    table_id = require_known_table_id(table_id)
    name = normalize_person_name(body.name)
    if not name:
        raise HTTPException(status_code=400, detail="Reservation name is required.")
    sess = active_session_for_table(db, table_id)
    if is_active_session(sess):
        raise HTTPException(status_code=400, detail="Table is already running.")
    booking_dt = booking_datetime_from_clock(body.time)
    duration = 60
    booking_end = booking_dt + timedelta(minutes=duration)
    table_code = table_id.upper()
    existing = db.query(models.Booking).filter(models.Booking.status == "booked").all()
    for booking in existing:
        if (booking.table_id or "").upper() != table_code:
            continue
        existing_start = datetime.fromisoformat(booking.booking_time)
        existing_end = existing_start + timedelta(minutes=booking.duration_mins)
        if booking_dt < existing_end and booking_end > existing_start:
            raise HTTPException(status_code=400, detail=f"Booking conflict on {table_code}")
    booking = models.Booking(
        customer_name=name,
        phone="",
        table_id=table_code,
        table_type="POOL" if table_id == "t5" else "SNOOKER",
        booking_time=booking_dt.isoformat(timespec="minutes"),
        duration_mins=duration,
        notes="Quick table reservation",
        status="booked",
        created_at=get_ist_now().strftime("%d/%m/%Y, %H:%M"),
        ts=time.time() * 1000,
        pricing_json=json.dumps(booking_prices(db, "hourly", "")),
    )
    db.add(booking)
    if sess and not is_active_session(sess):
        db.delete(sess)
    db.commit()
    db.refresh(booking)
    queue_realtime_event(background_tasks, "reservation.changed", "reservations", "bookings")
    queue_realtime_event(background_tasks, "table.updated", "floor", "live-floor")
    return {"ok": True, "booking_id": booking.id}

@router.delete("/{table_id}/reserve")
def cancel_reserve(
    table_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_mutation_db),
):
    table_id = require_known_table_id(table_id)
    sess = active_session_for_table(db, table_id)
    table_code = normalize_table_id(table_id).upper()
    booking = (
        db.query(models.Booking)
        .filter(models.Booking.status == "booked", models.Booking.table_id == table_code)
        .order_by(models.Booking.booking_time.asc())
        .first()
    )
    if booking:
        booking.status = "cancelled"
    if sess and not is_active_session(sess):
        db.delete(sess)
    if booking or sess:
        db.commit()
        queue_realtime_event(background_tasks, "reservation.changed", "reservations", "bookings")
        queue_realtime_event(background_tasks, "table.updated", "floor", "live-floor")
    return {"ok": True}

@router.get("/active")
def get_active(db: Session = Depends(get_db)):
    sessions = db.query(models.ActiveSession).all()
    result = []
    for s in sessions:
        if not is_active_session(s):
            continue
        result.append(serialize_live_session(db, s))
    return result


@router.get("/tables")
def get_table_state(db: Session = Depends(get_db)):
    return build_table_state(db)


@router.get("/live-floor")
def get_live_floor_state(db: Session = Depends(get_db)):
    return build_live_floor_state(db)

@router.get("/history/{table_id}")
def table_history(table_id: str, db: Session = Depends(get_db)):
    table_id = require_known_table_id(table_id)
    txns = db.query(models.Transaction).filter(
        models.Transaction.table_id == normalize_table_id(table_id).upper()
    ).order_by(models.Transaction.ts.desc()).limit(10).all()
    txn_ids = [txn.id for txn in txns]
    frames_by_txn: dict[int, list[models.ClosedSessionFrame]] = {}
    if txn_ids:
        closed_frames = (
            db.query(models.ClosedSessionFrame)
            .filter(models.ClosedSessionFrame.transaction_id.in_(txn_ids))
            .order_by(models.ClosedSessionFrame.frame_no.asc())
            .all()
        )
        for frame in closed_frames:
            frames_by_txn.setdefault(frame.transaction_id, []).append(frame)
    return [
        {
            "id": t.id,
            "date":  t.date, "nm": t.customer_name,
            "dur":   t.duration, "tot": t.total,
            "notes": t.notes or "",
            "payment_method": t.payment_method or "Cash",
            "billing_mode": getattr(t, "billing_mode", "single") or "single",
            "players": json.loads(getattr(t, "players_json", "[]") or "[]"),
            "payer_name": getattr(t, "payer_name", "") or "",
            "session_key": getattr(t, "session_key", "") or "",
            "session_started_at": getattr(t, "session_started_at", 0) or 0,
            "session_ended_at": getattr(t, "session_ended_at", 0) or 0,
            "frames": [
                serialize_closed_frame(frame)
                for frame in frames_by_txn.get(t.id, [])
            ],
        }
        for t in txns
    ]

@router.get("/audit/{table_id}")
def table_audit(table_id: str, limit: int = 30, db: Session = Depends(get_db)):
    table_id = require_known_table_id(table_id)
    table_code = normalize_table_id(table_id).upper()
    rows = db.query(models.AuditLog).filter(
        func.upper(models.AuditLog.table_id) == table_code
    ).order_by(models.AuditLog.ts.desc()).limit(max(1, min(limit, 100))).all()
    return [
        {
            "date": row.date,
            "ts": row.ts,
            "table_id": row.table_id,
            "action": row.action,
            "severity": row.severity,
            "detail": row.detail,
            "amount": row.amount or 0,
        }
        for row in rows
    ]

@router.get("/events/{table_id}")
def table_events(table_id: str, limit: int = 50, db: Session = Depends(get_db)):
    table_id = require_known_table_id(table_id)
    table_code = normalize_table_id(table_id).upper()
    rows = db.query(models.SessionEvent).filter(
        func.upper(models.SessionEvent.table_id) == table_code
    ).order_by(models.SessionEvent.ts.desc()).limit(max(1, min(limit, 100))).all()
    return [serialize_session_event(row) for row in rows]

@router.post("/maintenance/{table_id}")
def set_maintenance(
    table_id: str,
    body: MaintenanceBody,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_mutation_db),
):
    table_id = require_known_table_id(table_id)
    existing = maintenance_for_table(db, table_id)
    if existing:
        existing.reason = body.reason
        existing.since  = get_ist_now().strftime("%d/%m/%Y, %H:%M")
    else:
        db.add(models.TableMaintenance(
            table_id = table_id,
            reason   = body.reason,
            since    = get_ist_now().strftime("%d/%m/%Y, %H:%M"),
        ))
    db.commit()
    queue_realtime_event(background_tasks, "table.maintenance_changed", "floor", "live-floor")
    queue_realtime_event(background_tasks, "inventory.updated", "inventory", "maintenance")
    return {"ok": True}

@router.delete("/maintenance/{table_id}")
def clear_maintenance(
    table_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_mutation_db),
):
    table_id = require_known_table_id(table_id)
    m = maintenance_for_table(db, table_id)
    if m:
        db.delete(m)
        db.commit()
        queue_realtime_event(background_tasks, "table.maintenance_changed", "floor", "live-floor")
        queue_realtime_event(background_tasks, "inventory.updated", "inventory", "maintenance")
    return {"ok": True}

@router.get("/maintenance")
def get_maintenance(db: Session = Depends(get_db)):
    items = db.query(models.TableMaintenance).all()
    return {normalize_table_id(m.table_id): {"reason": m.reason, "since": m.since} for m in items}
