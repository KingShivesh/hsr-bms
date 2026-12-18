# Navigation Phase 2: Operations-only Floor

Status: owner-approved, merged, pushed and verified live on 18 December 2026.
Runtime main merge: `6b64f323f6b189916927601eccafbd0810a45827`.
See [deployment evidence](deployment/README.md). STOP before Phase 3.
Base: main `a55d67cd58cf9f88c6af91ff67bbb5e5b44d1077`.
Verification date: 18 December 2026 (IST).

## What changed

- `/floor`, `/floor/bookings` and `/floor/waitlist` render the same LiveFloor
  workspace and canonical TableGrid. Route/error-boundary keys stay stable
  across panel switches. Old URLs, query parameters and history remain supported.
- Bookings and Waitlist are 360px side panels on wide desktops. At widths below
  1280px they stack above the same cards, capped at 360px or half the viewport,
  with independent scrolling and a visible close action. No second table grid.
- Removed the aggregate estimated Floor value and unrelated Customers shortcut.
  Per-session bills, timers, food ordering, checkout, attention alerts and the
  contextual advanced controls are retained. The ordering route already has
  no analytics widgets; its analytics/history destinations remain in Analytics.
- Corrected operational counts using card status: the seeded Floor previously
  said 2 running / 3 available while showing 1 running, 1 paused, 1 reserved,
  and 2 available. It now says 1 running / 1 paused / 2 available.
- Panels consume the Floor's canonical availability snapshot, without their old
  extra table-state fetches. Booking check-in accepts a reserved table only when
  its booking ID matches; unknown/incomplete snapshots, occupied/maintenance
  tables and incompatible types cannot be selected for seating.
- Booking create/cancel/undo/check-in and queue add/cancel/seat use existing REST
  operations. Successful check-in opens the running table's shared drawer.
  Seat opens the selected table's drawer, but does NOT automatically start billing:
  that is the existing backend behavior, deliberately preserved.
- Kept colors, Syne + DM Mono, state-card styling, backend, financial logic,
  credentials, recovery and realtime transport unchanged. No SSE expansion.

Primary files: `App.jsx`, `navigation.js`, `routes.js`, `LiveFloor.jsx`,
`BookingsPage.jsx`, `ClubSuiteTab.jsx`, `navigation.css`, new `seating.js`.
`test-floor-workspace.mjs` is included in `npm run test:navigation` and CI's
existing navigation command.

## Screenshots

Each comparison uses actual local screenshots: before on the left, after on
the right, light above dark. Raw JPEGs are included in `evidence/`.
Only labels and resizing are used in the comparison sheets, not edited UI.
The fixture was reset between runs, so clock times, timers and estimated bills
can differ. A queued guest and the same running/paused/reserved table scenarios
were present in both sets. No real production data appears.

![Floor before and after, light and dark](evidence/compare-floor-desktop.jpg)
![Bookings before and after, light and dark](evidence/compare-bookings-desktop.jpg)
![Waitlist before and after, light and dark](evidence/compare-waitlist-desktop.jpg)
![Bookings at 375px, light and dark](evidence/compare-bookings-mobile.jpg)
![Waitlist at 375px, light and dark](evidence/compare-waitlist-mobile.jpg)

## Verification

| Check | Actual result |
| --- | --- |
| Responsive matrix | 36/36: three views x two themes x 375/414/768/1024/1280/1440px |
| Grid / cards | Exactly 1 grid and 5 canonical cards in every case |
| Overflow | 0 page, panel or card horizontal-overflow cases |
| Targets | All measured panel inputs/selects/buttons and section tabs >=44px in both axes |
| Fonts | `"Syne Variable", Syne, sans-serif`; `"DM Mono", monospace` unchanged |
| Accents | Light `#006b3c`, dark `#00ff7f`, identical to before |
| Local UI flows | 11 recorded scenarios: create/cancel/undo/check-in, queue add/seat/cancel, dismissal, search/empty state, Back/Forward, legacy URLs and Staff access |
| Browser errors | 0 error-level console entries in the verification tab |
| Focused regression | 141 passed, 0 failed, 0 skipped; includes financial intent, recovery, floor display, cart, payments, feedback and routing tests |
| Lint | Pass |
| Theme contrast token guard | Pass |
| Production build | Pass |
| Diff whitespace | Pass |
| UI source contract | Same 7 existing findings as Phase 1; 0 new findings in any category |
| Local cleanup | 0 business rows; 1 QA settings/login row retained |

Initial checks caught stacked mobile booking filters, crowded queue controls,
and 36px booking action heights. These were fixed before the final matrix.
The 7 existing source findings are three spacing literals in fast-ordering CSS
and four black/white print declarations in fast-checkout CSS. The checker was
not weakened and those unrelated files were not changed.

Evidence: `before-measurements.json`, `after-measurements.json`,
`workflow-results.json`, `tests.log`, `build.log`, `lint.log`,
`source-contract.json`, `source-contract-delta.json`, `cleanup.json`.

## Tap counts

Counts are button/navigation taps from the named starting context, excluding
typing and scrolling. They are observed action paths, not speed benchmarks.

| Flow | Before | After |
| --- | --- | --- |
| Floor to create booking (open form + submit) | 3 (New Booking, page New booking, submit) | 3 (Bookings tab, New booking, submit) |
| Booking row to check-in | 1 | 1, now also opens shared table drawer |
| Waitlist to add guest (open + submit) | 2 | 2 |
| Queue row to seat and inspect selected table | 3 (Seat, Live tables, table card) | 1 (Seat opens drawer) |
| Cancel queue entry, including confirmation | 2 | 2 |
| Bookings / Waitlist to view table cards | 1 navigation tap | 0 navigation taps; cards remain in the same workspace |

On phones the panel is stacked above the grid, so viewing cards may require
scrolling or the one-tap close action. This is not counted as simultaneous
first-viewport visibility of all tables.

## Limits and remaining risks

- No production login, data or credential requests/mutations were used.
  Deployment was subsequently approved and verified using static-file hashes,
  commit ancestry, public shell routes and read-only health checks; see receipt.
- Browser viewport emulation, not physical-phone or real-staff usability testing.
- Full rendered-pixel contrast scan and a new end-to-end payment cycle were not
  run in this layout-only phase. The token guard, financial/recovery tests and
  both-theme screenshots are not represented as replacements for those checks.
- This preserves current polling/realtime behavior, including its existing
  failure handling; it does not restart the paused SSE rollout.
- Owner management of both shared logins remains the separately approved later
  account phase. No account controls or permissions were changed here.

Owner approved merging/deploying navigation Phase 2. It is verified live;
Phase 3 (menu photos) has not started and requires a separate instruction.
