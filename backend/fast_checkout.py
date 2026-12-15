"""Tender allocation is atomic with the existing receipt and payment ledger."""
import json
from typing import Literal
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictInt
import models


class TenderPart(BaseModel):
    model_config = ConfigDict(extra="forbid")
    method: Literal["Cash", "UPI"]
    amount: StrictInt = Field(gt=0, le=10000000)


def request_payload(proposal):
    if proposal is None:
        return None
    data = proposal.model_dump()
    # Old persisted receipt fingerprints predate these optional fields.
    for key in ("cash_tendered", "payment_split"):
        if data[key] is None:
            data.pop(key)
    if not data["upi_received"]:
        data.pop("upi_received")
    return data


def allocate(total, method, proposal, *, fast=False):
    if method == "Split":
        if not fast or not proposal or not proposal.payment_split:
            raise HTTPException(422, "Use fast checkout for Cash + UPI split payments")
        rows = [part.model_dump() for part in proposal.payment_split]
        if len(rows) != 2 or {row["method"] for row in rows} != {"Cash", "UPI"} or sum(row["amount"] for row in rows) != total:
            raise HTTPException(422, "Cash and UPI must each be positive and add up to the bill")
        rows.sort(key=lambda row: row["method"])
    else:
        if proposal and proposal.payment_split:
            raise HTTPException(422, "Split amounts require Split payment mode")
        rows = [] if method == "Credit" else [{"method": method, "amount": total}]
    details = []
    for row in rows:
        detail = dict(row)
        if fast and row["method"] == "Cash":
            tendered = proposal.cash_tendered
            if tendered is None or tendered < row["amount"]:
                raise HTTPException(422, "Cash tendered must cover the cash portion")
            detail.update(tendered=tendered, change=tendered - row["amount"])
        if row["method"] == "UPI":
            if fast and not proposal.upi_received:
                raise HTTPException(422, "Verify UPI receipt before marking it received")
            if fast:
                detail.update(received=True, reference=proposal.payment_reference.strip())
        details.append(detail)
    return rows, details if fast else []


def receipt_details(db, transaction_id):
    payment = db.query(models.Payment).filter_by(transaction_id=transaction_id).first()
    if not payment:
        return []
    try:
        rows = json.loads(payment.allocation_json or "[]")
        return rows if isinstance(rows, list) else []
    except (ValueError, TypeError):
        return []


def valid_details(raw, parts, reference):
    try:
        rows = json.loads(raw or "[]")
        if not isinstance(rows, list) or len(rows) != len(parts):
            return False
        actual = {}
        for row in rows:
            method, value = row.get("method"), row.get("amount")
            if method in actual or type(value) is not int or value < 0:
                return False
            actual[method] = value
            if method == "Cash":
                tendered, change = row.get("tendered"), row.get("change")
                if type(tendered) is not int or type(change) is not int or tendered < value or change != tendered - value:
                    return False
            elif method == "UPI":
                if row.get("received") is not True or row.get("reference", "") != (reference or ""):
                    return False
            else:
                return False
        return actual == parts
    except (ValueError, TypeError, AttributeError):
        return False
