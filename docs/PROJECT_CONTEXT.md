# HSR BMS — Project Context for AI Agents

## What this is
HSR Snooker Cafe BMS — a billiards/snooker club management system for a 
single venue in Bengaluru (not multi-location). Live at 
hsr-bms.vercel.app. Real business tool, used daily by café staff — not 
a demo or portfolio piece. Prioritize correctness and stability over 
speed of new features.

## Stack
- Backend: FastAPI (Python), SQLite locally / Supabase-Postgres in 
  production, hosted on Render
- Frontend: Vite + React, Tailwind v4 + Bootstrap with primarily hand-rolled CSS —
  design system is hand-rolled CSS custom properties in style.css plus
  design-tokens.css; keep the existing stack for incremental design work
- Local dev: see backend/.env.example and frontend/.env.example for 
  setup; admin/admin123 is the seeded default login

## Product shell and truthful account boundaries
Navigation restructuring Phase 1 was owner-approved for merge/deployment on
18 December 2026: original implementation `a7bad2c`, main merge `5b6fac5`,
offline-route compatibility correction `d8026cd`, runtime merge `9b4c90d`.
The five groups are Floor, Menu, People, Analytics and Club. Production's 39
JS/CSS/font assets plus the worker match the production-configured build;
backend code, colors/fonts and live credentials are unchanged. See
`docs/navigation-phase-1/deployment/README.md` for final CI/hosting receipts and
`docs/navigation-phase-1/README.md` for screenshots and remaining check limits.
Navigation Phase 2 (operations-only Floor with compact Bookings/Waitlist panels)
was owner-approved, merged and verified live on 18 December 2026: runtime merge
`6b64f32`. All 37 JS/CSS/font assets and the worker match production; 38 public
shell routes and exact-merge CI (frontend + PostgreSQL) passed. Colors/fonts,
backend and live credentials are unchanged. See
`docs/navigation-phase-2/deployment/README.md` for deployment receipts and
`docs/navigation-phase-2/README.md` for 36 responsive cases, 141 regression
tests, before/after screenshots and explicit limits. STOP before Phase 3;
menu photos require the owner's separate instruction.
Navigation Phase 3 menu photos was Owner-approved, merged and verified live on
19 December 2026: backend-first `bc56751`, runtime merge `a4a65bf`. All 39 served
assets and the worker matched; 31 approved representative food/drink photos were
assigned and fetched back successfully, with all non-photo menu fields unchanged.
See `docs/navigation-phase-3/deployment/README.md` for the exact write boundary,
unassigned water-bottle items, mobile-picker limit and deployment receipts.
Navigation Phase 4 Analytics consolidation was subsequently Owner-approved,
merged and verified live on 19 December 2026: backend-first `22378b9`, runtime
merge `9449c3b`, conflict-free and tree-identical to approved head `998a434`.
Sales, Food/Cafe, Tables, Members and Shifts share 3 AM IST business-date filters;
old report links, receipts, exports and audit remain accessible. Closed shift
reports read saved snapshots and never recalculate them; actual closing stays
in Club. Floor/Menu retain operational figures only. All 40 served JS/CSS/font
assets and the worker match the production build; all 11 font files are unchanged.
Exact-merge Python 3.11.9/PostgreSQL CI passed, as did 155 merged frontend tests,
lint/build/theme guards and 30 live theme/viewport cases. Production smoke used
empty future reporting dates and performed no business/credential mutations.
See `docs/navigation-phase-4/deployment/README.md` for hash/ancestry, readiness,
Owner-session/Settings evidence and verification limits. Colors, fonts, auth
sources and SSE transport are unchanged in that deployed release.
Navigation Phase 5 was Owner-approved, merged and verified live on 24 December
2026: backend-first `025e652`, runtime merge `e93a786`, conflict-free and tree-
identical to approved head `1e2ba50`. The Owner confirmed idle club/current backup.
All 39 served JS/CSS/font assets and the worker match the production build;
all 11 font files are unchanged. Exact-merge Python 3.11.9/PostgreSQL CI passed.
The unchanged Owner and Staff credentials both sign in; Staff gets 403 on Owner
login metadata. Eighteen live Account/editor theme/viewport cases passed with
44px targets and no page overflow. No live credential or business mutations
were submitted; production editors were opened and cancelled, never saved.
See `docs/navigation-phase-5/deployment/README.md` for receipts and limits.
Owner manages BOTH
shared logins through Account / Login; both mutations require the current Owner
password. Preserve target-role version invalidation and atomic replacement of
the current Owner JWT. No old unconfirmed credential endpoint may remain as a
bypass. A new `login_change_guard` table persists confirmation lockout counts
and timestamps only, with PostgreSQL RLS enabled and no public policies. It is
an additive schema change; retain the backup/idle checkpoint for future rollouts.
See `docs/ACCOUNT_RECOVERY.md` for hidden-prompt trusted-server recovery and
rollback constraints, and `docs/navigation-phase-5/README.md` for local evidence
and explicit unverified cases. Do not change live credentials while testing.
General 24-hour token expiry without silent refresh remains a separate gap.
SSE expansion stays paused; only the existing stream's old-token expiry callback
is deferred during an in-flight Owner credential replacement to avoid a race.
STOP before Navigation Phase 6. No full navigation/session verification or staff
tuning has been authorized by the Phase 5 merge/deployment approval.

- `/product/context` exposes only club identity/payment configuration to authenticated
  users. Profile/setup/account writes and account metadata require Owner access.
  `club_profile` is a new additive singleton table; existing credential/session/
  financial schemas are unchanged. GETs do not create profile or sample records.
- Club Profile UPI is the existing `Settings.session_controls_json.upiId`, not a
  second payment setting. Updates preserve the remaining controls, take the venue
  mutation lock and reject stale profile versions with 409. PNG logos are bounded
  and stored in the database, never Render's temporary filesystem.
- This remains ONE club with shared Owner and Staff logins. Do not fabricate club
  switching, individual employees, invitations, Manager/Counter permissions, paid
  plans, quotas, invoices, telemetry or uptime history. These need separate builds.
- The six setup steps use real profile/menu/payment data plus explicit rate,
  access and first-shift review acknowledgements. "Add tables" becomes review of
  the existing five tables; QR-code printing is not implemented and is not claimed.
- Sample workspace data must remain isolated browser state. Never insert sample
  members/bookings/orders into the live club database: there is no tenant sandbox.
- Support contact, explicitly supplied by the owner: shivanshg2510@gmail.com.
- Product chrome observes the existing realtime manager without a topic subscription.
  It must not create a second stream. "Saved" requires a successful mutation, not
  a preview, optimistic update or failed request. Status is a live readiness check,
  not an invented uptime percentage. Activity shows the latest 200 stored events;
  legacy/shared actor labels must not be presented as per-employee attribution.
- Backend merge gate remains fresh-requirements install + production-shaped
  Postgres import + disposable Postgres regressions, including `test_product_shell.py`.

## Phase 2 Money Safety (Deployed)
Closing timing diagnostics were Owner-approved and deployed as merge `49e5eb19`
(PR #6); exact-merge CI, live revision and unchanged static hashes passed. See
`docs/closing-timing-diagnostics/README.md` for the original branch evidence and
value-free timing semantics. Only the two Closing GETs collect diagnostics;
inclusive phase, cursor and connection figures overlap and must not be summed.
The next bounded read-batching change is approved for implementation/testing on
`codex/closing-read-batching` only. Report before merging or deploying. See
`docs/closing-read-batching/README.md`; retain every financial check, global
credit/member validation, lock/transaction boundary, auth, timeout and pre-ping.

Phase 2 money safety uses a 3 AM IST business-date cutoff (owner approved), not
calendar midnight. Preserve actual IST receipt timestamps. Shared helpers live in
`backend/money.py`; never reintroduce `date LIKE today%` for daily financial totals.
Close under `get_mutation_db` so sales and closing use the same venue lock. Saved
DayClose snapshots are immutable; legacy midnight snapshots are marked, not rebuilt.
Financial retries require a persisted `Idempotency-Key`; mutation receipts commit
atomically with their money record and must survive rollback/release reversal.
The reconciliation endpoint is read-only, Owner-only, and never fabricates ledger
entries. Legacy coverage requires explicit review; discrepancies block closing.
Include `test_money_integrity.py` in the fresh-Postgres backend merge gate.
Phase 2 was owner-approved and deployed on 21 November 2026: merge `248390b`,
backend stage `5e57d8c`, protocol 2. All 35 frontend JS/CSS/font hashes matched.
See `docs/daily-use-readiness/phase-2/README.md` for evidence and rollback.
Phase 3 security work stays separate and requires its own approval before merge.

## Design system (established, do not redefine ad hoc)
POS Phase 1 was owner-approved, merged and verified live on 13 December 2026:
merge `5ba4334`, backend-first stage `2709951`; all 35 served assets matched the
release by SHA-256. See `docs/pos-floor-phase-1/README.md`. POS Phase 2 fast ordering
was subsequently approved, merged and verified live on 14 December 2026:
backend-first stage `1361cfd`, application merge `0280e81`, followed by test-only
cutoff-clock corrections ending at `67623fc`. All 37 served frontend assets match
the production-configured release, including the unchanged 11 font assets.
See `docs/pos-fast-ordering-phase-2/deployment/README.md` for receipts and the
initial CI date-fixture failure/correction. The owner confirmed an idle club and
current backup before rollout; no production test orders/payments were created.
POS Phase 3 fast checkout was owner-approved, merged and verified live on
15 December 2026: backend-first stage `1c2e3f4`, application merge `6294899`;
all 39 served assets matched by SHA-256, DB readiness ok and financial protocol 2.
The owner confirmed an idle club and current backup. See
`docs/pos-fast-checkout-phase-3/deployment/README.md` for receipts and limits.
POS Phase 4 was owner-approved, merged and verified live on 15 December 2026:
application merge `d97a429`, reviewed feature `ab6ef04` / evidence `b407c1a`.
All 39 served JS/CSS/font assets match by SHA-256; health/readiness 200, DB ok,
financial protocol 2. The served backend revision is an ancestor with identical
backend source; this release changes no backend code or schema. See
`docs/pos-feedback-phase-4/deployment/README.md` for receipts and limits, and
`docs/pos-feedback-phase-4/README.md` for both-theme/mobile evidence. Attention uses 30-second
visible REST polling, not SSE expansion; device sounds/haptics default muted.
Preserve canonical table colors and Syne/DM Mono.
POS Phase 5 was owner-approved, merged and verified live on 16 December 2026:
backend-first stage `5cee6ba`, application merge `0afab63`, approved head `31b9de0`
(runtime `83d863a`, test tooling `4b922d3`). All 39 served JS/CSS/font assets plus
`counter-sw.js` match by SHA-256; DB readiness ok, financial protocol 2 and
recovery protocol 1. Six fresh unauthenticated browsers verified static-cache
scope and offline shell reload in both themes at 1440/375/414px. The owner
confirmed no old Phase 4 unconfirmed sends and that counter tabs could reopen.
See `docs/pos-resilience-phase-5/deployment/README.md` for deployment evidence
and `docs/pos-resilience-phase-5/README.md` for local behavior/timing limits.
Saved-order routes require original
total/time and advertise `order_recovery_version: 1`; never fall back to legacy
sends. Draft UUIDs are lifetime idempotency keys. Persist validated receipts
before clearing carts or emitting Saved. Keep actor/API isolation, original
session UUIDs, 3 AM guards and metadata-only events. Worker cache is static
shell/assets only, never API/business responses. Close/reopen old tabs to install
the worker; never clear site storage or re-enter unknown sends to roll back.
No schema/dependency change or production business-record mutation was made.
The owner requested POS Phase 6 staff testing on 16 December 2026 and approved
merging/pushing the test tooling and report from `codex/pos-staff-testing-phase-6`.
This adds isolated test tooling and a timed staff script; runtime code, approved
colors/fonts and SSE scope are unchanged.
Fresh local regressions: 74 frontend tests, 184 PostgreSQL tests plus 87-request
soak, 24 payment/theme/mobile cases, 18 complete browser session cycles and a
21-route strict contrast scan in both themes with zero violations/errors.
Read-only production asset/readiness and six public offline-shell checks passed;
initial public backend timeouts are retained, not called a confirmed cold start.
See `docs/pos-staff-phase-6/README.md`. Actual staff task times/hesitations and
human-led tuning remain pending until real staff results are available. Only the
test tooling and report are approved for merge, not product tuning or fixes.
**Stop after the tooling/report merge and push. Report before merging any product
fix; do not mark actual staff testing or tuning complete.**
Fast checkout continues to use
`/sessions/checkout/{id}` and additive `payments.allocation_json`.
Retain one aggregate Payment per transaction; Cash + UPI allocation lives in
receipt/payment metadata and must reconcile exactly. Member Credit remains an
uncollected debt, not a collected split leg. Preserve legacy idempotency hashes
when new optional proposal fields have default values. Never silently fall back
to legacy close if the new route is unavailable. SSE expansion remains paused. See
`docs/pos-fast-ordering-phase-2/README.md` for screenshots, measured taps and safety
tests. Ticket/hold writes use the
existing venue mutation lock; send and charge commit atomically with the existing
idempotency receipt. New clients use `/food/send` and `/sessions/{id}/send-food`
so an old backend fails safely rather than silently ignoring notes. Preserve old
receipt payload fingerprints on the retained legacy endpoints. New ticket/menu
updates use 15-second visible polling, not additional SSE work. Low stock is an
Owner-controlled menu flag, not an automatic quantity engine. Unsaved cart offline
recovery is deployed with Phase 5; saved holds remain
unbilled and session-UUID-bound.
Keep shared
colors/fonts and canonical table states. Floor-only geometry must not bleed into
other routes. Monetary display ticks select bounded server-calculated projection
points; never duplicate checkout arithmetic in JavaScript. Final checkout stays
authoritative. Add `test_floor_display.py` and `test-floor-display.mjs` to parity
checks. SSE expansion remains paused. The slow first-use feedback frame remains
an explicit unproven cold-start/API timing budget: Phase 4's local rendered UI
samples passed, but they do not establish production API or physical-device timing.

CSS custom properties are centralized in `frontend/src/design-tokens.css`.
The parser-time bootstrap in `frontend/index.html` owns theme resolution before
React/CSS load. `localStorage.theme` is canonical (`light` / `dark`); old
`darkMode` preferences remain a compatible fallback. Without a saved preference,
use the system theme. `html.dark` controls the tokens; `body.dark` is synchronized
only for legacy selectors. Topbar uses `useTheme` / `window.HSRTheme`, not a second
theme state/effect. Login uses the same contract. Tailwind v4 semantic utilities
are mapped with `@theme inline` in `index.css`; do not add Tailwind v3 config.
- --accent: SNOOK-derived green, explicitly approved 2026-10-08:
  dark `#00FF7F`, light `#006B3C`. Primary actions/current running state only.
  Exact tokens and live computed-font evidence: `docs/SNOOK_THEME.md`.
- Fonts: self-hosted Syne Variable for interface text, DM Mono for primary
  numbers/timers. Do not synthesize heavy monospace weights.
- The user chose to retain Syne + DM Mono after the Inter comparison
  (2026-10-12). Evidence is in `docs/presentation-polish/font-comparison/`;
  that preview is not permission to switch application fonts.
- Presentation contract: seven text sizes (12/13/14/16/20/24/32px) with matching
  leading tokens; `presentation.css` owns the shared scale but does NOT load last.
  `perceived-speed.css`, product shell, legacy presentation and
  `interaction-polish.css` follow it in `main.jsx`. Check the actual winning
  computed rule rather than adding a duplicate that a later stylesheet overrides.
  Notification stack geometry lives in the existing interaction-polish rules;
  stack containers must not transition, including under reduced motion, because
  their measured position reserves page-end scroll space. Individual toast
  entrance/exit animations remain separate. Use shared Button, Input,
  Select, Textarea and Table. The `native` Button adapter preserves existing
  DOM content and native form semantics while adding common feedback.
  The October 22 deployment brief raised the minimum from 11px to 12px;
  preserve that minimum in future normalization and browser checks.
- Lucide is the single icon source. `ui/Icon.jsx` maps legacy semantic names
  to self-hosted SVG glyphs at stroke 1.5; do not restore the external icon-font
  stylesheet. Mobile touch targets remain 44px. Approved status borders and
  saturated Live Floor fills are exceptions to generic neutral-card styling.
- --success / --warning / --danger (+ -bg variants): status meaning 
  ONLY, never decorative
- --text-primary / --text-secondary / --text-muted: content text
- --text-on-accent: text sitting ON the accent color only (dark ink on neon
  in dark mode). Neutral panels use --text-primary; danger fills use
  --text-on-danger. Never reuse the brand foreground for an arbitrary dark
  surface (added specifically to fix a recurring misuse bug — see 
  "Known anti-pattern" below)
- --surface / --surface-muted / --border: backgrounds and borders
- Full type scale, spacing scale (4/8/12/16/20/24px), and button/icon 
  size tiers also defined — check style.css :root before introducing 
  any new value
- Theme guardrail: run `npm run check:theme` inside `frontend/` before
  shipping CSS/theme work. It fails on undefined CSS custom properties
  and the recurring bad pattern where text tokens are used as fills, or
  surface/background tokens are used as text colors.
- `npm run scan:contrast` now includes login, input values/placeholders, alpha
  compositing and foreground dialogs. Gradients/images are checked using rendered
  background pixel samples. It must wait for loaded data, not accept skeletons
  as a passing page. The pilot minimum is stricter than WCAG's disabled/large-text
  exceptions: run with `CONTRAST_STRICT_PILOT=true` for 4.5:1 on all sampled text,
  including large text and disabled controls. Also run
  `node scripts/test-pilot-ui-gate.mjs after` against its isolated QA environment
  for pending login, checkout recovery, and mobile member-result overflow. A
  default-mode zero is not proof of the stricter pilot gate. See
  `docs/pilot-ui-gate/README.md`. `npm run test:theme-runtime` checks theme bootstrap,
  storage/system preference, persistence, cross-tab changes, paired-token
  contrast, mobile readability and preservation of saturated Live Floor cards.
- Text on neutral panels must not use `--text-on-brand` / `--text-on-accent`.
  Their values intentionally invert between the light/dark green action fills.
  Never lower label contrast with opacity; use the secondary/muted role instead.
  Evidence and test setup: `docs/theme-contrast-audit/README.md`.

## Shared components (use these, don't reimplement)
- MetricCard / ui-metric-card — the canonical stat card. Multiple 
  pages previously had their own local duplicate stat-card 
  implementations that silently missed dark-mode fixes applied to the 
  shared one (ReportsTab.jsx and ClubSuiteTab.jsx both had this bug, 
  both migrated to MetricCard — see git history around commit 
  b88556b). If you find another local stat-card-like component 
  anywhere, migrate it, don't leave it duplicated.
- Toast.jsx / .app-toast* — the toast/notification system. Classes 
  are namespaced with app- prefix specifically because a bare .toast 
  class collided with a third-party (Bootstrap) CSS rule and made the 
  Undo button invisible/unclickable in production while all builds and 
  lint passed. See "Known anti-pattern" below — this bug class is the 
  most important lesson from this project so far.

## KNOWN ANTI-PATTERN — read before touching CSS
This codebase has repeatedly had bugs that pass lint/build/type-check 
but are invisible until actually rendered and clicked in a browser:
1. A custom `.toast` class collided with a third-party `.toast:not(.show)` 
   rule, making an Undo button exist in the DOM but have zero visible 
   size — unclickable for real users, not just test automation.
2. Multiple components used `var(--text-primary)` (a TEXT color token) 
   as a BACKGROUND/fill value — this "worked" by coincidence in light 
   mode and produced invisible dark-on-dark text in dark mode.
3. At least 3 separate CSS blocks for the same component (a "running 
   strip" gradient, sidebar background/text, and a stat card) existed 
   as duplicate/legacy versions alongside a newer correct version — 
   dark mode fixes were applied to the new version while the old dead-
   or-still-rendering version kept the bug.
4. Legacy aliases such as `--premium-ink` and `--premium-soft-surface`
   were still used by checkout/history CSS after the final theme
   contract stopped defining them. Undefined `var(...)` declarations are
   silently dropped by CSS, so text can inherit the wrong color and
   become washed out in either theme. Keep legacy aliases mapped in the
   canonical theme contract until all old CSS is removed.

RULE: any CSS/theme change must pass `npm run check:theme` and be
verified by actually rendering it in a browser in BOTH light and dark
mode — "the build passed" is not sufficient evidence a UI change works.
If browser tooling isn't available in a session, log the item as
OPEN/unverified explicitly rather than assuming it's fine — don't mark
anything "done" on the strength of a compile pass alone.

## Current progress — see docs/interaction-design-progress.md
That file has the full checklist. Summary as of last update:

All 10 interaction-design items are CLOSED and browser-verified on branch 
`codex/interaction-design-safety-pass`, which is also contained in the 
newer routing branch `codex/client-side-routing-pass`:
- Lane A: undo toasts, micro-copy, icon consistency, and light/dark 
  theme audit are closed and browser-verified.
- Lane B: notification/toast audit, skeleton-first Cafe POS loading, 
  and keyboard navigation are closed and browser-verified.
- Lane C: inline table-rate editing, Inventory bulk actions, command 
  palette search, and Cafe POS add-to-cart optimistic behavior are 
  closed and browser/database verified where applicable.

The client-side routing project is also CLOSED on 
`codex/client-side-routing-pass`: every `App.jsx` page state now has a 
real protected browser route, sidebar navigation updates URL and active 
state, direct entry/refresh/auth guard/Cmd-K paths were verified, and a 
six-route browser Back/Forward stress test passed using the browser tab 
history APIs.

Important extra fixes found outside the original scope are recorded in 
`docs/interaction-design-progress.md`, including the toast CSS naming 
collision, theme-token misuse, duplicate/legacy CSS/component paths, 
Analytics dark-mode stat-card bug, migration to shared metric cards, 
dead/reachable component findings, and the full routing migration.

## Deployment / branch state
- Daily-use readiness phases require owner approval before merging each phase;
  this overrides the older automatic merge-on-completion rule below.
- Phase 1 reliability contract: ordinary reads share a 30-second total deadline;
  readiness shares one in-flight 75-second wake budget per tab, with 10-second
  attempts. Login waits for readiness and submits once. Never replay financial
  writes automatically. The confirmed club hours are 11 AM-2 AM IST; keep-alive
  scheduling includes opening/closing margins and remains best-effort.
- Production must have an explicit PostgreSQL DATABASE_URL, never SQLite fallback.
  Pool/connect waits are 5 seconds; transactions use SET LOCAL statement/lock/idle
  timeouts (10s/5s/15s), including with transaction-mode poolers. Prepared statements
  are disabled for psycopg pooler compatibility. Verify real deployed pooler/TLS
  settings separately: a local Postgres pass is not proof of account configuration.
- Backend parity CI pins Ubuntu 24.04 with production Python 3.11.9. Do not return
  it to ubuntu-latest without checking actions/python-versions: Ubuntu 26.04 lacks
  that exact build. A skipped soak must not produce a misleading missing-log error.
- `main` contains the interaction-design, routing, post-deploy UX,
  operational UX, and identity/polish passes through `212400d`.
- `frontend/vercel.json` defines SPA rewrites to `index.html`; after pushing
  `main`, verify the live Vercel bundle hash and deployed labels instead of
  treating a successful Git push as deployment proof.
- The Render backend remains on the Free plan. A best-effort GitHub Actions
  keep-alive and its limitations are documented in `docs/KEEP_ALIVE.md`.
- Completed branches should be merged and deployment-verified in the same
  session after their checks pass; do not leave verified work unshipped.

## Deferred / Follow-up
- Session-close controls: `docs/SESSION_CLOSE_CONTROLS.md`. The owner explicitly
  approved trusted staff editing time, including starts before record creation.
  Preserve server-side permission checks, required/derived reasons, real PIN
  verification for large time deltas, and atomic close/audit. Do not persist a
  checkout preview or bypass existing signed freeze/rounding/tax/frame rules.
  Half-hour reminders use active elapsed time, not charge-minimum rounding; their
  unique thresholds and acknowledgment live in the DB. Keep financial/customer
  data out of the general SSE invalidation channel. Session credit charging now
  has a real atomic debit ledger and outstanding balance; see SESSION_FOOD_CREDIT.md.
  Credit repayment/limits, WhatsApp,
  individual employee permissions and strict legacy-start retirement remain OPEN.
- Session identity repair: `docs/session-start-audit/README.md`. A NULL guest name
  is valid; use the shared session_identity predicate, never customer-name truthiness
  to decide occupancy. Member statistics require explicit member_id; never create
  members from guest checkout names. Bookings start by ID, not name heuristics.
  Three recorded identity migration stages have tested rollback; do not roll back
  to a name-only occupancy backend with anonymous sessions still active.
  Session Credit now requires an explicitly linked LP member and records an
  outstanding debit, never a cash Payment. Credit limits/repayments remain OPEN.
  Name-only checkout is `walk_in` plain text, never an implicit Member row.
  Migration identity_004 extends both DB constraints and refuses destructive
  rollback while walk-in session/receipt rows exist.
- Full-stack integrity audit (2026-10-11): `docs/full-stack-audit/README.md`
  records reproduced security/billing fixes, tests and deferred tickets.
  Tokens now have credential versions and per-session revocation; legacy tokens
  require a fresh login. Never allow seeded passwords on Render/production.
  Checkout freezes use a server-signed session-bound token, not trusted client
  timestamps. Food undo restores the original soft-cancelled server receipt.
  Single-venue session/booking writes use a transaction-scoped DB gate before
  reads, including empty slots; do not commit helper state early inside them.
  Before multi-tenant/multi-worker expansion, revisit that gate and the documented
  in-process SSE broker boundary. Keep the SNOOK palette/fonts unchanged.
- Functional build scope and exclusions: `docs/FUNCTIONAL_ROADMAP.md`.
  Preserve the SNOOK color/font contract. Existing single/sharing/LP describe
  payer allocation; do not confuse them with independent hourly/frame/package tariffs.
- Tariffs: `tariff_mode` defaults to hourly for existing rows/clients. Admin-only
  `/settings/tariffs` stores frame rates and fixed package catalog. Non-hourly
  price/name are locked at session start, saved on receipts and survive catalog
  edits/removal/transfer. Packages have no automatic overage; do not invent it.
  Frame sessions open the first frame at start and cannot close with an open
  frame. Frame mutation/checkout uses PostgreSQL session row locks and stale
  frame-ID checks. SSE payloads remain metadata-only. See
  `docs/tariff-billing-audit/README.md` for verification and actual screenshots.
- Session timing/pricing: new sessions preserve `started_at` and snapshot the
  peak multiplier/label. Nullable snapshots intentionally retain the old pricing
  policy for sessions already open during deployment. `start_time` is still the
  effective timer origin for old clients. See `docs/session-engine-audit/README.md`.
- Bill/transaction search is intentionally out of scope until there is 
  a real bill-detail, filter, scroll-to, or highlight destination. Do 
  not add a generic "go to Sales" result and call it bill search.
- Dead/template cleanup is complete on `codex/client-side-routing-pass`: 
  unused `Header.jsx`, `MembersTab.jsx`, `react.svg`, `vite.svg`, and 
  `public/icons.svg` were removed and build/lint still pass.

## Process rules to follow
1. Work on a dedicated branch (was codex/interaction-design-safety-pass 
   in the prior tool — confirm current branch, don't assume).
2. One item at a time. Commit each separately with a clear message.
3. Verify in an actual running browser before marking anything done — 
   see anti-pattern section above.
4. Test with clearly-labeled QA data ("QA Test [timestamp]") and 
   always confirm zero QA records left active/upcoming afterward.
5. If interrupted mid-task: check git status first, don't guess-fix 
   uncommitted work — either verify it's complete and safe to keep, or 
   revert it, but don't leave ambiguity.
6. Update docs/interaction-design-progress.md as items close.
7. This is a real production tool for a real café — prioritize not 
   breaking existing functionality over adding new features.

## Backend environment-parity gate
Render uses PostgreSQL through SQLAlchemy's `postgresql+psycopg` dialect,
while local development defaults to SQLite. SQLite-only checks do not exercise
the production DBAPI import, PostgreSQL DDL, or PostgreSQL transaction behavior.

Before merging any backend, dependency, or deployment-config change:

1. Run the `Backend production parity` workflow on the branch and require it to
   pass. Its clean GitHub runner installs only `backend/requirements.txt`, starts
   a disposable PostgreSQL 16 service, imports `main` with a production-shaped
   `DATABASE_URL`, and runs one complete soak cycle against that database.
2. Do not treat an existing developer virtualenv as dependency evidence. The
   fresh workflow install is the dependency-contract check.
3. When Docker is available locally, the same check may be run against a
   throwaway `postgres:16` container before pushing. Never point the soak test at
   production; it creates and mutates extensive QA data.
4. After deployment, verify `/health` and `/ready`, then inspect Render's last
   successfully deployed commit. A successful push is not deployment proof.

This gate was added after commit `a4ed36c` failed to start on Render because its
production dialect imported psycopg v3 while `requirements.txt` only declared
the older psycopg2 package. The previous SQLite checks could not detect that
dependency mismatch.

## Perceived Speed Guardrails

- Preserve the approved Syne + DM Mono fonts and both theme palettes. Interaction
  work changes timing and data reconciliation, not visual identity.
- Shared buttons own promise-based pending feedback and a synchronous click lock.
  Form submissions must also pass their existing `loading` state explicitly.
- Short-lived page caches are memory-only, token/role scoped, bounded to 60
  entries and 30 seconds. Never cache authentication, checkout quotes or receipts.
- A read-only checkout preview is not a mutation. Do not announce it through
  `hsr:data-changed` or refetch the floor/alerts/summary while typing a name.
- SSE remains one shared connection per tab. Domain events invalidate the
  in-flight read epoch; heartbeats do not refetch data. The server pings every
  15 seconds; a 35-second silent stream falls back and reconnects with backoff.
- Never suppress an uncorrelated SSE event as a self-echo: current events do not
  carry a client request ID. Coalesce reads, but preserve remote invalidations.
- Pending state may be optimistic; signed prices, permissions, payments and
  receipts remain server-authoritative. Keep irreversible-action confirmations.
- Evidence and repeatable checks: `docs/perceived-speed/README.md`.
