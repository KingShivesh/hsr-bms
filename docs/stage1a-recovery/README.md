# Stage 1A: Recovery fixes, awaiting merge approval

Baseline: `a9c9d847f8fcb300f7c7b96294e6430e4c72fb6b`.
Branch: `codex/stage1a-recovery`. No merge, remote push, deployment or production mutation.
The isolated branch incorporates the existing unshipped page-recovery candidate explicitly; the original dirty worktree remains untouched.

## Changes

| Issue | Before | After |
|---|---|---|
| Failed page download | Retry reset the boundary but retried the same rejected lazy import | Recognized module/CSS download failures offer explicit Reload page; ordinary render errors retain Retry plus Reload. No automatic reload loop or storage clearing. Root render boundary added. |
| Failed booking read | Empty-list invitation could appear during failed GET despite an existing booking | Unavailable is distinct from empty. Retain saved rows with last-success timestamp, unconfirmed availability and disabled create/cancel/check-in. Only a successful current read restores confirmed state. |
| Failed Floor refresh | Error hid the whole table grid | Retain all five last-known cards with timestamp, frozen timer/total and read-only actions. Repeated failures do not advance the freeze. Starting from the global toolbar shows a clear warning. |

Open forms/drafts are retained during failed reads. Card keyboard activation is guarded too. Open session/order controls are disabled while Floor is unverified. New checkout confirmation is blocked; recovery of an already-uncertain checkout retains its original request, and a saved receipt's Next action remains usable. These checkout branches have source-contract and financial-model coverage; the uncertain-payment browser scenario was not repeated in this stage.

Colors, font files/tokens, live credentials, accounting rules, backend routes/schema and SSE scope are unchanged. One scoped CSS rule keeps the existing transparent canteen-summary background when disabled; the global disabled fill otherwise made its existing white text unreadable in light mode. No new palette values or font sizes.

## Browser verification

Local frontend with disposable SQLite QA backend only. Backend GET faults were applied through a separate loopback-only test wrapper, never the production application. The stream was deliberately unavailable to use existing polling; no SSE expansion.

| Cases | Result |
|---|---|
| Healthy Floor + Bookings, light/dark x 1440/375/414 | 12 captures; no sampled horizontal overflow or text-contrast violations |
| Module download 404, then restore + Reload page, same six combinations | 6/6 recovered; no page error afterward; actual viewport dimensions recorded |
| First-read Booking 503, same six combinations | 6/6 unavailable message; no empty invitation; new-booking action disabled |
| Cached Floor/Booking 503, same six combinations | 6/6 retained 5 cards, 0 enabled card buttons, no false-empty invitation |
| Repeated failed refreshes | Timers stayed at 21:12 / 15:00 across repeated observations and failed polls; see repeat-failure.json |
| Deliberately slow Retry | Error stayed visible, Retry showed pending state, card buttons remained disabled. 20s delay exceeded the client budget; removing it allowed normal recovery with 13 card buttons and New booking re-enabled. |
| Saved food draft through failed page + explicit reload | Same one-Tea draft recovered, QA login retained, not automatically sent; manually sending afterward produced one order |
| Healthy counter regression | Start, pause/resume, two-item order, Cash, UPI and member Credit completed; receipt Next returned to Floor |

Core tap counts unchanged: Start 1; Pause/Resume 1 each; two items 4; Cash 3; UPI 4; Credit 5. Payment counts include receipt Next and exclude typing. Browser cases: Cash dark 414px, UPI light 375px, Credit light 1440px; this is not a rerun of every payment/theme/viewport combination from Stage 0.

Local financial check: 3 unique completed receipts; Cash 64 + UPI 4 = 68 collected; Credit 4 and member debt 4; total billed 72. Two order tickets: the recovered Tea draft on the separate visual running session, plus the two-item Cash cycle. The two visual running/paused fixtures were deliberately not checked out; all fixtures were removed afterward. No actual UPI transfer.

Contrast evidence is the existing computed-DOM audit: final healthy, unknown-booking, stale and recovered-module samples have zero violations. It excludes gradients/image pixels/off-screen text; this is not a fresh full-app `scan:contrast` certification. No sub-100ms paint timing or human staff speed claim.

## Before / after evidence

These are actual screenshots. Before images are from Stage 0 at the same baseline, not recreated descriptions. Both 414px themes are paired below; after stale captures are full-page to include the retained cards and booking panel, so heights differ from before viewport captures. Additional 1440/375/414 images and measurements are in `evidence/`.

| Surface | Before | After |
|---|---|---|
| Floor light 414 | [Hidden cards](evidence/stale-floor-light-414.jpg) | [Retained, frozen, read-only](evidence/stale-light-414.jpg) |
| Floor dark 414 | [Hidden cards](evidence/stale-floor-dark-414.jpg) | [Retained, frozen, read-only](evidence/stale-dark-414.jpg) |
| Booking light 414 | [Failed read with empty invitation](evidence/fault-bookings-light-414.jpg) | [Explicitly unconfirmed list](evidence/unknown-bookings-light-414.jpg) |
| Booking dark 414 | [Failed read with empty invitation](evidence/fault-bookings-dark-414.jpg) | [Explicitly unconfirmed list](evidence/unknown-bookings-dark-414.jpg) |
| Module dark 414 | [Restored file but old Retry still failed](evidence/fault-module-restored-retry-dark-414.jpg) | [New Reload recovers](evidence/module-recovered-dark-414.jpg) |
| Module light 414 | No Stage 0 light failure image | [Failure action](evidence/module-error-light-414.jpg), [recovered](evidence/module-recovered-light-414.jpg) |
| Draft dark 414 | [Before reload](evidence/draft-before-reload-dark-414.jpg) | [After reload](evidence/draft-after-reload-dark-414.jpg) |

## Automated checks

`npm run lint`: PASS. `npm run build`: PASS, existing >500kB chunk warning.

113 tests passed, 0 failed:

```sh
node --test scripts/test-financial-intents.mjs scripts/test-order-recovery.mjs \
  scripts/test-checkout-payments.mjs scripts/test-floor-workspace.mjs \
  scripts/test-navigation.mjs scripts/test-counter-shell-routes.mjs \
  scripts/test-page-recovery.mjs scripts/test-read-failure.mjs
```

The nine recovery tests include error classification and source-contract checks; they are not nine independent end-to-end browser cases. Browser measurements are recorded separately in matrix.json, stale-matrix.json, unknown-matrix.json, module-matrix.json, retry-delay.json and draft-recovery.json. Full command output is included. `npm run test:read-recovery` is the focused repeatable command.

`VITE_API_URL=<disposable-backend> node scripts/serve-stage1a-qa.mjs` starts a loopback-only development server on 5219. POST `/__qa/fail-module` / `/__qa/restore-module` only affects local OperationsTab downloads. This script is not imported by production. Use an isolated QA database and GET-only fault wrapper for read failures; do not point fault tooling at production or manually delete real build assets.

## Cleanup and remaining limits

Both temporary servers stopped. All disposable business/auth/model tables have zero rows; four schema migration metadata rows remain. See cleanup.json. Raw private API logs, QA passwords and seed code are not committed.

The original user's production all-pages exception is still not established. These fixes address three reproduced recovery defects, not a promise that no page can ever fail. No real old-tab/new-production-build/service-worker deployment transition was performed; the asset test used a Vite module 404. Full Postgres regression, restore drill, cold-start measurement, delivered alerts, staff/printer testing and Stage 1B remain pending.

**Approval requested:** merge and deploy Stage 1A only, verify deployed assets and backend compatibility/readiness, then stop before Stage 1B.
