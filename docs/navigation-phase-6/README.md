# Navigation Phase 6 verification

Status: verification complete; review required before merge. No application fixes,
production mutations, deployment, credential changes, palette changes or font changes.
Branch: `codex/navigation-phase-6-verification`.
Tested runtime base: `df8531f63fa3642242c0ff676b16bee6a3a8495c`.

## Results

| Check | Actual result | Evidence |
| --- | --- | --- |
| Page matrix | 27 workspaces × light/dark × 1440/375/414px = 162 captures; zero horizontal overflow or undefined/NaN/TODO text matches | [Measurements](evidence/page-matrix.json) |
| Computed contrast | 10,784 solid-background text samples; minimum 4.83:1; zero sampled violations | [Measurements](evidence/page-matrix.json) |
| Mobile controls | Zero enabled measured controls below 44px (43.9px rounding tolerance) in the captured mobile viewports | [Measurements](evidence/page-matrix.json) |
| Old links | 28/28, including legacy analytics sections, query/hash preservation and T3 checkout deep link | [Links](evidence/legacy-links.json) |
| History | Back to Overview, Forward to Sales, reload preserves Sales | [History](evidence/history-navigation.json) |
| Command palette | ArrowDown selects Menu; Enter opens Menu; Meta+K opens; Escape closes | [Keyboard](evidence/keyboard-navigation.json) |
| Staff permissions | Five Owner-only destinations redirect to Floor | [Guards](evidence/staff-route-guards.json) |
| Payment UI cycles | 21 completed local browser cycles: three Owner pilots plus 18 Staff combinations across both themes and all three sizes | [Cycles](evidence/cycles.json) |
| Financial reconciliation | 21 unique receipts; 14 collected payments = ₹896; seven Credit charges = ₹448; member debt = ₹448; no active financial-test sessions | [Ledger check](evidence/ledger-check.json) |
| Frontend regression | 161 tests passed, zero failed | [Output](evidence/frontend-tests.log) |
| PostgreSQL regression | 214 tests across 15 suites; soak script exit 0 | [Summary](evidence/backend-results.json) |
| Other guards | Lint, production build, theme token guard and realtime-manager regression passed | Commands below |
| Cleanup | Every table in the dedicated local SQLite database has zero rows; dedicated PostgreSQL test container removed | [Final snapshot](evidence/cleanup-snapshot.json) |

The page matrix covers Floor, Bookings, Waitlist, Controls, Menu, Catalog, People,
Tournaments, Overview, Sales, Food/Table/Member/Shift/Audit/Counter-order reports,
Closing, Pricing, five Settings sections, Help, Status, Changelog and Sample workspace.
Each `page-{name}-{theme}-{width}.jpg` in the evidence folder is an actual browser capture.

## Tap counts

Counts are browser activations, not elapsed human time. Typing and automatic scrolling
are excluded. Checkout includes the receipt's Next action. Each payment cycle also
started, paused, resumed, added Tea and Coffee, and moved T1 to T2 before checkout.

| Flow | Earlier POS baseline | Phase 6 measured | Change in this pass |
| --- | ---: | ---: | --- |
| Start unnamed guest | 1 | 1 | None |
| Pause / resume | 1 / 1 | 1 / 1 | None |
| Add two food items | 4 | 4 | None |
| Move session | 3 | 3 | None |
| Cash checkout | 3 | 3 | None |
| UPI checkout | 4 | 4 | None |
| Member Credit checkout | 5 | 5 | None |

Baseline: [earlier POS verification](../pos-staff-phase-6/README.md).
Member lookup was already focused; selecting the result counts as one activation.
All 18 Staff combinations met these targets. Mobile checkout primaries measured
44px high and ended 12px above the viewport bottom at both 375×812 and 414×896.

## Screenshot review

| Light desktop | Dark desktop |
| --- | --- |
| ![Floor light](evidence/page-floor-light-1440.jpg) | ![Floor dark](evidence/page-floor-dark-1440.jpg) |

| Light mobile 375px | Dark mobile 414px |
| --- | --- |
| ![Floor mobile light](evidence/page-floor-light-375.jpg) | ![Floor mobile dark](evidence/page-floor-dark-414.jpg) |

| Cash receipt | UPI receipt | Credit receipt |
| --- | --- | --- |
| ![Cash](evidence/receipt-staff-cash-light-375.jpg) | ![UPI](evidence/receipt-staff-upi-dark-375.jpg) | ![Credit](evidence/receipt-staff-credit-dark-414.jpg) |

## Limits and follow-ups

- The Account/Login table wraps Role and Login ID aggressively at 375px. Controls
  remain accessible, but this is not a claim of ideal mobile typography. No layout
  redesign was performed in this verification-only pass.
- Desktop controls are not universally 44px: measured examples include the 36px
  collapse button, 42px logout button and 16px breadcrumb control. The mobile
  measurement above must not be generalized to desktop or offscreen controls.
- Contrast measurements use computed sRGB, opacity and solid ancestor backgrounds,
  not screenshot pixels. Gradient-backed navigation and KPI text is explicitly
  excluded and listed in each result. `npm run scan:contrast` was not run in this
  pass; do not describe these results as a complete pixel-level contrast scan.
- One initial light desktop Catalog capture preceded photo decoding. A later
  recheck found both images complete with naturalWidth 320 in both themes:
  [photo recheck](evidence/photo-readiness-recheck.json). No photo bug reproduced.
- An interrupted Catalog mobile readiness poll was resumed after local services
  restarted. The final matrix has all 162 unique cases, not duplicated retries.
  Visual fixtures aged across that interruption, so later screenshots intentionally
  show overdue/missed alerts rather than the initial upcoming reservation.
- Some desktop Menu evidence shows the intentional second-tab read-only cart
  state. Successful ordering is evidenced separately by the 21 receipt cycles.
- The captured `smallControls` arrays contain serialization reference markers in
  some original desktop rows. Dimensions remain intact in `controls`; counts are
  calculated from those objects. The reusable helper now copies warning objects
  to avoid this serialization artifact on future runs.
- Local browser cycles used SQLite; backend suites used disposable PostgreSQL 16
  and Python 3.13. An exact production Python 3.11.9 environment was not rerun here.
- UPI was a simulated local acknowledgement, not a bank transfer. Printing hardware,
  real staff task times, physical-device keyboards, live cold-start latency and a
  production mutation smoke test were not exercised.
- Walk-in, discount, searched-receipt reprint and EOD tap counts were not remeasured;
  no unchanged-count claim is made for those flows. Actual staff testing remains pending.
- No new SSE rollout was performed. The existing shared-manager regression was
  only rerun to check for incidental regressions.

## Reusable tooling and environment

- `frontend/scripts/seed-navigation-phase6-qa.py` refuses every database URL except
  the exact disposable file `sqlite:////private/tmp/hsr-navigation-phase6-qa.db`.
  It seeds synthetic accounts/member/menu/photos, decorates visual states, snapshots
  the ledger read-only and asserts a complete cleanup. Never point it at live data.
- `frontend/scripts/phase6-dom-audit.mjs` exports read-only readiness and measurement
  functions for the authorized browser harness. It does not modify app state.
- QA services were localhost:5186 and 127.0.0.1:8111; both were stopped before cleanup.
- Dedicated container `hsr-nav6-verification-qa` was removed after the PostgreSQL tests.
- All raw backend logs were deliberately excluded from the repository because one
  contained local checkout tokens. The safe aggregate results are retained instead.

Final commands: `npm run lint`, `npm run build`, `npm run check:theme`,
`npm run test:realtime-manager`, `git diff --check`.
The build passed with the existing >500kB chunk warning; no bundle-size fix was attempted.

## Approval checkpoint

Approve merging the Phase 6 verification tooling and evidence only? There are no
application fixes to deploy. Staff testing/tuning and the limitations above remain
explicitly pending; this report does not silently close them.
