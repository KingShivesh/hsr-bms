"""Generated timing evidence on disposable test fixtures, never production."""
import argparse
import io
import json
import logging
import os
from pathlib import Path
from statistics import median
import sys
from time import perf_counter
from unittest.mock import patch

os.environ.setdefault("LOG_LEVEL", "WARNING")

import closing_timing
from test_closing_timing import ClosingTimingTests
from database import engine


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    fixture = ClosingTimingTests("test_response_sql_and_read_only_behavior_are_identical")
    sink = io.StringIO()
    handler = logging.StreamHandler(sink)
    logger = closing_timing.logger
    old_handlers, old_level, old_propagate = logger.handlers[:], logger.level, logger.propagate
    logger.handlers, logger.propagate = [handler], False
    logger.setLevel(logging.INFO)
    results = []
    try:
        for populated in (False, True):
            fixture.setUp()
            try:
                if populated:
                    for number in range(26):
                        fixture.metadata(fixture.receipt(), key=f"qa-timing-{number}")
                for path in ("/reports/closing-report", "/reports/closing-insights"):
                    samples = {False: [], True: []}
                    example = None
                    for iteration in range(46):
                        enabled = bool(iteration % 2)
                        sink.seek(0)
                        sink.truncate(0)
                        with patch.dict(os.environ, {"HSR_CLOSING_TIMING": str(int(enabled))}):
                            began = perf_counter()
                            response = fixture.client.get(path)
                            elapsed = (perf_counter() - began) * 1000
                        if response.status_code != 200:
                            raise RuntimeError("Disposable profile request failed")
                        if iteration >= 6:
                            samples[enabled].append(elapsed)
                        if enabled:
                            example = json.loads(sink.getvalue().strip().removeprefix("closing_timing "))
                    results.append({
                        "fixture": "26_receipts" if populated else "empty", "route": example["route"],
                        "samples_per_mode": len(samples[True]),
                        "disabled_median_ms": round(median(samples[False]), 3),
                        "enabled_median_ms": round(median(samples[True]), 3),
                        "raw_disabled_ms": samples[False], "raw_enabled_ms": samples[True],
                        "example": example,
                    })
            finally:
                fixture.tearDown()
    finally:
        logger.handlers, logger.propagate = old_handlers, old_propagate
        logger.setLevel(old_level)
    output = {"python": sys.version.split()[0], "database": engine.dialect.name, "production_access": False,
        "method": "alternating enabled/disabled; 3 warmups each; INFO formatted into an in-memory stream; no external log-shipping cost",
        "results": results}
    Path(args.output).write_text(json.dumps(output, indent=2) + "\n")
    print(json.dumps([{key: row[key] for key in ("fixture", "route", "samples_per_mode", "disabled_median_ms", "enabled_median_ms")} for row in results], indent=2))


if __name__ == "__main__":
    main()
