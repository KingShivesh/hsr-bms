# POS Phase 5: Counter Resilience

Branch: `codex/pos-resilience-phase-5`, based on deployed main `80ad21f`.
**Owner-approved, merged and verified live on 16 December 2026.** Backend-first
stage `5cee6ba`, application merge `0afab63`. See [deployment evidence](deployment/README.md)
for all 39 asset hashes plus the worker, readiness/ancestry, CI and six fresh-browser
offline checks. **STOP before Phase 6.** Approved palette, Syne/DM Mono and SSE
scope remain unchanged. The following is the reviewed implementation evidence.

## What Changed

| Area | Implementation |
| --- | --- |
| Drafts | Per-account/API, per-tab/workspace local records retain cart quantities, notes, target, session UUID, held-ticket metadata, MRP entry and last menu snapshot |
| Submit | Persist an immutable versioned request with one random key before any POST. Plain drafts never auto-send |
| Reconnect | One tab-level manager retries submitted orders only, while visible, online and signed in as the same principal. Browser Web Locks coordinate tabs; the server receipt/venue lock is the final duplicate guard |
| Retry bounds | Delays 1/2/4/8/15 seconds; at most five automatic attempts. Submissions older than five minutes require explicit review/retry. No service-worker background financial writes |
| Receipt | Validate the response, then persist acknowledgement before clearing the cart. A lost reply retries the same frozen request; malformed HTTP 200 is not success |
| Review | Price/stock/session/business-day conflicts retain the draft for explicit review. No silent repricing, reassignment, new request key on an unknown outcome, or legacy-endpoint fallback |
| Navigation | Normal refresh/back/drawer close restores the saved draft without an extra confirmation. Storage failure keeps an in-memory copy across SPA routes, displays a warning and blocks accidental document unload with the browser's native prompt |
| Offline reload | Build-generated worker precaches public HTML and immutable assets only. No API responses, JWTs or business records are put in Cache Storage. Installation must succeed online first |
| Mobile | A scrollable workspace retains a 200px menu/cart region; Send, Next, Review and Retry remain in the order footer. Controls retain 44px minimums |

The first timing run found one 109.8ms add. Draft bytes still save synchronously
before paint, but the global inbox notification now waits until after paint.
The active composer also owns its status instead of moving the entire menu with
a duplicate global strip on first add. The expanded table test found a genuine
drawer-close bug: transient empty props overwrote the draft destination. Table
drafts now retain the original UUID through close and remote replacement. A
back-navigation editor-lease race is fixed with a bounded retry. If another
editor changed the content, the stale view stays read-only rather than
overwriting it. The draft UUID is its lifetime request key: a suspended tab
cannot turn a cleared confirmation into a fresh charge.

Commits: `0a4df18` implementation; `463684d` feedback measurement;
`693e502` editor handoff; `8ece229` / `83d863a` mobile/footer fixes;
`4b922d3` focused retest tooling. Runtime is identical to `83d863a`.

### Financial Boundary

New clients use **`POST /food/send-saved`** and
**`POST /sessions/{table}/send-saved-food`**. Both require the original integer
`expected_total` and `submitted_at_ms`; `/ready` advertises
`order_recovery_version: 1`. An old backend cannot silently ignore these fields:
the new routes do not exist there. Legacy sends and receipt fingerprints remain
compatible; absent optional fields are removed from old payload hashes.

The server checks the existing idempotent receipt before price, stock, session
and day checks. A confirmed old request can therefore recover its original
receipt even after the table closes or stock changes. An uncommitted request
must match current prices/availability and its original session UUID. It cannot
cross the approved **3 AM IST business-day boundary**, be more than 24 hours old,
or be over one minute in the future. Financial writes still use the venue lock
and commit the ticket, charge and receipt atomically. A rejected table append is
fully rolled back. There is **no schema/dependency change**.

Counter sends already collect Cash/UPI/Card. Offline submission now says
**"Cash/UPI/Card received · queue order"**: this is an explicit staff acknowledgement,
not bank verification or offline payment authorization. A plain saved draft is
unbilled; a queued request is not shown as confirmed until a real receipt returns.
Table checkout and other financial actions are not added to this outbox.

### Storage / Lifecycle Limits

- The outbox stores necessary order data locally: item names/notes, customer
  label, total, payment method and session reference. It is not encrypted. Use a
  trusted counter browser/profile; it is not a tenant sandbox or cloud backup.
- API host, username and role isolate inboxes. No extra auth token is stored by
  recovery. Logout/account changes stop new sends; the existing 24-hour/no-refresh
  JWT policy is unchanged. A rejected login cannot make another account send it.
- Up to 50 unresolved orders are allowed. Nothing unresolved is automatically
  evicted. The latest 20 completed confirmations are retained; clearing one does
  not delete its server receipt. Browser quota failure is explicit, not a silent
  fallback to an unsafe request.
- Clearing site data, browser eviction or device loss can destroy unsynced local
  records. Native unload warnings cannot guarantee protection against mobile OS
  termination or power loss. These are not claimed as solved.
- Worker updates deliberately wait for old tabs to close; no forced reload can
  interrupt a counter. Offline boot requires a successful first install and the
  browser's worker support. It does not allow first-ever offline login or invent
  fresh table/menu data. Last menu prices remain provisional until server checks.
- Without Web Locks, redundant attempts may reach the server, but must still use
  the same persisted key. No exactly-once network-delivery claim is made; the
  financial receipt is the exactly-once side-effect boundary.

## Verification / Evidence

[Consolidated verification](verification.json): **six combinations**,
1440/375/414px x light/dark, each with counter and table orders: **12 core
successful flows**, **45 final captures**, zero application errors or horizontal
overflow. Visible changed action targets were >=44px and hit-testable. All
captured text passed strict 4.5:1 contrast, including disabled text.

| Check | Actual result |
| --- | --- |
| Offline refresh / Back / drawer close | Quantities, notes, customer/payment target and original session UUID restored |
| Offline submit / reconnect | Zero POSTs offline; one POST/receipt per core order after reconnect |
| Accepted send, response lost, refresh | Two same-key attempts; one order, ticket and receipt |
| Two actual same-origin tabs | One POST, one order/ticket/receipt; editor locking prevents competing writes |
| Changed price | HTTP 409; zero charge/ticket/receipt; explicit review required |
| Storage blocked | Warning; menu remains clickable; native refresh cancellation; memory survives SPA Back; Retry saves; normal refresh restores |
| Malformed HTTP 200 | No confirmation or global Saved signal; original request retained |
| Stock / session / day / future time | Disposable Postgres regressions verify rejection/rollback and safe receipt replay |
| Stale tab after confirmation removal | Lifetime key blocks a new charge; changed-body replay rejects rather than minting a new sale |

One screenshot observer timed out in the last mobile case. The successful five
cases remain in [the main run](after-main-results.json); that case and all five
failure checks passed in [the focused rerun](after-rerun-results.json). The original
timeout is retained, not called an application outage or silently erased.

Whole-app scanner: **21 routes x both themes, 0 violations / 0 errors**, including
large and disabled text at 4.5:1: [contrast.json](contrast.json). All six shared
palette/type source hashes and all **11** font asset hashes match deployed main
`80ad21f`: [preservation.json](comparison/preservation.json).

The fresh-requirements local PostgreSQL gate passed **184 backend tests** and a
full **87-request** soak cycle. The frontend unit suite passes **74 tests**.
Lint, theme guard, production build and Python compile passed. Independent
[review-head CI](https://github.com/KingShivesh/hsr-bms/actions/runs/49718836492)
passed both jobs for exact `4b922d3`. See `checks/` for raw sanitized test logs,
fresh install/import and separate runtime CI receipts. Both disposable SQLite
databases and the final post-contrast check have **0 rows across all 29 tables**;
the PostgreSQL container was removed: [cleanup.json](cleanup.json).

Every business mutation was local QA, never production. Old review previews and
their databases were untouched. Production
was only probed through three public read-only readiness requests: first hit
24,046ms, then 407ms and 603ms. Those samples began around **02:03 IST on 16
December**, after the configured keep-alive window. This is compatible with a
cold start, but without Render start logs it is not a confirmed cold-start
measurement. No production authenticated flow/checkout timing was measured.

Local loopback HTTP timing is separate: start 17.8ms, pause/resume 7.3/6.7ms,
table food 10.4ms, counter food 8.1ms, quote 10.4ms, Cash checkout 21.7ms; login
406.6ms and readiness 2.7ms. A real fresh local API process reached health in
886.4ms. These are individual SQLite samples, not production/mobile percentiles.

## Taps / Feedback

| Flow | Before -> After |
| --- | --- |
| Add item / submit prepared order | 1 -> 1 tap each; no extra confirmation |
| Refresh or Back recovery | Cart lost -> 0 extra recovery taps on returning to the composer |
| Recover table draft from fully offline floor | Previously lost -> 2 taps: Saved orders, Review order |
| Reconnect after queued send | Re-entry/retry after reload -> 0 extra taps; original request retries |
| Start next counter order after confirmation | Immediately editable -> 1 explicit Next order tap, creating a distinct intent |

The last tap is an intentional safety/flow tradeoff, not a claimed tap-count
improvement. Plain drafts are never silently submitted.

Final **25 samples**: first animation frame with changed pressed style
**1.1-98.7ms**; cart/pending update after click **11.2-33.3ms**. The probe deliberately
holds the pointer until a following frame corroborates the pressed style. Its
entire pointer-down-to-result interval was **20.3-129.8ms**, including that hold;
it is not labelled wholly under 100ms. This is render-frame sampling, not
physical touch-to-photon measurement.

Earlier runs found a **107ms first-frame outlier**, plus 102.5/109.8ms
pointer-down-to-cart-result samples. They remain under `checks/`, not presented
as passes. The final timing gate has zero misses, but this does not establish a
universal physical-device <100ms guarantee or a controlled percentage speedup.

## Screenshots

Before left / after right; light above / dark below. Before is ordinary online
document Back losing the cart; after is the stronger **fully offline refresh**
retaining quantity, note and target. Raw pixels, no resizing/retouching.

![375px before/after recovery](comparison/recovery-375.png)

[1440px](comparison/recovery-1440.png) | [414px](comparison/recovery-414.png) |
[Confirmed light](after/confirmed-light-375.png) |
[Confirmed dark](after/confirmed-dark-375.png) |
[Table recovery](after/table-offline-queued-dark-414.png) |
[Recorded walkthrough](recordings/phase-5-walkthrough.webm)

The old SSE stream is deliberately returned as 503 in flow QA; REST continues.
That banner is not a new Phase 5 failure. No SSE subscription was added.

Not verified: physical iPhone/Android hardware, mobile OS termination/power loss,
storage eviction, real staff task times, actual bank/print delivery or
authenticated production flow latency. Offline boot requires the previously
cached shell; this is not first-ever offline login or offline checkout.

Local preview: `http://127.0.0.1:5203/live-floor`, API 8023. Fixtures were cleaned;
default login is local-only `admin/admin123` or `staff/staff123`.

## Deployment Gate / Stop

The owner approved the merge and confirmed no unconfirmed Phase 4 sends; tabs
could close/reopen. The backend-first rollout is complete; retain this order
for future compatible changes: deploy backend first, confirm
the new capability/routes and readiness, then deploy the identical reviewed UI.
Verify commit ancestry, all served asset hashes **and `counter-sw.js`**, plus a
fresh browser's worker install/cache scope. Do not use real business mutations as
a deployment test without separate authorization.

Resolve old Phase 4 unconfirmed sends before UI rollout and close old counter
tabs: the outbox cannot reconstruct a pre-Phase-5 in-memory-only cart. Do not
re-enter an old unknown send as a new sale without checking its receipt. Pending
local collections need resolution before shift/day close: the local outbox is
not a cloud ledger, and rejected/stale collections are not automatically
reassigned or refunded.

If rolling the UI back, retain compatible guarded endpoints and all receipt
records until pending outboxes are resolved. Do not clear site storage to roll
back: that destroys unsynced drafts. No schema or financial data needs removal.

**Approval recorded:** Phase 5 merge/deployment approved and verified.
Phase 6 staff testing has not started; wait for the owner's next instruction.
