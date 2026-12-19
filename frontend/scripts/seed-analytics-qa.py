"""Deterministic report fixture, restricted to the disposable navigation DB."""
import json
import os
from pathlib import Path
import runpy
import sys
from datetime import timedelta

if os.environ.get("DATABASE_URL") != "sqlite:////private/tmp/hsr-navigation-phase1-qa.db":
    raise SystemExit("Only the isolated navigation QA database is permitted")
ROOT = Path(__file__).resolve().parents[2]
runpy.run_path(str(Path(__file__).with_name("seed-navigation-qa.py")))
sys.path.insert(0, str(ROOT / "backend"))
from database import SessionLocal
from hsr_config import IST_TZ
from money import business_bounds
import models

start, _ = business_bounds()
rows = [(0, 11, 320, 40, "Cash"), (0, 12, 160, 80, "UPI"),
        (-1, 15, 200, 20, "Cash"), (-3, 14, 300, 0, "UPI"),
        (-40, 16, 500, 50, "Cash")]
with SessionLocal() as db:
    for i, (offset, hour, play, food, method) in enumerate(rows, 1):
        at = (start + timedelta(days=offset)).replace(hour=hour)
        db.add(models.Transaction(date=at.strftime("%d/%m/%Y, %H:%M:%S"),
            ts=at.timestamp()*1000, table_id="T1" if i % 2 else "T3",
            customer_name="QA Analytics Regular" if i % 2 else "QA Analytics Guest",
            duration=60, play_charge=play, food_charge=food, total=play+food,
            food_json=json.dumps([{"item":"QA Tea", "qty":food//20,"price":food}]) if food else "[]",
            payment_method=method, session_key=f"qa-analytics-{i}"))
    boundary = start - timedelta(milliseconds=1)
    db.add(models.Transaction(date=boundary.strftime("%d/%m/%Y, %H:%M:%S"),
        ts=boundary.timestamp()*1000, table_id="T5", customer_name="QA Cutoff Guest",
        duration=30, play_charge=100, food_charge=0, total=100, session_key="qa-cutoff"))
    for offset, total, cancelled in [(0,60,0),(-1,40,0),(0,999,1)]:
        at = (start + timedelta(days=offset)).replace(hour=13)
        db.add(models.FoodOnlyOrder(date=at.strftime("%d/%m/%Y, %H:%M:%S"),
            ts=at.timestamp()*1000, customer_name="QA Analytics Counter",
            items=json.dumps([{"item":"QA Tea","qty":total//20,"price":total}]),
            total=total, payment_method="Cash", cancelled_at=cancelled))
    day = (start-timedelta(days=3)).strftime("%d/%m/%Y")
    db.add(models.DayClose(business_date=day, opened_float=100, counted_cash=100,
        expected_cash=100, variance=0, payment_breakdown_json='{"Cash":0,"UPI":300}',
        snapshot_json='{"total_revenue":300,"total_sessions":1}',
        closed_at=(start-timedelta(days=2)).strftime("%d/%m/%Y, %H:%M:%S"), closed_by="QA Owner"))
    db.commit()
print(json.dumps({"fixture":"analytics-qa", "today":start.strftime("%Y-%m-%d"),
    "window_start_ms":start.timestamp()*1000, "boundary_before_cutoff_ms":boundary.timestamp()*1000,
    "transactions":6, "counter_orders":3, "stored_closes":1}))
