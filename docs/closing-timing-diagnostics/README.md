# Closing Timing Diagnostics

Approval scope: timing-only diagnostics on a branch. Report before merging;
deployment and new live measurements require separate approval. Base revision:
`1e5bed51da78c03cf4f7ebac832cefee7dc1cc16`.

## Runtime boundary

Only GET `/reports/closing-report` and GET `/reports/closing-insights` emit a
`closing_timing` JSON log record, once the ASGI request finishes (including
dependency cleanup). Other routes and mutations emit no new timing records.
Default is enabled; `HSR_CLOSING_TIMING=0` disables collection/logging. This is
an environment switch, not a database setting. No environment change has been
made on production. Existing request logging remains unchanged.

The module uses SQLAlchemy observation hooks and timers around existing code.
It issues no queries, opens no extra connections, fetches no additional rows,
changes no SQL, and does not change commit/rollback, lock acquisition/lifetime,
timeouts, pre-ping or authentication policy. The existing auth Session context
manager's close is expressed in an equivalent try/finally solely to time it.
No dependency, migration, frontend, theme/font or credential change is included.
SSE remains paused.

## Logged fields and interpretation

- Server-generated `trace_id`; `request_id` matches the existing response ID
  only when it is a valid UUID. Untrusted non-UUID IDs are not copied.
- Fixed route label (`report`/`insights`), HTTP status, version, durations and
  call/error counts. No query string, SQL/parameters, row values/counts,
  usernames, IP addresses, authorization header, settings, DSN or exception text.
- `response_ready_ms`: request entry to response headers being handed to ASGI.
  Not browser paint or network delivery time.
- `total_ms`: request entry to ASGI completion; can include body-send time and
  dependency cleanup. It is not identical to the existing middleware duration.
- `after_handler_to_response_ms`: handler return to response-header emission,
  including FastAPI encoding/validation, framework scheduling and any cleanup
  before headers. Do not call it pure JSON serialization time.
- `connection_acquire_upper_ms`: root Session transaction creation to
  SQLAlchemy `engine_connect`, or transaction end if acquisition failed. Includes
  acquisition/checkout, pre-ping and new-connection work plus intervening Python
  overhead. It is an upper bound, not an isolated pool-queue measurement.
  Failed attempts are included and separately counted.
- `cursors`: client-observed cursor execution durations/counts/errors by fixed
  phase. Includes the database round trip and server execution, but not full
  result fetching/ORM materialization. Driver-internal pre-pings and protocol
  commit/rollback are not necessarily cursor events. Counts are all cursor
  calls, not SELECT-only counts. No statement classification or text is stored.
- `phases.*.ms`: inclusive wall time. `self_ms` excludes nested timed phases;
  `self_non_cursor_ms` also subtracts directly attributed cursor time. The latter
  still includes ORM fetching, Python work and, where applicable, connection
  setup; it is not a Python CPU profiler.
- `authentication`, `auth_cleanup`, `venue_lock`, `transaction_setup`, handler,
  reconciliation/query groups and report-session cleanup are labelled separately.
  `venue_lock` phase can include initial connection/setup; its cursor subgroup
  measures the lock statement round trip without those preceding steps. It is
  still not pure server-only lock-wait time.

**Do not add inclusive phase times, connection time and cursor time together.**
These intentionally overlap. Use exclusive fields and group boundaries when
comparing. An immutable saved snapshot legitimately bypasses most query groups;
401/422/500 requests can have partial profiles. Diagnostic logging/hook failures
are isolated from the original request outcome; original errors are not swallowed.

The hook APIs are documented in SQLAlchemy's [Core events](https://docs.sqlalchemy.org/en/20/core/events.html)
and [ORM events](https://docs.sqlalchemy.org/en/20/orm/events.html).

## Verification

`backend/test_closing_timing.py` uses disposable fixtures only. It checks:
identical SQL/results with timing off/on, no added writes on representative
report/insights fixtures, fixed log schema/value exclusion, non-UUID ID
exclusion, exact route/method scope, partial error profiles, fail-open logging,
12-request concurrency isolation, nested accounting, injected checkout/cursor
delays, database-error accounting and real PostgreSQL advisory-lock blocking.
The PostgreSQL suite now includes this test in the existing required CI job.

The standard fixture explicitly seeds the existing optional security-controls
row. Without it, the unchanged insights `get_controls` helper already performs
an uncommitted default-row flush and rolls it back at session cleanup. This pass
does not alter that pre-existing behavior or claim all legacy GET paths are
universally write-free. No live report or production data is used in these tests.

`backend/profile_closing_timing.py --output <path>` measures alternating on/off
requests on disposable empty and 26-receipt fixtures, with three warmups per
mode then 20 measurements per mode. INFO JSON formatting and an in-memory log
stream are included; external Render log-shipping cost is not. It inherits the
test harness's loopback `hsr_*` database guard, or creates temporary SQLite data.
Both modes use this branch, including its inactive observer callbacks: this
comparison isolates collection/log-formatting cost, not the total branch delta
versus deployed code. Local timing is not a claim about production latency.

## Next decision

After review/approval, merge and deploy this diagnostic-only release, verify the
served backend revision, and separately measure a small number of read-only
Closing visits. Compare connection, lock-cursor, query-group and non-cursor
durations correlated by UUID request ID. Only then choose a performance change.
No query batching, financial caching, global-check removal or lock relaxation is
part of this branch.

## Completed local verification

- Fresh, unchanged `requirements.txt` installed in isolated Python **3.11.9**;
  production-shaped PostgreSQL application import passed. The first package
  download timed out; a longer-timeout retry succeeded without dependency edits.
  [Install receipt](checks/fresh-install-success.log), [versions](checks/fresh-environment.json).
- **237 PostgreSQL tests passed**: 197 in the readiness runner, including 12
  timing tests, plus 40 remaining CI API tests. PostgreSQL 16 was a disposable
  local Docker service, never a production connection.
  [Readiness results](checks/postgres/results.json), [additional tests](checks/postgres/additional-ci-modules.log).
- **87-request soak passed**, three session closes/ledger checks, zero failures
  and zero open sessions afterward. [Soak output](checks/postgres/soak.log).
- SQLite: **22 tests, 20 passed and two PostgreSQL-only tests skipped**.
  [Output](checks/hsr-closing-timing-sqlite-final.log).
- Actual deliberate advisory contention: **181.001 ms** in the lock cursor group,
  timeout setup recorded separately as two calls; checked-out connections returned
  to zero. Checkout-delay injection measured **60.660 ms** across two acquisitions;
  three cursor-delay injections measured **53.918 ms** in the intended query group.
  [Timing test output](checks/postgres/closing_timing.log).
- SQL sequences and response bytes match exactly with timing disabled/enabled on
  empty and populated report/insights fixtures. No added writes. After stripping
  only timing imports/decorators/context managers, the report and reconciliation
  modules' parsed syntax trees match the deployed source exactly.
  [Structural comparison](checks/hsr-closing-timing-ast-parity.json).
- The branch changes no frontend file, requirement or Render configuration. No
  browser/theme/mobile visual rerun was performed for this backend-only change.
  No production request, business record, credential or setting was touched.

### Local collection overhead, not production performance

Fresh Python 3.11.9/PostgreSQL 16, alternating modes, 20 measured requests per
mode/case after warmups; INFO formatting into an in-memory stream included:

| Fixture / request | Collection off median | Collection on median | Difference |
| --- | ---: | ---: | ---: |
| Empty / report | 15.507 ms | 15.045 ms | -0.462 ms |
| Empty / insights | 10.818 ms | 10.995 ms | +0.177 ms |
| 26 receipts / report | 20.332 ms | 20.769 ms | +0.437 ms |
| 26 receipts / insights | 10.015 ms | 10.324 ms | +0.309 ms |

The negative sample difference is run-to-run noise, not an optimization. These
are sample medians, not a guaranteed overhead bound. They do not include external
log transport, and both modes retain installed inactive callbacks.
[All raw samples and example JSON records](checks/profile-python311.json).
[Earlier Python 3.13 samples](checks/hsr-closing-timing-profile.json) are retained
separately and are not mixed into this table.

Expected injected-failure stack traces remain in test logs; the test summaries
and exit codes are passing. The initial insights fixture lacked the optional
controls row and correctly revealed the existing helper's uncommitted INSERT;
the fixture was corrected, not runtime behavior. Actual live timing attribution
and GitHub-hosted checks remain pending: this branch has not been merged,
published or deployed. Preserve that stop point until Owner approval.
