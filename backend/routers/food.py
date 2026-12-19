from fastapi import APIRouter, BackgroundTasks, HTTPException, Depends, Request, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from database import get_db, get_mutation_db
from typing import List, Literal
import models, json, time
from collections import Counter, defaultdict
from hsr_config import format_ist_now
from realtime import queue_realtime_event
from audit import log_action
from deps import get_current_claims
from money import MoneyRequest, assert_day_open
from report_scope import ReportScope, report_scope
from ordering import HeldOrder, save_hold, payload as ticket_payload, locked_held, sent_ticket, change_status, request_payload

router = APIRouter()
PAYMENT_METHODS = {"Cash", "UPI", "Card"}

class FoodOrderItem(BaseModel):
    item: str = Field(min_length=1, max_length=80)
    qty:  int = Field(ge=1, le=100)
    mrp:  int | None = Field(default=None, ge=1, le=100000)
    notes: str = Field(default="", max_length=240)

class FoodOnlyOrderBody(BaseModel):
    customer_name: str = Field(default="", max_length=80)
    items:         List[FoodOrderItem] = Field(max_length=100)
    payment_method: Literal["Cash", "UPI", "Card"] = "Cash"
    ticket_id: str | None = None
    ticket_version: int | None = Field(default=None, ge=1)
    expected_total: int | None = Field(default=None, ge=0, le=100000000, strict=True)
    submitted_at_ms: int | None = Field(default=None, ge=1, le=32503680000000, strict=True)

class RestoreFoodOrderBody(BaseModel):
    date: str = Field(default="", max_length=80)
    ts: float | None = None
    customer_name: str = Field(default="", max_length=80)
    items: list[dict] = Field(default_factory=list)
    total: int = Field(default=0, ge=0, le=1000000)
    payment_method: str = "Cash"

def is_cigarette_item(name: str) -> bool:
    return "cigarette" in (name or "").lower() or "cigg" in (name or "").lower()

def _food_order_payload(order: models.FoodOnlyOrder):
    return {
        "id":             order.id,
        "date":           order.date,
        "ts":             order.ts,
        "customer_name":  order.customer_name,
        "items":          json.loads(order.items or "[]"),
        "total":          order.total,
        "payment_method": order.payment_method or "Cash",
    }

@router.post("/send-saved")
@router.post("/send")
@router.post("/order")
def place_food_order(
    body: FoodOnlyOrderBody,
    background_tasks: BackgroundTasks,
    request: Request,
    db: Session = Depends(get_mutation_db),
    user: dict = Depends(get_current_claims),
):
    from ordering import require_recovery_fields
    require_recovery_fields(request, body)
    intent = MoneyRequest(db, request, user, request_payload(body))
    if intent.replay is not None:
        return intent.replay
    assert_day_open(db)
    held = locked_held(db, body.ticket_id, body.ticket_version, target="counter")
    if not body.items:
        raise HTTPException(status_code=400, detail="No items in order")
    payment_method = body.payment_method

    total    = 0
    order    = []
    for fi in body.items:
        menu_item = db.query(models.MenuItem).filter(models.MenuItem.name == fi.item).first()
        if not menu_item:
            raise HTTPException(status_code=404, detail=f"{fi.item} not found")
        if not menu_item.available:
            raise HTTPException(status_code=400, detail=f"{fi.item} is currently unavailable")
        item_name = fi.item
        if is_cigarette_item(fi.item):
            if not fi.mrp or fi.mrp <= 0:
                raise HTTPException(status_code=400, detail="Enter cigarette price")
            unit_price = fi.mrp + 3
            item_name = f"{fi.item} (MRP ₹{fi.mrp} + ₹3)"
        else:
            unit_price = menu_item.price
        if not isinstance(unit_price, int) or unit_price < 0:
            raise HTTPException(409, "This menu price needs owner review before ordering")
        price = unit_price * fi.qty
        total += price
        order.append({"item": item_name, "qty": fi.qty, "price": price, **({"notes": fi.notes.strip()} if fi.notes.strip() else {})})

    from ordering import validate_recovered_order
    validate_recovered_order(body, total)
    saved = models.FoodOnlyOrder(
        date          = format_ist_now(),
        ts            = time.time() * 1000,
        customer_name = body.customer_name,
        items         = json.dumps(order),
        total         = total,
        payment_method = payment_method,
    )
    db.add(saved)
    db.flush()
    ticket = sent_ticket(db, held, target="counter", items=order, actor=user["username"],
        customer_name=body.customer_name, payment_method=payment_method, food_order_id=saved.id)
    response = intent.remember({"ok": True, "id": saved.id, "total": total, "items": order,
        "payment_method": payment_method, "ticket": ticket}, kind="food_order", resource_id=saved.id)
    db.commit()
    queue_realtime_event(background_tasks, "order.placed", "orders", "orders", "food-stats")
    return response

@router.get("/orders")
def get_food_orders(db: Session = Depends(get_db), scope: ReportScope = Depends(report_scope)):
    orders = db.query(models.FoodOnlyOrder).filter(models.FoodOnlyOrder.cancelled_at == 0).order_by(models.FoodOnlyOrder.ts.desc()).all()
    return [_food_order_payload(o) for o in scope.rows(orders)]

@router.delete("/orders/{order_id}")
def cancel_food_order(
    order_id: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_mutation_db),
    claims: dict = Depends(get_current_claims),
):
    order = db.query(models.FoodOnlyOrder).filter(models.FoodOnlyOrder.id == order_id).with_for_update().first()
    if not order:
        raise HTTPException(status_code=404, detail="Food order not found")
    if order.cancelled_at:
        return {"ok": True}
    assert_day_open(db, row=order)
    order.cancelled_at = time.time() * 1000
    for ticket in db.query(models.OrderTicket).filter_by(food_order_id=order_id).all():
        ticket.cancelled_from_status, ticket.status = ticket.status, "cancelled"
        ticket.version += 1
        ticket.updated_at = time.time() * 1000
    log_action(db, "order_cancel", f"Cafe order {order.id} cancelled", staff=claims["username"], amount=order.total)
    db.commit()
    queue_realtime_event(background_tasks, "order.cancelled", "orders", "orders", "food-stats")
    return {"ok": True}

@router.post("/orders/{order_id}/restore")
def restore_food_order(
    order_id: int,
    body: RestoreFoodOrderBody,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_mutation_db),
    claims: dict = Depends(get_current_claims),
):
    order = db.query(models.FoodOnlyOrder).filter(models.FoodOnlyOrder.id == order_id).with_for_update().first()
    if not order:
        raise HTTPException(status_code=404, detail="Original food order not found")
    if not order.cancelled_at:
        return _food_order_payload(order)
    assert_day_open(db, row=order)
    # Undo restores only the persisted receipt, never client-supplied financial data.
    order.cancelled_at = 0
    for ticket in db.query(models.OrderTicket).filter_by(food_order_id=order_id).all():
        ticket.status = ticket.cancelled_from_status or "new"
        ticket.version += 1
        ticket.updated_at = time.time() * 1000
    log_action(db, "order_restore", f"Cafe order {order.id} restored", staff=claims["username"], amount=order.total)
    db.commit()
    db.refresh(order)
    queue_realtime_event(background_tasks, "order.restored", "orders", "orders", "food-stats")
    return _food_order_payload(order)


class TicketStatusBody(BaseModel):
    status: Literal["preparing", "ready", "served"]
    version: int = Field(ge=1)


@router.get("/tickets")
def get_tickets(status: Literal["all", "active", "held", "new", "preparing", "ready", "served", "cancelled"] = "all",
    session_key: str = "", offset: int = Query(default=0, ge=0), limit: int = Query(default=50, ge=1, le=100), db: Session = Depends(get_db)):
    query = db.query(models.OrderTicket)
    if session_key:
        query = query.filter_by(session_key=session_key)
    if status == "active":
        query = query.filter(models.OrderTicket.status.notin_(["served", "cancelled"]))
    elif status != "all":
        query = query.filter_by(status=status)
    query = query.order_by(models.OrderTicket.created_at if status in {"active", "held", "new", "preparing", "ready"} else models.OrderTicket.updated_at.desc(), models.OrderTicket.id)
    rows = query.offset(offset).limit(limit + 1).all()
    return {"tickets": [ticket_payload(ticket) for ticket in rows[:limit]], "has_more": len(rows) > limit}


@router.post("/tickets/hold")
def hold_ticket(body: HeldOrder, db: Session = Depends(get_mutation_db), user: dict = Depends(get_current_claims)):
    ticket = save_hold(db, body, user["username"])
    result = ticket_payload(ticket)
    db.commit()
    return result


@router.patch("/tickets/{ticket_id}")
def update_ticket(ticket_id: str, body: TicketStatusBody, db: Session = Depends(get_mutation_db), user: dict = Depends(get_current_claims)):
    ticket = db.query(models.OrderTicket).filter_by(id=ticket_id).with_for_update().first()
    if not ticket:
        raise HTTPException(404, "Ticket not found")
    change_status(db, ticket, body.status, body.version, user["username"])
    result = ticket_payload(ticket)
    db.commit()
    return result


@router.delete("/tickets/{ticket_id}")
def discard_held_ticket(ticket_id: str, version: int, db: Session = Depends(get_mutation_db), user: dict = Depends(get_current_claims)):
    ticket = db.query(models.OrderTicket).filter_by(id=ticket_id).with_for_update().first()
    if not ticket or ticket.status != "held" or ticket.version != version:
        raise HTTPException(409, "Only the current held draft can be discarded. Reload tickets.")
    ticket.status, ticket.updated_at = "cancelled", time.time() * 1000
    ticket.version += 1
    log_action(db, "held_order_discarded", f"Discarded held order {ticket.id[:8]}", staff=user["username"])
    db.commit()
    return {"ok": True}

@router.get("/stats")
def get_food_stats(db: Session = Depends(get_db), scope: ReportScope = Depends(report_scope)):
    # Count item sales from both session transactions and food-only orders
    counter = Counter()
    revenue_counter = defaultdict(int)

    # From session transactions
    txns = scope.rows(db.query(models.Transaction).all())
    for t in txns:
        try:
            items = json.loads(t.food_json or "[]")
            for item in items:
                counter[item["item"]] += item["qty"]
                revenue_counter[item["item"]] += item.get("price", 0)
        except: pass

    # From food-only orders
    orders = scope.rows(db.query(models.FoodOnlyOrder).filter(models.FoodOnlyOrder.cancelled_at == 0).all())
    for o in orders:
        try:
            items = json.loads(o.items or "[]")
            for item in items:
                counter[item["item"]] += item["qty"]
                revenue_counter[item["item"]] += item.get("price", 0)
        except: pass

    # Get menu prices
    menu_items = db.query(models.MenuItem).all()
    price_map  = {m.name: m.price for m in menu_items}

    result = [
        {
            "name":     name,
            "qty":      qty,
            "revenue":  revenue_counter[name] or qty * price_map.get(name, 0),
        }
        for name, qty in counter.most_common()
    ]
    return result
