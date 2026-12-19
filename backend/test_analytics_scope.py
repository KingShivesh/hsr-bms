"""Read-only Analytics/date regressions; fixture refuses production databases."""
import csv
import io
import json
import unittest
from datetime import timedelta
from types import SimpleNamespace

from fastapi import HTTPException
from sqlalchemy import func, select
import test_session_engine as fixture
from deps import create_token
from hsr_config import IST_TZ
from money import business_bounds
from report_scope import ReportScope

models, SessionLocal = fixture.models, fixture.SessionLocal


class AnalyticsScopeTests(unittest.TestCase):
    setUp = fixture.SessionEngineTests.setUp
    tearDown = fixture.SessionEngineTests.tearDown
    call = fixture.SessionEngineTests.call

    def seed(self):
        start, _ = business_bounds()
        with SessionLocal() as db:
            for at, name in [(start-timedelta(milliseconds=1), "QA Before cutoff"), (start, "QA At cutoff")]:
                db.add(models.Transaction(date=at.strftime("%d/%m/%Y, %H:%M:%S"), ts=at.timestamp()*1000,
                    table_id="T1", customer_name=name, duration=60, play_charge=100,
                    food_charge=20, total=120, food_json='[{"item":"QA Engine Tea","qty":1,"price":20}]'))
            for cancelled in (0, 1):
                db.add(models.FoodOnlyOrder(date=start.strftime("%d/%m/%Y, %H:%M:%S"), ts=start.timestamp()*1000,
                    total=20 if not cancelled else 999, cancelled_at=cancelled,
                    items='[{"item":"QA Engine Tea","qty":1,"price":20}]'))
            db.add(models.DayClose(business_date=start.strftime("%d/%m/%Y"),
                snapshot_json='{"total_revenue":140,"total_sessions":1}',
                payment_breakdown_json='{"Cash":140}', expected_cash=140, counted_cash=140, variance=0))
            db.commit()
        day = start.strftime("%Y-%m-%d")
        return {"from_date":day, "to_date":day}

    def test_invalid_ranges_fail_closed(self):
        for args in [("2026-01-01", ""), ("", "2026-01-01"), ("2026-02-30", "2026-03-01"), ("2026-12-20", "2026-12-19")]:
            with self.assertRaises(HTTPException): ReportScope(*args)
        for path in ["/reports/history", "/reports/dashboard", "/reports/export", "/reports/top-customers", "/reports/table-utilization", "/reports/advanced-analytics", "/reports/shifts", "/food/orders", "/food/stats", "/operations/audit-logs"]:
            self.call("GET", path, expected=422, params={"from_date":"2026-12-19"})

    def test_three_am_boundary_and_legacy_dates(self):
        scope = ReportScope("2026-12-19", "2026-12-19")
        rows = [SimpleNamespace(ts=0, date="19/12/2026, 02:59:59"), SimpleNamespace(ts=0, date="19/12/2026, 03:00:00")]
        self.assertEqual(scope.rows(rows), [rows[1]])
        self.assertEqual(ReportScope().rows(rows), rows)

    def test_shared_rows_summary_and_counter_exclusions(self):
        params = self.seed()
        history = self.call("GET", "/reports/history", params=params)
        self.assertEqual([row["nm"] for row in history], ["QA At cutoff"])
        self.assertEqual(len(self.call("GET", "/food/orders", params=params)), 1)
        dashboard = self.call("GET", "/reports/dashboard", params=params)
        self.assertEqual(dashboard["metrics"]["total_revenue"], 140)
        self.assertEqual(dashboard["metrics"]["sessions"], 1)
        self.assertEqual(self.call("GET", "/reports/summary", params=params)["sale"], 120)

    def test_table_members_food_and_insights_keep_their_existing_math(self):
        params = self.seed()
        tables = self.call("GET", "/reports/table-utilization", params=params)
        self.assertEqual(sum(row["sessions"] for row in tables), 1)
        self.assertEqual(sum(row["revenue"] for row in tables), 120)
        customers = self.call("GET", "/reports/top-customers", params=params)["customers"]
        self.assertEqual([(row["name"],row["spent"]) for row in customers], [("QA At cutoff",120)])
        food = self.call("GET", "/food/stats", params=params)
        self.assertEqual([(row["qty"],row["revenue"]) for row in food], [(2,40)])
        self.assertEqual(self.call("GET", "/reports/advanced-analytics", params=params)["total_customers"], 1)
        insights = self.call("GET", "/reports/closing-insights", params=params)
        self.assertEqual(insights["metrics"]["revenue"], 120)
        self.assertEqual(insights["metrics"]["sessions"], 1)

    def test_csv_matches_the_same_scoped_receipts(self):
        params = self.seed()
        response = self.client.get("/reports/export", params={"period":"all", **params})
        self.assertEqual(response.status_code, 200)
        rows = list(csv.DictReader(io.StringIO(response.text)))
        self.assertEqual(len(rows), 1)
        self.assertEqual((rows[0]["Customer"], rows[0]["Total"]), ("QA At cutoff","120"))

    def test_multi_day_totals_are_not_compared_with_a_single_day_average(self):
        self.seed()
        start, _ = business_bounds()
        params = {"from_date":(start-timedelta(days=1)).strftime("%Y-%m-%d"), "to_date":start.strftime("%Y-%m-%d")}
        dashboard = self.call("GET", "/reports/dashboard", params=params)
        self.assertEqual(dashboard["metrics"]["total_revenue"], 260)
        for name in ("sessions", "revenue_vs_average"):
            self.assertEqual(dashboard["trends"][name], {"direction":"flat", "percent":0, "label":"selected period total"})

    def test_shift_snapshots_are_read_only_and_owner_only(self):
        params = self.seed()
        with SessionLocal() as db:
            before = db.query(models.DayClose).one().snapshot_json
            counts = {table.name:db.scalar(select(func.count()).select_from(table)) for table in fixture.Base.metadata.sorted_tables}
        result = self.call("GET", "/reports/shifts", params=params)
        self.assertEqual(result[0]["snapshot"], json.loads(before))
        with SessionLocal() as db:
            self.assertEqual(db.query(models.DayClose).one().snapshot_json, before)
            self.assertEqual(counts, {table.name:db.scalar(select(func.count()).select_from(table)) for table in fixture.Base.metadata.sorted_tables})
        self.client.headers["Authorization"] = f"Bearer {create_token('qa-staff','staff')}"
        self.call("GET", "/reports/shifts", expected=403)


if __name__ == "__main__":
    unittest.main()
