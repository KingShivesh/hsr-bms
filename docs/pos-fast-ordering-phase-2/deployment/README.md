# POS Phase 2 Deployment

Date: 14 December 2026, IST. Owner approved merge/deployment and explicitly
required stopping before POS Phase 3. Before the push, the owner confirmed the
club was idle and a current database backup was ready. That backup is owner
confirmation, not an independently downloaded/inspected backup.

| Stage | Evidence |
| --- | --- |
| Approved implementation | `2f7820f`; runtime feature source from `abcef98`, contrast repair `a18fdd8` |
| Backend first | `1361cfd67d08a098107ceccecf4eed2efa69709f`; backend files exactly matched the reviewed branch before push |
| Backend deployment | `backend-stage.json`: 21 interval observations, all health/readiness 200; two consecutive new-revision samples, DB ok, financial protocol 2 |
| Test-clock repair | `9f74775`; report/reset wall-clock follows the simulated session clock; new explicit cutoff regression |
| Application merge | `0280e811ba67dbf4fe765741a5115b4f91357435`; conflict-free, entire merge tree identical to tested `9f74775` |
| Served application | `production-app-release.json`: `/assets/index-Cmyy2Uk8.js`, all **37** JS/CSS/font files matched by SHA-256; backend revision `0280e81`, DB ok, protocol 2 |
| Future-safe regression | `67623fc`; fixed 2:30 AM time on the current calendar date, avoiding an eventual test JWT expiry; changes ONLY the test file |
| Final promotion | `67623fc` passed branch CI, then fast-forwarded into main; no application-code difference from `0280e81` |
| Final live/main checks | `production.json`: verified at **02:52:08 IST on 14 December 2026**, backend `67623fc`, all 37 assets matched, DB ok/protocol 2. `ci-final-main.json`: both jobs successful for the same commit |

The additive schema change is `order_tickets` plus
`menu_items.low_stock BOOLEAN NOT NULL DEFAULT FALSE`. No ledger rewrite,
credential change, production QA account, session, food order or payment was
created by deployment verification. All production probes were public read-only
health/readiness or static-asset requests. The schema deployment itself was
explicitly approved; "zero business mutations" does not mean zero DDL.

## Checks

- Merged files passed lint, production build, theme guard, Python syntax, and
  **36 frontend unit tests**. See `merged-*.log`.
- Fresh-requirements/Postgres CI passed for corrected reviewed commit `9f74775`,
  application merge `0280e81`, and final test-only commit `67623fc` before promotion.
  `ci-main-tests.json`/`ci-main-postgres.log` retain **163 test executions** plus
  the successful full Postgres soak. The original Phase 2 local report had 162;
  the additional cutoff regression accounts for the increase.
- [Application merge CI](https://github.com/KingShivesh/hsr-bms/actions/runs/49164334538)
  and [final main CI](https://github.com/KingShivesh/hsr-bms/actions/runs/49165010504).
- All **11 font assets** match the approved Phase 1/Phase 2 font receipts.
  `fonts.json` contains hashes. Palette/font source declarations remain unchanged.
- The original both-theme 1440/375/414 browser evidence and zero-violation strict
  21-route contrast scan still cover the unchanged frontend source. There was no
  UI change after those checks, only the test-clock repair. No physical phone,
  production ordering/payment, bank confirmation or printer test is claimed.
- The separate production-configured build used `/private/tmp/hsr-pos2-production-dist`;
  neither local review preview was redirected to production.

## Initial CI Failure and Correction

The backend-stage workflow failed one existing credit-report assertion at about
2:34 AM IST. Reproduced on a fresh disposable local database (`cutoff-before.log`):
the test advanced only the simulated session clock by 60 minutes across 3 AM,
but reporting/reset still used the actual pre-3-AM wall clock. The saved credit
belonged to the next business date, so the real current-day report correctly
returned zero. The original assertion incorrectly expected that future receipt.
Its reset-day guard had the same date mismatch after the report assertion.

The test now advances `hsr_config.get_ist_now` together with its session clock.
No assertion threshold or reporting/billing logic was relaxed. A separate
regression fixes wall time at 2:30 AM, advances the simulated session to 3:30,
and checks both results: previous date credit zero, explicitly selected receipt
date credit 240. The calendar date stays current so the test-generated JWT does
not expire on future test runs. The full local credit/control file now reports
**29 passed** (`cutoff-after.log`). Full fresh-Postgres CI is green afterward.

`ci-backend-stage.json` and sanitized `ci-backend-stage-failure.log` deliberately
retain the failed first run. Runtime code was already healthy; the frontend
merge was held until the corrected branch passed all checks. Generated QA JWTs
are redacted from saved CI logs; test outcomes are retained.

One initial public preflight request timed out at 30 seconds; the retry with a
longer timeout returned health/readiness 200 before any deployment push. This
alone cannot distinguish network delay from a cold start and is not attributed
to the new release. Deployment observations are interval samples, not continuous
uptime monitoring or proof that no request anywhere failed.

## Stop / Rollback

POS Phase 2 is shipped; **STOP before Phase 3**. SSE expansion is also still
paused. Next checkout/feedback/offline/staff-testing work requires its own approval.

Rollback frontend first; retain the additive ticket table/stock column and all
saved holds. Never drop tickets or rewrite financial receipts during rollback.
Resolve/reconcile saved holds before removing their supporting workflow.
