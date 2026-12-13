# POS Phase 2: Fast Ordering

Status: **owner-approved, merged and verified live on 14 December 2026**.
Backend-first stage `1361cfd`; application merge `0280e81`; test-only follow-up
`67623fc`. See [deployment evidence](deployment/README.md). Based on deployed
main `c00402b`; the original implementation branch was `codex/pos-fast-ordering-phase-2`.
Report date: 13 December 2026, IST. No production business records were accessed
or mutated for these tests. No Phase 3 checkout build or SSE expansion was started.

Review commits: `a18fdd8` (shared contrast repair), `abcef98` (fast ordering,
tests and visual evidence). Independent branch run:
[Backend production parity](https://github.com/KingShivesh/hsr-bms/actions/runs/49144791800).
Its exact code SHA and final result are saved in `github-ci.json`; subsequent
report-only commits do not change the verified application source.
**Final CI result: success**, both `financial-client` and `postgres-parity`,
for exact application commit `abcef98085d10bb6f3b50847377be58379005ae7`.

Local review: http://127.0.0.1:5197/cafe-pos (admin/admin123, local only).
The QA catalog/sessions/tickets were deliberately cleared after capture, so
this starts empty; add local menu items in Inventory to try ordering. Your
separate Phase 1 preview on 5193 was not reset. Preview process information is
in `review-preview.json`; screenshot/video fixtures show the populated test.

## What Changed

| Scope | Implementation |
| --- | --- |
| One ordering workspace | `FastOrderComposer.jsx`, `cartModel.js`, `fast-ordering.css`; shared by Floor's `ProductSelector` and Cafe's `CafeOrderPanel`. Removed duplicated Cafe ordering logic, retained history/statistics/cancel/Undo behavior. |
| Fast menu | Search as typed; all categories; no old first-24 cap; favorites per browser/account; existing completed-order popularity ranks items. One-tap add, quantity steppers, inline notes, Less sugar/Extra ice presets, last draft add/remove/quantity/clear Undo. |
| Always-reachable actions | Menu/Order/Tickets tabs; bounded, internally scrolling workspace; pinned Hold/Send bar; 44px minimum new controls; compact target/name fields and existing Cash/UPI/Card choices. |
| Holds and tickets | New `backend/ordering.py` and `OrderTicket`; unbilled, server-persisted holds; resume original draft; New -> Preparing -> Ready -> Served; version conflicts rejected; bounded ticket pagination. Table tickets follow an explicitly transferred session UUID, never a replacement session. |
| Inventory | Existing availability disables sold-out menu tiles visibly; server rechecks the whole send. Owner Inventory Edit adds manual Low stock flag, exposed to Staff menu through light polling. |
| Money safety | Existing send handlers/ledger math retained, tickets commit atomically with charges and receipts. New ticket-aware aliases fail safely on older backends. Legacy request fingerprints remain replay-compatible. Uncertain accepted sends freeze the exact payload and retry the same saved key. |
| Existing order editing | Session order notes displayed; quantity/cancel/served updates synchronize ticket snapshots; counter cancellation/Undo preserves the original bill and ticket state. |

Approved palette token files and font declarations remain unchanged. All eleven
compiled font files match the Phase 1 release SHA-256 receipts. Shared source
hashes and font receipts: [comparison/measurements.json](comparison/measurements.json).
There is one separate existing warning-text contrast repair, using an already
approved foreground token; no palette value or font was replaced.

## Before / After Taps and Timing

Tap convention is the original [Phase 0 audit](../pos-flow-audit/README.md):
item/button activation counts once, text entry is separate, native selects cost
two tap equivalents. No physical staff task timings are inferred from automation.

| Flow from Floor | Before | After | Evidence |
| --- | --- | --- | --- |
| Add two different items | 6 taps; picker reopened per item | **4 taps**: Food, Tea, Fries, Send; still two views | Actual UI in six viewport/theme combinations; one batch request, server bill +100. |
| Add one item | 3 taps | 3 taps: Food, item, Send | Same retained explicit-send sequence; no fabricated tap reduction. |
| Cart tap to visible response | No matched baseline timing measured | **8.0-34.7 ms**, 12 samples | Pointerdown to changed cart rendered frame, not API completion or physical-device latency. |
| Other counter sees new ticket | No ticket board before | **15,421 ms** | `127.0.0.1:5197` -> `localhost:5197`, isolated storage; 15s polling. |
| Other Staff menu sees Low stock | No low-stock flag before | **14,602 ms** | Actual Owner Inventory edit -> isolated Staff picker; 15s polling. |

Local Postgres smoke/soak: one full cycle, 87 requests, 3 sessions closed,
3 ledger checks, zero active sessions left, average 13.3ms and p95 27.5ms.
These are local TestClient timings, NOT production/network/cold-start benchmarks.

## Visual Evidence

Each comparison uses the same disposable fixture and compiled builds: deployed
baseline `c00402b` on port 5198, proposed code on 5197, same local API. Pixels are
not retouched. In each comparison **before is left, after right; light above,
dark below**. Screenshots are viewport-sized, not stitched scrolling pages.

### Floor Picker, 375px

![Floor before/after, both themes](comparison/before-after-floor-picker-375.png)

### Cafe POS, Desktop

![Cafe before/after, both themes](comparison/before-after-cafe-1440.png)

Also available: [Cafe 375px](comparison/before-after-cafe-375.png),
[Cafe 414px](comparison/before-after-cafe-414.png),
[Floor desktop](comparison/before-after-floor-picker-1440.png),
[Floor 414px](comparison/before-after-floor-picker-414.png),
[Inventory 375px](comparison/before-after-inventory-375.png).

### Working States

![Two-item cart, dark 375px](browser/two-item-cart-dark-375.png)
![New kitchen ticket, light 375px](browser/ticket-new-light-375.png)
![Saved hold, dark 375px](browser/held-ticket-dark-375.png)

[Browser walkthrough recording](browser/recordings/phase-2-walkthrough.webm),
[full browser results](browser/results.json),
[matched measurements](comparison/measurements.json).

## Verification

| Check | Actual Result |
| --- | --- |
| Frontend lint / build / theme guard | Pass; `lint.log`, `build.log`, `theme.log`. Builds used a separate temporary output, preserving the user's Phase 1 review. |
| Frontend unit regressions | **36 passed, 0 failed**: 8 financial intents, 16 request recovery, 6 floor display, 6 cart. `frontend-tests.log`. |
| Production-shaped environment | Fresh Python 3.11.9 Linux install from exact requirements, psycopg import, disposable Postgres 16, **162 tests passed** plus full soak. `postgres/results.json` and per-suite logs. Local installation used official pre-fetched wheels without dependency changes; branch CI independently repeats fresh installation online. |
| Themes / mobile | Light/dark at 1440x1000, 375x812, 414x896. 30 working-state browser captures; zero overflow, page errors or new-screen strict contrast failures. New actions measured >=44x44px and unobscured. |
| Whole-app contrast | **0 violations, 0 errors** across 21 routes and dynamic states, strict 4.5:1 including disabled/large text. `contrast.json`, `contrast.log`. Not proof of every unvisited dynamic state. |
| Existing warning repair | Paid QA fixture exposed 5 samples of the same light-mode cash variance text at **4.07:1**. Shared foreground repair yields **13.43:1 light / 13.65:1 dark**; original backgrounds unchanged. `contrast-before.json`, comparison variance crops and measured ratios. |
| Durable hold | Reload/resume preserves quantity, notes and same ticket; no FoodOnlyOrder/Transaction/Payment/CreditLedger/MutationReceipt side effects before sending. |
| Stock and atomic send | Sold-out disabled visibly; authoritative server rejection rolls back the whole batch and leaves hold unbilled; unknown/malformed menu entries fail closed. |
| Status progression | Actual UI New -> Preparing -> Ready -> Served in all six theme/viewport combinations; version conflicts cannot skip states or charge again. |
| Double submit | 3 deliberate double-clicks, Cash/UPI/Card, produce **3 POSTs total**, correct saved modes and visible authoritative confirmations. |
| Accepted but lost response | Real local server accepts send; browser loses reply; unchanged retry uses same key, **one ticket and one 20-rupee charge**. Edits stay locked while uncertain. |
| Older backend | Forced 404 on new send alias: no charge; cart retained; explicit not-ready error rather than silently losing notes. |
| SSE unavailable | Forced stream 503 with REST up; new ordering/ticket/menu behavior continues by polling. Existing unrelated stream implementation was not expanded. |
| Cleanup | Browser suite cleaned all 29 local tables to zero; final screenshot fixture also cleaned to zero in `cleanup.json`. No production requests or QA residue. |

One concurrent local parity run missed the existing pool timeout gate (7.279s
against <6s) while video QA was running. Failure retained in
`postgres-contention/`; no test threshold was relaxed. Isolated unchanged rerun
passed: pool timeout **5.030s**, zero checked-out connections. Host contention is
plausible, not proven. Independent branch CI is the additional merge gate.

Repeatable local checks: `frontend/scripts/test-fast-ordering.mjs`,
`capture-fast-ordering.mjs`, `seed-fast-ordering-qa.py`,
`test-order-cart.mjs`, `backend/test_fast_ordering.py`. Fixture setup/cleanup is
hard-guarded to `/private/tmp/hsr-pos2-qa.db`; never repoint it to production.

## Limits / Next-Phase Boundaries

- Low stock is manual, not stock counts, ingredient recipes or automatic depletion.
- Modifiers are persisted text notes, not priced addons/options or kitchen printing.
- Favorites belong to this browser/account; popularity uses existing completed
  order statistics, not an invented real-time recommendation engine.
- Ticket/menu propagation can take roughly 15s; no new SSE work or promise of
  sub-second cross-device delivery. Separate origins are not physical devices.
- Only saved holds survive navigation/reload. Unsaved cart offline queue,
  navigation-loss protection and automatic duplicate-safe offline sync remain
  POS Phase 5. Lost-response retry safety is implemented, not a full offline queue.
- Counter sends preserve existing collect-and-record Cash/UPI/Card semantics;
  Phase 3 adds the dedicated checkout/payment flow. No bank confirmation, physical
  printer, WhatsApp delivery, real counter staff timings or production writes tested.
- Checkout does not auto-send or charge held food. Phase 3 should surface unsent
  holds explicitly; never attach an old session's hold to a new table occupant.

## Deployment / Rollback Plan (Requires Approval)

1. Require branch CI and owner approval. Check quiet floor and backup before
   production schema work; do not reuse an old deployment permission.
2. Deploy backend first: additive `order_tickets` table and
   `menu_items.low_stock BOOLEAN NOT NULL DEFAULT FALSE`. Production default also
   permits an older writer during rollback. No money/receipt data migration.
3. Confirm Render's successful deployed ancestry, health/readiness, then ship
   frontend. New send aliases prevent accidental charge through an old server.
4. Verify live assets by SHA-256/content and commit ancestry as for Phase 1.
   Ask separately before any production QA mutation.
5. Roll back frontend first if needed. Retain ticket/hold data and additive column;
   do not drop tables or rewrite receipts. Reconcile/resolve any saved holds before
   later removing ticket support.

The pre-deployment approval question was: **May I merge and deploy POS Phase 2?**
The owner approved merge/deployment and confirmed an idle club/current backup.
Phase 3 remains stopped until separately approved.
The rollout is recorded in [deployment/README.md](deployment/README.md).
