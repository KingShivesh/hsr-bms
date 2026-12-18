# Navigation Phase 1 - Review Before Merge

Date: 18 December 2026 (IST).
Branch: `codex/navigation-phase-1`. Base: `ad9be9c`.
Original review status: implementation/local verification complete before approval.
The owner subsequently approved deployment. See [deployment receipts](deployment/README.md)
for the live release, compatibility correction and final verification status.

## Approved scope and account decision

- Five destinations: Floor, Menu, People, Analytics, Club.
- Approved colors, Syne and DM Mono unchanged. No backend or SSE changes.
- Owner manages BOTH shared logins. This decision is recorded for Phase 5;
  no credential-changing request or production credential test was performed.
- Work is isolated from the existing dirty `codex/presentation-completion`
  checkout. Production records and credentials were not used or modified.

## Implementation

`frontend/src/navigation.js` owns group membership, canonical paths, legacy
aliases and existing page-level role boundaries. Sidebar, secondary navigation,
route guards, command-palette groups and contrast-route discovery consume it.

| Group | Workspaces |
| --- | --- |
| Floor | Live tables, Bookings, Waitlist; selected-table controls are contextual |
| Menu | Ordering, Catalog & stock |
| People | Customers, Tournaments |
| Analytics | Overview, Sales & receipts, Food, Counter orders, Reports, Audit |
| Club | Shift close, Pricing & rules, Settings |

Owner sees five primary choices. Staff sees the three groups they can already
access: Floor, Menu, Club. Bookings and Waitlist remain accessible inside Floor.
The existing Staff restriction on reports, customers, menu management and
settings is preserved, including direct navigation to the new paths.

Desktop has a five-item sidebar. At widths up to 991px the same choices become
a labeled bottom bar; the current group's workspaces use a horizontal row.
Ordering measures the actual bottom navigation boundary so its send controls
remain above the bar. Mobile labels stay visible; targets are 56px high.
Desktop primary targets are at least 48px high.

Removed duplicate full-floor grids from Overview, Bookings and Tournaments.
Advanced controls now render the selected table only, with a table selector
and a return link preserving its identity. Maintenance remains available there,
not as another table-management list in Catalog. Waitlist links to the single
booking register rather than repeating its rows. Audit summary and detailed
activity now share Analytics; old Settings Activity links redirect there.
Reset, notes, history, transfers, maintenance and other advanced actions remain
reachable. No server feature, endpoint or stored data was removed.

Food Stats and Order History moved out of Menu into Analytics using their
existing implementations. Phase 4 still owns the deeper report consolidation,
shared date filters and financial equivalence checks; the existing Reports/Bills
and Sales views are deliberately retained until those capabilities are merged
without losing exports or filters. Phase 2 still owns the compact Floor queue/
booking panels. Photos and account-form hardening remain Phases 3 and 5.

## Old links

| Old path | Canonical destination |
| --- | --- |
| `/dashboard` | `/analytics/overview` |
| `/live-floor` | `/floor` |
| `/bookings` | `/floor/bookings` |
| `/waitlist` | `/floor/waitlist` |
| `/legacy-table-controls` | `/floor/controls` |
| `/cafe-pos` | `/menu` |
| `/inventory` | `/menu/catalog` |
| `/customers` | `/people` |
| `/tournaments` | `/people/tournaments` |
| `/sales` | `/analytics/sales` |
| `/analytics` | `/analytics/reports` |
| `/audit-log` | `/analytics/audit` |
| `/daily-closing` | `/club` |
| `/pricing-rules` | `/club/pricing` |
| `/settings` | `/club/settings` |

Query strings and anchors survive redirects. `/settings?section=activity`
and its canonical equivalent open `/analytics/audit`. Help, Status, Changelog
and Sample Workspace keep their paths. Status and Sample Workspace are also
available through Help on phones, where the old sidebar footer is absent.
Login defaults to Floor; a valid original destination takes priority.

## Evidence

The table below retains the original review counts. Deployment subsequently
added 39 offline-worker cases: `npm run test:navigation` now runs 59 cases,
and the expanded local deployment regression suite passed 134 cases. See
the [deployment receipt](deployment/README.md) for exact live hashes and CI.

All screenshots are real local browser captures, not mockups. Fixture scope:
`sqlite:////private/tmp/hsr-navigation-phase1-qa.db`, API port 8107, UI port 5180.
No production login or mutation was performed. Composite labels sit outside the
screenshots; original JPEGs are included. Captures span elapsed test time, so
running estimates and pre-existing time-based attention banners can differ.
Those banners were not introduced by this navigation change.

![Desktop before and after, both themes](evidence/comparison-desktop.jpg)
![375px before and after, both themes](evidence/comparison-375.jpg)
![414px before and after, both themes](evidence/comparison-414.jpg)

| Check | Actual result | Evidence |
| --- | --- | --- |
| Navigation/route unit cases | 20 passed | `npm run test:navigation` |
| Combined navigation, floor-data/display, cart and order-recovery unit suite | 49 passed, 0 failed | Commands below |
| Group/theme/width matrix | 50/50 passed at 375/414/768/1024/1440px | `evidence/viewport-matrix.json` |
| Secondary workspaces, both themes at both phone widths | 48/48 passed | `evidence/secondary-routes.json` |
| Old primary links | 15/15 correct destinations | `evidence/legacy-routes.json` |
| Staff restricted destinations | 5/5 return to Floor; three allowed groups | `evidence/staff-access.json` |
| Back, Back, Forward, reload | 4/4 expected routes | `evidence/history.json` |
| Checkout link across login | T2, checkout action and `#bill` retained | `evidence/auth-deep-link.json` |
| Cmd-K, arrows, Enter, Escape | Passed | `evidence/keyboard.json` |
| Updated Food command and Help utilities | Passed | `evidence/utility-menu.json` |
| Utility pages | All four rendered | `evidence/utility-routes.json` |
| Browser console on verification tab | No error entries | `evidence/console-errors.json` |
| Theme token guard | Passed | `npm run check:theme` |
| Lint / production build / diff whitespace | Passed | `npm run lint`, `npm run build`, `git diff --check` |

The final matrix enforces: expected route, five Owner choices, one selected
primary group, visible labels, targets >=44x44px, no document horizontal
overflow, and no ordering-footer overlap with the bottom bar. Computed
navigation text contrast minimum was 7.03:1 light / 9.15:1 dark. This is a
foreground/composited-background calculation, not the full rendered-pixel
contrast scanner. Fonts remained `"Syne Variable", Syne, sans-serif`; primary
accent computed as `#006b3c` light and `#00ff7f` dark. The token/font/palette
source files and lockfile are byte-unchanged from the base commit.

Initial failures are retained in `evidence/viewport-matrix-initial.json`.
The checks caught and fixed hidden phone labels, retained sidebar width,
42px desktop targets, cramped 768px navigation, and ordering-footer occlusion.

## Tap-count trade-off

These are navigation entry counts, not timed staff task results:

| Entry | Before | After |
| --- | --- | --- |
| Floor / Menu / Customers / Overview / Shift close | 1 | 1 |
| Floor -> booking register | 1 | 1 |
| Start, food and checkout quick actions on a Floor card | unchanged | unchanged |
| Settings or catalog from an unrelated group | 1 | up to 2 |
| A secondary workspace within the selected group | 1 | 1 |

Fifteen visible Owner primary destinations become five. Administrative
secondary pages can cost an extra tap; no claim is made that every navigation
path becomes shorter. No new staff task timings or API latency figures were
collected in this navigation-only phase.

## Limits and remaining risks

- Phone/tablet widths were browser-emulated, not tested on physical devices.
- Full Cash/UPI/Credit payment cycles and report equivalence belong to later
  phase verification; this pass did not submit settlements or change accounts.
- The standalone headless theme-runtime harness could not launch Chrome in
  this environment. Both-theme checks were instead performed in the connected
  browser. The full `scan:contrast` rendered-pixel run was not completed; its
  route discovery was updated so it includes the canonical paths next time.
- `check:ui-contract` is not green: three pre-existing spacing literals in
  `features/orders/fast-ordering.css` and four black/white print declarations
  in `features/checkout/fast-checkout.css` are flagged. Both files are unchanged
  from `ad9be9c`. This phase adds no flagged colors, controls, font sizes,
  spacing literals, surfaces, dialogs, transitions or missing icons.
- The locked install reported seven dependency advisories (two moderate,
  three high, two critical). No dependency or lockfile change was made here.
- Current-password verification and validation-error redaction remain required
  Phase 5 work. Live accounts were not exercised or changed by this branch.
- No merge/deployment or production smoke verification is claimed.

## Repeatable local checks

```sh
cd frontend
npm run test:navigation
node --test scripts/test-navigation.mjs scripts/test-floor-data.mjs scripts/test-floor-display.mjs scripts/test-order-cart.mjs scripts/test-order-recovery.mjs
npm run lint
npm run check:theme
npm run build
```

The fixture tool refuses every database except the exact disposable path above.
Its `--cleanup` mode removes all fixture/business rows but retains the local
QA login settings, allowing an empty-state preview without changing passwords.
Cleanup results are recorded in `evidence/cleanup.json` after verification.

## Approval question

Approve merging and deploying Phase 1's five-item navigation, with the stated
pre-existing check limitations? Phase 2's Floor cleanup remains paused until
separately approved. Do not merge before the owner's answer.
