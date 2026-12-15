"""Kitchen tickets are workflow metadata; only existing send endpoints create charges."""
import json
import time
import uuid
from datetime import datetime
from typing import Literal
from fastapi import HTTPException
from pydantic import BaseModel, Field
import models
from audit import log_action
from session_food import session_food_lines, store_session_food
from session_identity import is_active_session
from money import business_date
from hsr_config import IST_TZ


def request_payload(body):
    # Preserve fingerprints of receipts created before optional ordering fields existed.
    data = body.model_dump()
    for field in ["ticket_id", "ticket_version", "expected_total", "submitted_at_ms"]:
        if data.get(field) is None:
            data.pop(field, None)
    for row in data.get("items", [data]):
        if not row.get("notes"):
            row.pop("notes", None)
    return data


def validate_recovered_order(body, total):
    # Replay is checked first; only an uncommitted order is guarded.
    if body.expected_total is not None and body.expected_total != total:
        raise HTTPException(409, "Menu prices changed. Review this saved order before sending again.")
    if body.submitted_at_ms is not None:
        age = time.time() * 1000 - body.submitted_at_ms
        submitted = datetime.fromtimestamp(body.submitted_at_ms / 1000, IST_TZ)
        if age < -60000 or age > 86400000 or business_date(submitted) != business_date():
            raise HTTPException(409, "This saved order belongs to another business day or has an invalid time. Review it before sending again.")


def require_recovery_fields(request, body):
    if "send-saved" in request.url.path and (body.expected_total is None or body.submitted_at_ms is None):
        raise HTTPException(428, "Saved orders require the original total and submission time.")


class DraftItem(BaseModel):
    item: str = Field(min_length=1, max_length=80)
    qty: int = Field(ge=1, le=100)
    mrp: int | None = Field(default=None, ge=1, le=100000)
    notes: str = Field(default="", max_length=240)


class HeldOrder(BaseModel):
    draft_key: str = Field(pattern=r"^[0-9a-f]{32}$")
    target: Literal["table", "counter"]
    table_id: str = ""
    session_key: str = ""
    player_name: str = Field(default="", max_length=80)
    customer_name: str = Field(default="", max_length=80)
    payment_method: Literal["Cash", "UPI", "Card"] = "Cash"
    items: list[DraftItem] = Field(min_length=1, max_length=100)
    ticket_id: str | None = None
    ticket_version: int | None = Field(default=None, ge=1)


def payload(ticket):
    return {key: getattr(ticket, key) for key in ["id", "target", "table_id", "session_key", "player_name",
        "customer_name", "payment_method", "status", "version", "created_at", "updated_at", "food_order_id"]} | {
        "items": json.loads(ticket.items_json)}


def locked_held(db, ticket_id, version, *, target, table_id="", session_key=""):
    if not ticket_id:
        if version is not None:
            raise HTTPException(422, "A ticket version requires a held ticket")
        return None
    ticket = db.query(models.OrderTicket).filter_by(id=ticket_id).with_for_update().first()
    if not ticket or ticket.status != "held" or ticket.version != version:
        raise HTTPException(409, "This held order changed. Reload held orders before sending.")
    if (ticket.target, ticket.table_id, ticket.session_key) != (target, table_id, session_key):
        raise HTTPException(409, "A held order cannot be sent to a different table or session.")
    return ticket


def save_hold(db, body, actor):
    table_id = body.table_id.strip().lower() if body.target == "table" else ""
    session_key = body.session_key if body.target == "table" else ""
    if body.target == "table":
        session = db.get(models.ActiveSession, table_id)
        if not session or not is_active_session(session) or session.session_key != session_key:
            raise HTTPException(409, "This table session changed. Refresh before holding this order.")
    for item in body.items:
        if not db.query(models.MenuItem).filter_by(name=item.item).first():
            raise HTTPException(404, f"{item.item} is no longer in the menu")
    if not body.ticket_id:
        existing = db.get(models.OrderTicket, body.draft_key)
        if existing:
            same = (existing.target, existing.table_id, existing.session_key, existing.player_name, existing.customer_name,
                existing.payment_method, json.loads(existing.items_json)) == (body.target, table_id, session_key,
                body.player_name, body.customer_name, body.payment_method, [item.model_dump() for item in body.items])
            if existing.status == "held" and same:
                return existing
            raise HTTPException(409, "This draft was already saved or sent. Reload held orders.")
    ticket = locked_held(db, body.ticket_id, body.ticket_version, target=body.target, table_id=table_id, session_key=session_key)
    now = time.time() * 1000
    if ticket is None:
        ticket = models.OrderTicket(id=body.draft_key, target=body.target, table_id=table_id, session_key=session_key,
            status="held", version=1, created_at=now)
        db.add(ticket)
    else:
        ticket.version += 1
    ticket.updated_at = now
    ticket.player_name, ticket.customer_name, ticket.payment_method = body.player_name, body.customer_name, body.payment_method
    ticket.items_json = json.dumps([item.model_dump() for item in body.items])
    log_action(db, "order_held", f"Held order {ticket.id[:8]}", staff=actor, table_id=table_id)
    db.flush()
    return ticket


def sent_ticket(db, held, *, target, items, actor, table_id="", session_key="", player_name="", customer_name="", payment_method="Cash", food_order_id=None):
    now = time.time() * 1000
    ticket = held or models.OrderTicket(id=uuid.uuid4().hex, target=target, table_id=table_id, session_key=session_key,
        created_at=now, version=0)
    ticket.version += 1
    ticket.status, ticket.updated_at = "new", now
    ticket.player_name, ticket.customer_name = player_name, customer_name
    ticket.payment_method, ticket.food_order_id = payment_method, food_order_id
    ticket.items_json = json.dumps(items)
    db.add(ticket)
    db.flush()
    log_action(db, "order_sent", f"Sent order {ticket.id[:8]}", staff=actor, table_id=table_id)
    return payload(ticket)


def change_status(db, ticket, status, version, actor):
    if ticket.version != version:
        raise HTTPException(409, "This ticket changed on another counter. Reload and try again.")
    next_status = {"new": "preparing", "preparing": "ready", "ready": "served"}
    if next_status.get(ticket.status) != status:
        raise HTTPException(409, "Reload the ticket before changing its status.")
    ticket.status, ticket.updated_at = status, time.time() * 1000
    ticket.version += 1
    if status == "served" and ticket.target == "table":
        session = db.query(models.ActiveSession).filter_by(session_key=ticket.session_key).with_for_update().first()
        if session and is_active_session(session):
            ids = {row.get("id") for row in json.loads(ticket.items_json)}
            rows = session_food_lines(session, include_cancelled=True)
            for row in rows:
                if row["id"] in ids and not row.get("cancelled_at"):
                    row["served"] = True
            store_session_food(session, rows)
    log_action(db, "ticket_status", f"Order {ticket.id[:8]}: {status}", staff=actor, table_id=ticket.table_id)


def sync_session_line(db, session_key, line):
    for ticket in db.query(models.OrderTicket).filter_by(session_key=session_key).filter(models.OrderTicket.status != "held").all():
        rows = json.loads(ticket.items_json)
        if not any(row.get("id") == line["id"] for row in rows):
            continue
        rows = [dict(line) if row.get("id") == line["id"] else row for row in rows]
        ticket.items_json = json.dumps(rows)
        active = [row for row in rows if not row.get("cancelled_at")]
        if not active:
            ticket.status = "cancelled"
        elif all(row.get("served") for row in active):
            ticket.status = "served"
        ticket.version += 1
        ticket.updated_at = time.time() * 1000
