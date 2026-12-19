# Navigation Phase 4: Analytics consolidation

Status: Owner-approved, merged and verified live on 19 December 2026 (IST). Runtime merge: `9449c3b096b05a127913f223aea46ecca676e1eb`; see the [deployment receipt](deployment/README.md). Phase 5 has not started.

Original implementation: `6ae61616ca9558fdd9c592d44d10fee0ca8f22aa`, reviewed on `codex/navigation-phase-4-analytics` through `998a434`; base main was `55225f4f009a6bc533e058505f78736e204c9c38`. The evidence below retains the pre-release local tests and their limits. Production verification was separately read-only, with no business-record or credential mutations.

## What changed

- Analytics has Overview, Sales, Food/Cafe, Tables, Members, Shifts and Audit. The five requested report domains each have one visible home.
- One shared range: Today, Last 7 business days, This month, All time, Custom dates. Ranges use the existing 3 AM IST business-day cutoff, carry between sections, survive reload and browser history, and scope data caches, CSV exports and audit reads. Invalid/partial ranges fail closed.
- Sales keeps receipts, print, payment mix, CSV and session-edit history. The duplicate nested Bills screen redirects here.
- Food keeps item performance and counter-order history. Tables keeps performance and detailed insights. Members keeps existing name-based customer rankings, including guests; this does not silently turn them into membership-only figures.
- Shifts adds a read-only view of existing saved closing snapshots with pagination, payment breakdown, variance, notes and print. Snapshots are never recalculated or overwritten. Actual closing/reconciliation stays in Club.
- Old Reports deep links redirect to their equivalent section, including detailed insights and session edits. Contextual counter-order links still work. Command palette destinations were updated.
- Custom multi-day Overview totals no longer present a misleading comparison to a single-day average. Today and unscoped legacy API comparisons remain unchanged.

Main files: `frontend/src/features/analytics/*`, `navigation.js`, `App.jsx`, report/Sales/Food consumers, API helpers, `backend/report_scope.py`, optional scope dependencies in existing report/food/audit endpoints, and new Owner-only `GET /reports/shifts`. No database migration or new dependency.

## Operational exceptions

- Floor retains current occupancy/table counts, live timer, running bill and operational attention alerts. These describe the current floor and bill being acted on, not historical analytics. No shared report filter or report navigation appears there.
- Menu retains item prices, availability/stock and the cart total required to place an order. Existing Most ordered is an ordering shortcut, not a displayed revenue/units report. Ordering no longer fetches counter-order history merely to populate its cart screen.
- Club retains the active cash tally, reconciliation/checklist and critical closing alerts required to safely close the shift. Non-critical performance insights now live under Analytics > Shifts > Closing insights.
- Live risk alerts in historical reports are explicitly prefixed "Live risk now"; they are not represented as historical range facts.

## Same-data financial evidence

Seed: disposable SQLite QA database only; six table receipts, two valid counter orders, one cancelled counter order, one stored close, and a receipt at 02:59:59.999 IST. Baseline was captured before implementation on the same dataset. No production data was copied.

| Existing definition | Before | After |
| --- | ---: | ---: |
| All-time sales, including counter orders | 1,870 | 1,870 |
| Table receipts, including attached food | 1,770 | 1,770 |
| Table-time charges | 1,580 | 1,580 |
| Food, attached and counter | 290 | 290 |
| Counter orders, cancelled excluded | 100 | 100 |
| Completed table sessions | 6 | 6 |
| Today combined sales | 660 | 660 |
| Today table receipts | 600 | 600 |
| QA Tea units / revenue | 14 / 290 | 14 / 290 |
| Top customer visits / spend | 3 / 1,130 | 3 / 1,130 |

All 12 captured unscoped legacy responses are deeply equal, excluding only `live_floor_value` (the open-session wall-clock estimate). See [baseline](evidence/before-reports.json), [after](evidence/after-reports.json), and [machine comparison](evidence/financial-equivalence.json). The comparison script fails on any other changed field, not only these headline values.

Intentional UI correction: old Bills' local "Today" filter used calendar midnight and showed three rows totaling 700 even though its backend summary correctly showed two business-day receipts totaling 600. The unified Sales Today now uses the backend business-day scope: two table receipts totaling 600, plus 60 counter sales = 660. The 100 receipt still exists and appears on the previous business day or All time. No stored financial values were changed.

Report definitions remain distinct: Sales combines table receipts and counter sales; Tables and Closing insights retain their legacy table-receipt definition, including attached food. Saved shift figures are labeled "Recorded table revenue". These should not be summed together.

## Screenshots and browser checks

Real local browser captures, not mockups. Same disposable data, approved palette and Syne/DM Mono unchanged. The comparison sheet labels Today explicitly; the separate 30-case matrix uses All time to show all seeded domains. An operational paused-table alert appeared later in the run as the local session aged; it is not a report or palette change.

![Before and after, light and dark](evidence/comparison-desktop.jpg)

![Before and after, 375px](evidence/comparison-mobile.jpg)

![Consolidated report sections](evidence/report-sections.jpg)

- [Measurements](evidence/measurements.json): five requested sections x light/dark x 1440/375/414 = 30 cases. Zero page-width overflow; one shared date form per case; no undefined/NaN/TODO/Lorem ipsum. Mobile period control height: 44px. Wide data tables remain inside their scroll containers.
- [Browser flow results](evidence/flows.json): invalid custom range blocked; applied empty custom range; dates persist across sections and Back; Overview/Audit share scope; old table-report deep link redirects correctly; receipt drawer and session edits accessible; saved shift view retains recorded values; Staff direct Shifts URL returns to Floor; Floor/Menu have no Analytics sections or date filters.
- [Captured console errors](evidence/browser-errors.json): zero in the recorded final review window. This is not a claim about every browser/device.
- [Full Today Sales light](evidence/after-sales-today-light-full.jpg), [dark](evidence/after-sales-today-dark-full.jpg), [saved shift drawer](evidence/saved-shift-dark-1440.jpg), [custom range empty state](evidence/custom-range-empty-dark-414.jpg).

Visible navigation steps within Analytics (structural count from before/after controls, not staff-timed research): Tables 2 -> 1; customer rankings 2 -> 1; Sales 1 -> 1; Food 1 -> 1. Saved shift history is newly accessible in 1 section click. Once a range is chosen, changing report sections requires zero extra date-setting taps. No operating-flow steps were added.

## Automated verification

- 155 focused frontend tests passed, zero failures/skips: navigation/deep links, date presets and 3 AM boundary, floor, requests, financial intents, cart/photos, checkout, feedback and durable recovery.
- 91 local PostgreSQL 16 backend tests passed, zero failures: seven new Analytics scope tests plus full-stack, money integrity, floor, ordering, checkout and recovery regressions. Covers fail-closed date validation, 3 AM legacy timestamps, cancelled counter orders, same calculations, scoped CSV rows, read-only Owner-only shifts and multi-day comparison labels.
- Lint, production build, theme contrast guard and whitespace checks passed. Backend checks use a production-shaped `postgresql+psycopg` URL pointing exclusively to throwaway localhost PostgreSQL.
- [GitHub CI 50510549667](https://github.com/KingShivesh/hsr-bms/actions/runs/50510549667) passed both `financial-client` and `postgres-parity` for final candidate `2c7a99e03e0c71108365d6a41288f379e157624b`. The latter includes a fresh requirements install, exact production Python 3.11.9 app import against PostgreSQL 16, all backend regression modules, and the PostgreSQL soak. See the [per-step CI receipt](evidence/github-ci.json). The earlier implementation run also passed. Local tests used Python 3.13; exact-version parity comes from CI, not from claiming the local runtime matches production.
- Color/type token files, existing table-state palette, authentication/dependency/model code, requirements and lockfiles are unchanged from base. SSE manager and its transport behavior are unchanged.

## Limits and remaining risks

- Production is now deployed and read-only smoke-tested after approval; see the deployment receipt. No business records or live credentials were changed by this release verification.
- Browser CSV download handoff stalled the automation; download completion was not verified. The raw scoped CSV response and exact rows are verified by backend tests. Physical printing, WhatsApp sending and real staff timing were not exercised.
- Mobile checks are browser viewports, not physical iOS/Android hardware. No new full rendered contrast scan was completed; the token guard passes and both themes were inspected.
- The whole-repo source UI contract remains red on seven unchanged existing findings: three spacing literals in fast-ordering CSS and four print-only color declarations in fast-checkout CSS. Phase 4 introduces no remaining icon fallback, raw-control, type-literal or new color finding.
- Existing all-history report endpoints still aggregate in Python; this phase does not claim large-dataset query optimization or change their financial formulas. Audit retains the visible latest-200 cap (summary latest-50), now filtered by range before limiting.
- The SQLite fixture and local preview are intentionally retained for review; they are disposable, local-only QA records. The throwaway PostgreSQL container `hsr-phase4-analytics-qa` has been removed after verification. No production cleanup is needed because no production mutation occurred.

## Completed approval checkpoint

The Owner approved merging/deploying Phase 4 and stopping before Phase 5. That rollout is complete; colors, fonts and live credentials are unchanged. Account/Login controls require a separate Phase 5 instruction.
