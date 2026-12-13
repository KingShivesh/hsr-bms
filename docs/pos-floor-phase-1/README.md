# POS Phase 1: Table-Centric Floor

Date: 13 December 2026. Branch: `codex/pos-floor-phase-1`.
Status: **owner-approved, merged and verified live on 13 December 2026**.
Application merge: `5ba4334`; backend-first stage: `2709951`.
See [deployment evidence](deployment/README.md). POS Phase 2 was subsequently
approved and deployed; see [its report](../pos-fast-ordering-phase-2/README.md).
Based on audit `8f0a1ca`, whose application baseline is main `efd98b3`.
No production account, record, credential or infrastructure was changed.
The separate security branch and dirty desktop checkout are not included.

## What Changed

| Surface | Change | Main Files |
| --- | --- | --- |
| Floor | Replace the greeting, four metrics and repeated section title with one compact summary; three desktop columns, one mobile column; retain table states, timer, total, identity and card shortcuts. | `LiveFloor.jsx`, `TableCard.jsx`, `pos-floor.css`, `SessionIdentity.jsx` |
| Details drawer | Start on available tables; Pause/Resume, Add items and Checkout immediately visible on active tables. Close details before food/checkout rather than stacking dialogs. Reserved tables open the existing booking desk. | `SessionWorkspace.jsx`, `LiveFloor.jsx` |
| Move | Destination buttons replace a native select. Show the existing source-to-destination hourly-rate change before confirmation; close the old source drawer after success. Reject a stale source session key. | `SessionWorkspace.jsx`, `api/index.js`, `routers/sessions.py` |
| Live estimate | Use server-calculated minute-boundary amounts, not a new browser billing formula. Reuse the existing calculator and settings snapshot. Client timers use monotonic time since the accepted snapshot. | `live_state.py`, `pricing.py`, `displayEstimate.js`, `optimistic.js` |
| Keyboard | Ignore an exiting inert drawer when opening the command palette immediately after Esc; reuse the existing active-dialog helper. | `CommandBar.jsx` |
| Regression tools | Add six backend and six display unit tests, local-only browser fixtures, full flow verification and matched screenshot capture; include unit tests in the existing parity workflow. | `test_floor_display.py`, `scripts/*pos-floor*`, `test-floor-display.mjs`, `backend-parity.yml`, `verify_readiness.py` |

No shared colors, fonts, canonical status resolver, permissions or rate rules were
changed. In particular, transfer still adopts the destination table's rate: this
pass makes that existing behavior explicit, it does not silently change billing.
Trusted Staff time-edit access is untouched. SSE expansion remains paused; no
stream, manager, topic or subscription implementation is changed. Existing polling
and reconnect behavior remain, and the new total tick needs no stream event.

## Measured Before and After

Matched Owner captures use the archived main frontend and the Phase 1 production
build against the same disposable local database. Values are identical in both
themes. Widths/heights are CSS pixels. See
[comparison/measurements.json](comparison/measurements.json).

| Measurement | Before | After |
| --- | ---: | ---: |
| 375x812 first card top | 939 | 229 |
| 375x812 first card action top | 1374 | 450 |
| 414x896 first card top | 923 | 229 |
| 414x896 first card action top | 1358 | 450 |
| 1440x1000 first card top | 501 | 173 |
| 1440x1000 lowest action bottom across all five tables | 1496 | 728 |
| Normal card height | 500 | 278 |
| Move session | 5 taps | 3 taps |
| Direct start / Pause / Resume | 1 / 1 / 1 tap | 1 / 1 / 1 tap |
| Single food item / Cash checkout including receipt dismissal | 3 / 3 taps | 3 / 3 taps |

The matched desktop Owner baseline is y=501; Phase 0 also recorded a different
normal desktop capture at y=446. The table above uses the newly matched capture,
not a mixture of those conditions. Scroll and typing are not counted as taps.
Moving is now: open table, choose destination, Move Session; two views, with an
automatic return to the floor. Start remains one view; food uses one picker;
checkout still has bill and receipt stages. Ordering/checkout redesign is deferred.

### Actual Pixels

Before left, after right. Light above, dark below. Original screenshots were
combined without retouching. Timers naturally advanced between captures.

![375px before and after, both themes](comparison/before-after-375.png)
![Desktop before and after, both themes](comparison/before-after-1440.png)

[414px comparison](comparison/before-after-414.png).
[Mobile active-table drawer](browser/running-drawer-dark-375.png).
[All five states, dark desktop](browser/states-dark-1440.png).
[All five states, light desktop](browser/states-light-1440.png).

All card background/text/border computed colors and font families match the
baseline in the six paired views. All 11 font assets match the previously verified
release by SHA-256. Five shared theme/bootstrap source files are byte-identical to
main. This is a scoped geometry change, not a claim that every CSS bundle is
unchanged: the new floor-only stylesheet is intentionally different.

## Billing and Failure Boundaries

- Hourly REST snapshots include three server-calculated upcoming minute points,
  bounded to two minutes of display advance. Tax, minimum duration, peak rates,
  rounding and the 12-hour cap use the existing checkout calculator. Final checkout
  remains backend-authoritative. No financial schema or receipt format changes.
- Paused, frame, package and pending sessions do not extrapolate charges. After
  the two-minute window, show the bounded last-synced amount rather than inventing
  additional money. An older backend without projections remains readable, but
  amounts then stay at the REST snapshot until refreshed.
- Optimistic Pause freezes the current displayed estimate, not an older amount;
  rejected mutations roll back. A drawer Start failure keeps the drawer retryable.
- A real local boundary advanced from Rs 5 to Rs 11 with exactly one floor read:
  zero additional REST requests were needed for the tick.
- A rapid double start produced exactly one POST. A stale source transfer is 409
  without moving either table. No automatic bank receipt/UPI assertion is added.

## Verification Evidence

- [Browser results](browser/results.json): 24 captures; light/dark at 1440/375/414;
  five table states; no document overflow; card/drawer targets at least 44px;
  strict 4.5:1 contrast in the captured floor/drawer viewports; no page errors.
  Available/paused/reserved paths, arrows/Enter/Esc/Command-K, guarded move,
  forced-503 retry/rollback with REST up, one-POST double start, food and real local
  Cash checkout passed. This is not a new SSE rollout or cross-device claim.
- [Frontend unit output](frontend-tests.log): 30 tests, zero failures: financial
  intents 8, request recovery 16, display estimates 6.
- [Postgres results](postgres-final/results.json): 147 test executions passed,
  plus production-shaped app import and one short soak cycle. The soak made 87
  requests, closed three sessions, left zero active sessions and passed ledger
  checks. It is not a 30-minute load test.
- Fresh Python 3.11.9 container, disposable Postgres 16 and the exact declared
  requirements. Two online installer attempts hit package-index availability
  failures, not application exceptions; `postgres/` retains one failed attempt.
  The successful fresh container installed an official predownloaded Linux CP311
  wheelhouse with no package-index access. No requirement was changed to make it
  pass. GitHub CI independently passed the normal fresh online install, app import,
  all regression steps and the soak cycle for application commit `bda5f05`.
  Both frontend and Postgres jobs passed. See [ci.json](ci.json) and
  [the exact workflow run](https://github.com/KingShivesh/hsr-bms/actions/runs/49123955009).
  The follow-up evidence commit changes only this report and the CI receipt.
- Five generated local checkout tokens were redacted from the saved test log;
  HTTP outcomes and test counts are retained.
- Lint, build, theme guard and Python syntax checks passed locally. Full-route
  strict contrast passed: **21 routes, both themes, zero violations, zero errors**,
  including sampled login/error, popover, palette and safe-action states. See
  [contrast.json](contrast.json) and [console output](contrast.log). This is sampled
  rendered coverage, not a claim to have exercised every possible modal/data value.
- [Final cleanup](cleanup.json): zero rows across all 28 local QA tables. The
  browser runner also independently cleaned its fixtures in its finally block.

### Honest Performance Limit

Same-method production-build probe, Staff, with mutation responses deliberately
delayed 300ms. Pointerdown to first frame with card busy state:

| Action | Phase 0 | Phase 1 |
| --- | ---: | ---: |
| First start | 402.3ms | 355.4ms |
| Second start | 12.2ms | 14.0ms |
| Pause | 13.5ms | 14.4ms |
| Resume | 14.0ms | 12.0ms |

These are small local samples, not a statistical speedup or production API timings.
The first-use frame still fails the later under-100ms target. A separate
[profile](first-click-profile.json) reproduced 379.9ms and a 346ms main-thread
task; layout accounted for only 4.5ms in that probe. Minified sample attribution
did not retain enough location information to establish the exact cause. This is
explicit remaining Phase 4/5 work, not a solved item or a reason to relax the gate.

## Limits and Approval

No physical phone, café WiFi, bank app, printer, human timed trial or authenticated
production mutation was tested. Mobile evidence is Chrome viewport/touch emulation.
The next ordering, checkout, feedback, offline/draft-safety and staff-testing phases
are not implemented here. Merge/split session accounting and split tender are not
implied by the new Move buttons. Existing draft-loss findings remain deferred.

Local review: http://127.0.0.1:5193/live-floor, with the loopback-only API on 8013.
The preview uses the cleaned disposable database, not production. Local-only
default login is `admin` / `admin123`; logging in initializes the local account.
The screenshots retain the disposable running-state fixtures, while the interactive
preview starts empty of business records. Test containers and baseline servers
were removed/stopped; only the local review servers remain available.

The approved rollout deployed the additive backend first and then the frontend.
Old clients ignore display metadata; a frontend rollback needs no schema rollback.
On an older backend the new frontend remains readable but cannot tick monetary
estimates.

The owner approved merging/deploying Phase 1 and explicitly required stopping
before Phase 2. That was this phase's checkpoint; Phase 2 was later separately
approved and deployed. See its report for the current stop-before-Phase-3 boundary.
The Phase 1 deployment added no new production test/business records.
