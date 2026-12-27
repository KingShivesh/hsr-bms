# Closing Read Batching

Branch: `codex/closing-read-batching`, based on deployed main
`49e5eb1966090825c3bb4e0e4c97c4e841350a19`. Implementation/testing approved;
**report before merging or deploying**. Production has not been accessed by this pass.

## Bounded runtime change

Only `backend/reconciliation.py` changes runtime behavior:

1. Do not execute the selected-receipt Payment/CreditLedger lookups when their
   receipt-ID list is empty. Still validate the venue-wide credit ledger/member
   balances and all orphan references.
2. Evaluate three independent orphan EXISTS expressions in one statement. Keep
   Payment, CreditLedger and ClosedSessionFrame flags separately and report them
   in the same resource-kind order, including frames with NULL receipt references.
3. Read both kinds of undated receipt in one UNION ALL. Fetch only the resource
   discriminator, ID, timestamp, date string and total used by the existing
   validator. Do not filter out cancelled orders, zero/NULL amounts or negative
   timestamps. Keep the same Python amount truthiness and date parser, both
   accepted legacy formats and the same per-resource error labels/IDs.

There is no financial cache, new dependency, migration, auth/session change,
frontend change, SSE change or hosting change. Keep the venue lock, its lifetime
boundaries, pre-ping, timeouts, 3 AM cutoff, global validation, receipt arithmetic
and immutable saved snapshots. Report assembly and all financial validation
outside the three approved read blocks are structurally unchanged.

## Tests and comparison method

- `test_closing_reads.py` now enforces the reduced budgets and retains the
  existing tender, metadata, 3 AM, immutable-close and concurrency tests.
- `test_closing_batching.py` adds exact statement budgets; individual/simultaneous
  orphan kinds; NULL-receipt frames; a 96-row timestamp/date/amount matrix including
  cancelled orders; legacy 3 AM behavior in both receipt kinds; empty-day global
  member validation; counter-only strict metadata and saved-snapshot behavior.
- Corruption tests temporarily bypass foreign keys only inside the existing
  guarded disposable fixture. Enforcement is restored before exercising report
  reads. No production constraints or settings are changed.
- Existing diagnostic tests retain value exclusion/isolation/failure checks. The
  cursor-delay test now delays one batched orphan statement instead of three
  separate statements; it still verifies attribution rather than dropping coverage.
- The new regression suite is included in the readiness runner and existing
  PostgreSQL CI job. Required checks are not removed or weakened.
- `profile_closing_batching.py` compares full HTTP response bytes against the
  exact deployed baseline reconciliation module, pinned by SHA-256. It uses 16
  fixtures: empty/26 receipts, Cash/UPI/Credit/Split, malformed/strict receipts,
  each orphan kind/all kinds, undated matrix, valid/invalid counter-only orders,
  a running table, both sides of 3 AM and a saved snapshot. The business clock is
  frozen per fixture.
- Performance samples alternate baseline/candidate order, with two warmups per
  variant, 20 measured requests without added delay and five with a controlled
  63 ms delay per observed cursor call. The delay models round-trip cost only:
  it does not reproduce real network behavior, pre-pings, connection setup or
  production load. These are not live speed claims.

The benchmark fixture is imported before any application model/database module,
overrides inherited database settings using the existing test guard, and checks
that the engine URL matches its fixture before seeding. A subprocess regression
uses an invalid inherited DATABASE_URL to verify selection of a temporary SQLite
fixture before engine initialization. Loopback PostgreSQL still requires an
explicit `HSR_TEST_DATABASE_URL` whose database name starts with `hsr_`.

The first benchmark-helper draft imported database modules too early and used a
workspace SQLite fixture even in a PostgreSQL-labelled invocation. Those runs
are excluded, not counted as PostgreSQL evidence. The helper import order and
engine-identity guard were corrected, the generated QA file was moved out of the
checkout, and corrected runs use disposable fixtures. The independent unit suites
used their correctly initialized guarded databases throughout.

## Reproduce safely

Use a new disposable loopback database, never a production connection or backup.
Run `python verify_readiness.py --output <directory>` with DATABASE_URL and
HSR_TEST_DATABASE_URL pointing to that same test database. Run the remaining CI
API modules separately as documented in `.github/workflows/backend-parity.yml`.

For comparison, export `backend/reconciliation.py` from revision `49e5eb19` and
pass it to `python profile_closing_batching.py --baseline-file <path> --output
<json-path>`. The helper rejects any different baseline hash before seeding.
Without a test URL, its guarded fixture selects temporary SQLite; clear
production environment markers for that local mode. Do not run this helper
against a real club database.

## Stop point

No merge, push, deployment or production latency result is claimed. After Owner
review, run GitHub required checks before merging; after an approved deployment,
verify the exact served commit/static hashes and take a small read-only live
sample set. Do not assume a local delay-injection gain is the live gain.

## Verification results

- Fresh **Python 3.11.9 / PostgreSQL 16**: unchanged requirements installed and
  production-shaped application import passed. **248 tests passed**: 208 in the
  readiness runner plus 40 remaining CI API regressions. [Results](checks/postgres/results.json),
  [additional modules](checks/postgres/additional-ci-modules.log), [environment](checks/fresh-environment.json),
  [install receipt](checks/fresh-install-success.log).
- **87-request soak passed**, three session closes and ledger checks, zero active
  sessions remaining. [Output](checks/postgres/soak.log).
- Fresh Python 3.11 SQLite: **33 tests, 31 passed and two PostgreSQL-only checks
  skipped**. [Output](checks/sqlite-final.log).
- **16 full response-byte comparisons passed on each database** against the
  hash-pinned deployed baseline. Actual PostgreSQL statement counts meet both
  targets below; read counts include authentication, not timeout setup or locks.
  [PostgreSQL comparisons/raw timings](checks/postgres-comparison.json),
  [SQLite comparisons/raw timings](checks/sqlite-comparison.json).
- PostgreSQL's deliberate advisory contention still blocked report reads;
  measured lock-statement time **174.774 ms**, with two timeout-setup statements
  and zero checked-out connections afterward. [Timing output](checks/postgres/closing_timing.log).
- Outside the three approved read blocks, reconciliation's parsed syntax tree
  matches the baseline. [Structural check](checks/hsr-closing-batch-structure.json).
  Frontend, money/date helpers, report assembly, database/lock configuration,
  authentication, models, dependencies and Render configuration have no diff.

| PostgreSQL fixture | All cursor calls before -> after | Reads incl. auth before -> after |
| --- | --- | --- |
| Empty receipts | **19 -> 14** | **16 -> 11** |
| 26 receipts | **21 -> 18** | **18 -> 15** |

SQLite makes the same five/three fewer calls: 17 -> 12 and 19 -> 16 respectively,
with its existing BEGIN IMMEDIATE rather than PostgreSQL's setup/lock calls.

### Measured local timing, not production timing

Alternating warmed requests in fresh Python 3.11.9/PostgreSQL 16:

| Fixture | Added delay per observed cursor | Samples per variant | Before median | After median |
| --- | ---: | ---: | ---: | ---: |
| Empty | None | 20 | 18.471 ms | 17.595 ms |
| 26 receipts | None | 20 | 19.718 ms | 18.879 ms |
| Empty | Controlled 63 ms | 5 | **1,356.549 ms** | **991.780 ms** |
| 26 receipts | Controlled 63 ms | 5 | **1,491.526 ms** | **1,292.763 ms** |

This verifies the effect of fewer sequential calls under controlled latency. It
does not establish a live 992 ms page load: connection handling, actual network,
database execution and browser rendering differ. The first one-off request in
each response-parity record is not the warmed benchmark; all timing samples are
retained separately in the JSON. Connection/auth overhead is deliberately retained.

No production requests or mutations were performed during this implementation
pass. Browser/theme/mobile/contrast tests were not rerun for this backend-only
change; full response-byte parity and an unchanged frontend are the compatibility
evidence, not a claim of fresh visual sign-off. GitHub-hosted required checks and
live before/after timings remain pending publication/approved deployment.

The initial benchmark import-order error is documented above and excluded from
these results. Slow package downloads and a local Docker shutdown delayed the
fresh run; the normal requirements installation completed, the isolated database
was recreated, and final fresh checks were run successfully. No dependency or
production configuration was changed to work around those local test issues.
