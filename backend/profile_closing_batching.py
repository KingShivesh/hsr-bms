"""Compare the approved baseline on disposable fixtures; never use production."""
import argparse
from datetime import datetime
import hashlib
import importlib.util
import json
import os
from pathlib import Path
from statistics import median
import sys
from time import perf_counter, sleep
from unittest.mock import patch

os.environ.setdefault("LOG_LEVEL", "WARNING")

# The guarded fixture must choose its disposable database before models/database import.
from test_closing_batching import ClosingBatchingTests
from test_closing_reads import statements
import test_session_engine as fixtures
import closing_timing
import models
from database import SessionLocal, engine
from database_config import database_config
from hsr_config import IST_TZ
from sqlalchemy import event
import reconciliation

BASELINE_REVISION = "49e5eb1966090825c3bb4e0e4c97c4e841350a19"
BASELINE_SHA256 = "8fa159bf78a035e2b98f47b632cc38162a31394d7d5cf914737d1e10027e681a"


def populate(fixture, case):
    if case == "populated_26":
        for number in range(26):
            fixture.metadata(fixture.receipt(), key=f"qa-batching-{number}")
    elif case == "mixed_tenders":
        fixture.metadata(fixture.receipt())
        fixture.receipt("UPI", 200)
        fixture.receipt("Split", payment_split_json=json.dumps([
            {"method": "Cash", "amount": 40}, {"method": "UPI", "amount": 60}]))
        credit = fixture.receipt("Credit", member_id="QACREDIT")
        fixture.metadata(credit, key="qa-batch-credit")
        with SessionLocal() as db:
            db.add(models.Member(customer_id="QACREDIT", name="QA", current_balance=100))
            db.flush()
            db.add(models.CreditLedger(transaction_id=credit, member_id="QACREDIT", entry_type="debit",
                amount=100, balance_after=100, actor="qa", created_at=fixture.now))
            db.commit()
        fixture.counter()
        fixture.counter(total=999, cancelled_at=fixture.now)
    elif case == "strict_missing_payment":
        fixture.metadata(fixture.receipt())
        with SessionLocal() as db:
            db.query(models.Payment).delete()
            db.commit()
    elif case == "malformed_and_global_balance":
        fixture.receipt(total=None)
        fixture.receipt(date="unverifiable", ts=0)
        with SessionLocal() as db:
            db.add(models.Member(customer_id="QABALANCE", name="QA", current_balance=17))
            db.commit()
    elif case.startswith("orphan_"):
        kinds = {"payment": ("payments",), "credit": ("credit_ledger",),
            "frame": ("closed_session_frames",), "all": ("payments", "credit_ledger", "closed_session_frames")}
        fixture.seed_orphans(kinds[case.removeprefix("orphan_")])
    elif case == "undated_matrix":
        fixture.seed_undated_matrix()
    elif case == "strict_counter_only":
        fixture.metadata(fixture.counter(items="[]"), kind="food_order", scope="admin:qa:/food/send", key="qa-strict-counter")
    elif case == "valid_counter_only":
        fixture.counter()
    elif case == "open_table":
        fixture.call("POST", "/sessions/start", json={"table_id": "t1"})
    elif case in {"legacy_before_cutoff", "legacy_after_cutoff"}:
        fixture.receipt(date="01/01/2027, 02:59", ts=None)
        fixture.receipt(date="01/01/2027, 03:00:00", ts=0, total=200)
        fixture.counter(date="01/01/2027, 02:59", ts=0)
        fixture.counter(date="01/01/2027, 03:00:00", ts=None, total=30,
            items='[{"item":"QA Tea","qty":1,"price":30}]')
        return {"day": "31/12/2026" if case == "legacy_before_cutoff" else "01/01/2027"}
    elif case == "immutable_snapshot":
        fixture.receipt()
        fixture.call("POST", "/reports/day-close", json={})
        fixture.counter(date="unverifiable", ts=0)
    return {}


def request(fixture, function, params, delay):
    def delayed_cursor(*_):
        if delay and closing_timing._current.get() is not None:
            sleep(delay)

    event.listen(engine, "before_cursor_execute", delayed_cursor)
    try:
        with patch("routers.reports.reconcile_day", function), statements() as queries:
            began = perf_counter()
            response = fixture.client.get("/reports/closing-report", params=params)
            elapsed = (perf_counter() - began) * 1000
    finally:
        event.remove(engine, "before_cursor_execute", delayed_cursor)
    if response.status_code != 200:
        raise AssertionError("Disposable comparison request failed")
    if any(query.lstrip().upper().startswith(("INSERT", "UPDATE", "DELETE")) for query in queries):
        raise AssertionError("Report comparison unexpectedly wrote data")
    selects = sum(query.lstrip().upper().startswith("SELECT") for query in queries)
    return response, {"cursor_calls": len(queries), "read_selects_including_auth": selects - (3 if engine.dialect.name == "postgresql" else 0),
        "response_sha256": hashlib.sha256(response.content).hexdigest(), "elapsed_ms": round(elapsed, 3)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline-file", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    expected_url, _, _ = database_config({"DATABASE_URL": fixtures.test_url})
    if engine.url != expected_url:
        raise SystemExit("Benchmark engine must match the guarded disposable fixture")
    baseline_path = Path(args.baseline_file)
    if hashlib.sha256(baseline_path.read_bytes()).hexdigest() != BASELINE_SHA256:
        raise SystemExit("Baseline must be the unchanged reconciliation.py from the approved revision")
    spec = importlib.util.spec_from_file_location("closing_batching_baseline", baseline_path)
    baseline = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(baseline)
    output = {"baseline_revision": BASELINE_REVISION,
        "baseline_file_sha256": BASELINE_SHA256,
        "python": sys.version.split()[0], "database": engine.dialect.name, "production_access": False,
        "comparisons": [], "benchmarks": []}
    cases = ["empty", "populated_26", "mixed_tenders", "strict_missing_payment",
        "malformed_and_global_balance", "orphan_payment", "orphan_credit", "orphan_frame",
        "orphan_all", "undated_matrix", "strict_counter_only", "valid_counter_only", "open_table", "legacy_before_cutoff",
        "legacy_after_cutoff", "immutable_snapshot"]
    for case in cases:
        fixture = ClosingBatchingTests("test_empty_and_populated_statement_budgets")
        fixture.setUp()
        clock = patch("hsr_config.get_ist_now", return_value=datetime.fromtimestamp(fixture.now / 1000, IST_TZ))
        clock.start()
        try:
            params = populate(fixture, case)
            before, old = request(fixture, baseline.reconcile_day, params, 0)
            after, new = request(fixture, reconciliation.reconcile_day, params, 0)
            assert before.content == after.content, f"Response changed for {case}"
            result = after.json()
            reduction = 0 if result["day_close"]["closed"] else 3 if result["reconciliation"]["transactions_checked"] else 5
            assert old["cursor_calls"] - new["cursor_calls"] == reduction, case
            output["comparisons"].append({"case": case, "byte_identical": True,
                "before": old, "after": new, "cursor_reduction": reduction})
            if case in {"empty", "populated_26"}:
                for delay, iterations in ((0, 20), (0.063, 5)):
                    samples = {"before": [], "after": []}
                    for iteration in range(iterations + 2):
                        variants = [("before", baseline.reconcile_day), ("after", reconciliation.reconcile_day)]
                        for name, function in variants if iteration % 2 == 0 else reversed(variants):
                            response, metrics = request(fixture, function, params, delay)
                            assert response.content == before.content
                            if iteration >= 2:
                                samples[name].append(metrics["elapsed_ms"])
                    output["benchmarks"].append({"case": case, "injected_delay_per_cursor_ms": delay * 1000,
                        "samples_per_variant": iterations, "before_median_ms": median(samples["before"]),
                        "after_median_ms": median(samples["after"]), "samples": samples})
        finally:
            clock.stop()
            fixture.tearDown()
    Path(args.output).write_text(json.dumps(output, indent=2) + "\n")
    print(json.dumps({"parity_cases": len(output["comparisons"]), "all_byte_identical": True,
        "benchmarks": [{key: value for key, value in row.items() if key != "samples"} for row in output["benchmarks"]]}, indent=2))


if __name__ == "__main__":
    main()
