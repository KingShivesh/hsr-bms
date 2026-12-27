# Daily Closing Performance Fix

Branch: `codex/daily-closing-performance`, based on GitHub main `132661622e204bfcd7437dcb5916a8fb8064645f`.

**Ready for review, not merged or deployed.** Production records, settings and credentials were not accessed or changed during implementation/testing. No migration or hosting change is needed. SSE behavior, branding and permissions are unchanged.

## Changes

- `backend/routers/reports.py`: load the day's transactions and counter orders once and pass them into reconciliation.
- `backend/reconciliation.py`: accept request-local loaded rows; fetch only relevant recovery-receipt metadata in one bounded query instead of two historical scans. No cross-request financial cache.
- `frontend/src/components/tabs/ClosingTab.jsx`: display the validated report without waiting for optional insights. Alerts have independent pending/error/retry states. Pending alerts never say "No critical closing alerts." Response generations and date matching reject stale results; failed or incomplete reports still block Close Day.
- `backend/test_closing_reads.py`: ten regressions for query bounds, strict metadata coverage, Cash/UPI/Credit/Split reconciliation, malformed/undated data, 3 AM boundaries, immutable snapshots, actual PostgreSQL advisory locking and concurrent sale/report/close.
- The new backend regressions are included in the existing `postgres-parity` workflow and local readiness runner. Required branch rules were not changed.
- A loopback-only browser fixture server supports repeatable delayed/failing reads without a real database or production forwarding.

## Measured Results

Identical synthetic records and a frozen clock; full JSON responses compared, not only totals:

| Fixture | Report SELECTs Before | After | Full Response |
| --- | ---: | ---: | --- |
| Empty business day | 20 | 16 | Identical |
| 26 Cash receipts | 21 | 18 | Identical |

Counts include authentication. These are SQLite query-count comparisons, not a claim of identical PostgreSQL statement counts. PostgreSQL financial and locking regressions passed separately. Insights remain six SELECTs in this fixture. All four report/insights response comparisons passed. [Raw comparison](checks/query-comparison.json)

Controlled browser case: report delayed 100 ms, insights delayed 3,000 ms:

| Content Visible | Before | After |
| --- | ---: | ---: |
| Three-sample median | 3,141 ms | 290 ms |
| Range | 3,125-3,234 ms | 285-301 ms |

These are local desktop automation upper bounds, not production latency or a mobile benchmark. The backend report was slower than insights in the earlier live profile, so this test demonstrates removal of the optional display gate, not a promised three-second live improvement. Production before/after request timing remains pending an approved deployment. [Samples](checks/delayed-insights-timings.json)

## Safety Verification

- **225 PostgreSQL tests passed**, including all ten new Closing tests, plus an 87-request soak cycle with three session closes/ledger checks and no failures. Fresh requirements installation and production-shaped app import passed. Local Python 3.13.7 and PostgreSQL 17 were used; GitHub's Python 3.11.9/PostgreSQL 16 jobs have not yet run on this unpushed branch. [Primary results](checks/postgres/results.json), [remaining CI modules](checks/postgres/additional-ci-results.json), [soak](checks/postgres/soak.log)
- SQLite Closing suite: nine passed, one PostgreSQL-only test skipped. [Output](checks/closing-sqlite.log)
- **171 frontend tests passed**, plus lint without warnings, realtime-manager regressions, theme guard and a production-shaped build. The existing >500 kB chunk-size advisory remains; no new build failure. [Frontend results](checks/frontend-results.json), [build](checks/build.log)
- PostgreSQL report still waits for the existing venue advisory lock. Concurrent sale/report/close remains serialized. `database.py`, authentication, business-day boundaries and close-day locking code were not modified.
- Venue-wide member balances, running credit balances, orphan ledgers, undated receipts, tender checks, strict receipt coverage and closed-day snapshots remain checked. The data-reuse path matches standalone reconciliation for mixed payment and cancelled-order fixtures.
- Six scoped Closing contrast checks (healthy/pending/insights-error in both themes) found **zero violations**, with minimum 4.86:1 light and 5.67:1 dark. RGB/RGBA/CSS-sRGB backgrounds were resolved with no unknown samples. This is read-only flat-surface DOM compositing with disabled controls exempt, **not** the full `npm run scan:contrast` whole-app/pixel-gradient run: that scanner's canvas helper is not available through this browser interface. [Results](checks/closing-flat-contrast.json)
- All 16 built CSS/font assets are byte-identical to baseline. No CSS, font or design-token source changed. Syne and DM Mono remain in use. [Asset comparison](checks/unchanged-style-font-assets.json)

## Browser Behavior

Verified on isolated fixtures:

| Case | Result |
| --- | --- |
| Insights held open | Candidate shows the report plus "Checking closing alerts"; baseline blocks the report |
| Insights returns 503 | Report remains usable; explicit alert error, no false healthy message |
| Retry insights | Exactly one insights read, zero report refetches and zero business writes |
| Mandatory report returns 503 | No close action on initial failure |
| Refresh fails with old data | Stale-data warning shown; Close Day disabled |
| Missing reconciliation | Close Day disabled |
| Malformed report date | Error shown; no close action |
| Old alerts after a date change | Old title ignored; newer matching alerts accepted |
| Historical report/current-day alerts | Explicit current-day-only notice; no false healthy message |

[Functional cases](checks/browser-results.json), [fixture write safety](checks/final-fixture-safety.json)

### Corrected Viewport Evidence

An initial in-app-browser viewport attempt did not reliably apply the requested width to the candidate tab. Those captures are **excluded** from responsive sign-off and removed from the screenshot set. Associated functional observations remain valid, but their requested widths are not treated as verified device sizes. This limitation was reported during testing. [Excluded attempts](checks/excluded-viewport-attempts.json)

The final desktop comparisons below use normal **1,280 x 720 px viewports** on both sides. A full-page screenshot attempt distorted the fixed sidebar in the capture; those images were replaced after normal-viewport inspection confirmed a 288 px sidebar without overlap. [Final viewport recheck](checks/desktop-viewport-recheck.json). Mobile was retested in **native Chrome responsive mode at 375 and 414 CSS px**, in both themes. The full-size captures are respectively 750 and 828 pixels wide at 2x device scale; the responsive toolbar independently confirmed the CSS widths. This is emulation, not physical-phone testing. Error/retry/race scenarios were verified on desktop; mobile evidence covers the complete loaded Closing page, scrolling content and reachable actions, not every failure scenario. [Earlier desktop measurements](checks/desktop-comparison.json), [real mobile results](checks/native-mobile-results.json)

### Before And After: Insights Pending

| Theme | Before: Entire Report Blocked | After: Report Visible, Alerts Pending |
| --- | --- | --- |
| Light | ![Before light](screenshots/desktop-before-light-pending.jpg) | ![After light](screenshots/desktop-after-light-pending.jpg) |
| Dark | ![Before dark](screenshots/desktop-before-dark-pending.jpg) | ![After dark](screenshots/desktop-after-dark-pending.jpg) |

### Verified Mobile Views

| Width | Light | Dark |
| --- | --- | --- |
| 375 CSS px | [Full screenshot](screenshots/mobile-after-light-375.png) | [Full screenshot](screenshots/mobile-after-dark-375.png) |
| 414 CSS px | [Full screenshot](screenshots/mobile-after-light-414.png) | [Full screenshot](screenshots/mobile-after-dark-414.png) |

## Reproduction And Cleanup

Backend tests use the repository's guarded disposable SQLite or loopback `hsr_*` PostgreSQL fixtures. Run `python test_closing_reads.py` from `backend`; set `HSR_TEST_DATABASE_URL` only to a new loopback test database for PostgreSQL. Never use a production URL. `verify_readiness.py` now includes these checks; the other CI modules were run and logged separately.

For browser fixtures, build the baseline and candidate with `VITE_API_URL=http://127.0.0.1:8831`; configure `CLOSING_BEFORE_DIST` to the baseline dist directory. Run `node frontend/scripts/closing-fixture-server.mjs`. Before/after are served on loopback ports 5188/5189, with the disposable control UI at `http://127.0.0.1:8831/__qa`. It cannot proxy to production; business writes are rejected. Login accepts disposable fixture-only values and does not use or verify real credentials. Use a separate browser tab/profile and verify the actual responsive width, not only a requested automation setting.

The test server is stopped, its pending responses released, local QA tabs closed, Chrome device emulation closed with the QA tab, and the disposable PostgreSQL container removed. No QA business data was created in production. Local screenshots/test output remain as evidence. The baseline worktree and disposable dependency environments remain local for reproducibility; they contain no production connection or archive.

The first test draft had a malformed-data fixture insert a null payment amount, which the schema correctly rejected; the fixture was corrected, not the schema. A fixture menu shape and browser timing/viewport assumptions were also corrected and rerun. These were test-tool issues, not hidden production or application fixes.

**Approval requested:** merge and deploy this branch, then remeasure live Closing GETs only. No approval for a production financial mutation is requested or assumed. Stage 1B genuine cold-start and successful-login duration remain unverified and are not signed off by this fix.
