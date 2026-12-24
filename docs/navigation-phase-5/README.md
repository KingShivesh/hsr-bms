# Navigation Phase 5: Account / Login

Status: Owner approved Phase 5 merge/deployment on 24 December 2026 (IST),
after reporting both QA saves successful and the Owner remaining signed in.
The Owner also confirmed an idle club and current backup. **Merged and verified
live:** backend-first `025e652`, runtime merge `e93a786`. See the
[deployment receipt](deployment/README.md). Base main was
`dc45f80a216c1b7b9765f429059c801cb25913ca`. Pre-release testing was isolated;
approved production verification used normal sign-in and read-only checks, not
credential or business changes. Existing live credentials are unchanged.

## What changed

- Club > Settings > Account / Login shows the actual Owner and Staff login IDs
  and one Change button per role. The old forms are replaced by a link here;
  Team and the profile menu point to the same home. Club account details remain.
- Both editors require the current **Owner** password, optional new login ID,
  new password and confirmation. They use existing shared fields/buttons/modal,
  visibility toggle, inline validation, pending/disabled state and success/error
  feedback. There is no parallel Staff self-service permission.
- Server authorization, ID syntax/case-insensitive cross-role uniqueness,
  passphrase rules, confirmation, expected-version conflict protection and
  hashing apply to both existing mutation URLs. Old unconfirmed payloads fail
  closed. Validation responses never echo submitted passwords.
- Five wrong confirmations within 15 minutes lock both editors for 10 minutes.
  A dedicated bounded security row survives process restart and audit pruning.
  It stores counts/timestamps only; PostgreSQL RLS has no public policies.
- The target role's old tokens stop working. Owner self-change returns a new
  JWT for the initiating browser; Staff change leaves Owner sessions intact.
  An in-memory handoff defers stale API/stream expiry callbacks until the result
  is applied. This is an auth-race fix, not an SSE rollout; no topics/polls added.
- Writes are not retried automatically. Version checks reject duplicates/stale
  editors. Validation/pre-commit failures roll back ID/hash/version/audit. A lost
  commit acknowledgement is reported as unconfirmed, not falsely called rollback.
- Staff edits/renames require an affected-device order acknowledgement. Owner
  rename is blocked with local pending recovery orders; remote queues cannot be
  inspected. Existing drafts are not silently migrated to another login ID.
- [Trusted-server recovery](../ACCOUNT_RECOVERY.md) uses hidden prompts, the
  existing hashes, target-only session invalidation and business-setting
  invariance checks. No reset link, seeded default or password-returning endpoint.

Main files: `backend/login_controls.py`, `routers/auth.py`, `models.py`,
`main.py`, `recover_logins.py`, `test_login_controls.py`; frontend
`features/account/*`, `auth/sessionTransition.js`, API session handoff,
`App.jsx`, Settings/profile links; parity workflow and focused client tests.

Colors/fonts, canonical table states, requirements and dependency lockfiles
are byte-for-byte unchanged from base. The only new CSS uses existing semantic
tokens plus 44px control geometry. Syne + DM Mono remain approved fonts.

## Before / after screenshots

Actual local browser pixels with disposable QA logins, not production or mockups.
Before viewport captures show the long Operations page with login controls below
the fold; after shows their single Settings home. The full original Settings
captures include those old inline forms: [light](evidence/before-settings-light-1440-full.jpg)
and [dark](evidence/before-settings-dark-1440-full.jpg). The new editor screenshots
deliberately contain no entered new credentials.

| Theme | Before: Operations opening viewport | After: Account / Login |
| --- | --- | --- |
| Light, 1440px | ![Before light](evidence/before-logins-light-1440.jpg) | ![After light](evidence/after-account-light-1440.jpg) |
| Dark, 1440px | ![Before dark](evidence/before-logins-dark-1440.jpg) | ![After dark](evidence/after-account-dark-1440.jpg) |
| Light, 375px | ![Before mobile light](evidence/before-logins-light-375.jpg) | ![After mobile light](evidence/after-account-light-375.jpg) |
| Dark, 375px | ![Before mobile dark](evidence/before-logins-dark-375.jpg) | ![After mobile dark](evidence/after-account-dark-375.jpg) |

| Editors | Light | Dark |
| --- | --- | --- |
| Owner, desktop | ![Owner light](evidence/after-owner-light-1440.jpg) | ![Owner dark](evidence/after-owner-dark-1440.jpg) |
| Staff, 375px | ![Staff mobile light](evidence/after-staff-light-375.jpg) | ![Staff mobile dark](evidence/after-staff-dark-375.jpg) |

## Measured UI checks

- [18-case measurements](evidence/measurements.json): section + both editors x
  light/dark x 1440/375/414px. Zero horizontal page overflow. Buttons/fields and
  the clickable acknowledgement label are at least 44px; the native checkbox
  glyph sits inside that larger label. Modal remains within the viewport;
  its body scrolls while the footer stays reachable.
- A 36px-wide modal close button was found and fixed locally to 44px. The
  show-password icon was aligned inline with its label. No shared modal or
  application-wide layout/token change was needed.
- 239 visible-text/placeholder computed-style samples across those states:
  **zero below 4.5:1**, minimum 5.48:1 light / 5.63:1 dark. All sampled surfaces
  reported no gradients. This is read-only RGB/opacity compositing, not the
  whole-app `npm run scan:contrast` pixel scanner; that full scanner was not run.
- Separate [375px inline validation checks](evidence/error-contrast.json) pass:
  error contrast is 8.03:1 light / 10.04:1 dark, with the current-password field
  focused. [Light](evidence/after-empty-error-light-375.jpg) and
  [dark](evidence/after-empty-error-dark-375.jpg) screenshots contain empty fields.
- Empty Save shows the specific current-password error and focuses that field.
  Empty-field Show/Hide, Cancel, Escape, keyboard acknowledgement and mobile
  pointer acknowledgement were exercised. No credential POST was submitted
  through the browser. See [flow log](evidence/ui-flows.json) and
  [empty-form screenshot](evidence/after-empty-error-dark-414.jpg).
  The [mobile interaction receipt](evidence/mobile-flow-results.json) records
  focus, checkbox pointer/keyboard operation and Escape dismissal.
- [Staff boundary](evidence/staff-boundary.json): an origin-isolated existing QA
  Staff session visiting the Account URL redirects to Floor, with zero login
  controls. Server metadata/mutations also reject Staff with 403.
- API stopped locally: explicit [error + Retry](evidence/load-error-dark.jpg),
  not a blank section. Restarting that same API and clicking Retry restored
  enabled controls; see [recovery result](evidence/retry-recovered.json).

Structural action counts, excluding typing/field focus/scroll gestures, not
staff-timed research: old inline form needed 1 Save after a long Settings scroll,
and Owner was then forced to sign in again. New Account home needs Change + Save
(2), plus an explicit acknowledgement for Staff/renames (3). From Operations,
add one Account / Login tab click. The extra confirmation is intentional
security, not a claim of fewer taps. Floor/ordering/checkout paths are untouched.
No staff task timings or production latency improvements are claimed.

## Automated checks

- **101 PostgreSQL tests passed**, zero skips/failures, on an isolated loopback
  PostgreSQL 16 database: login controls, full stack, money integrity, ordering,
  checkout, order recovery and product-shell tests. [Actual output](evidence/hsr-phase5-postgres-tests.log).
  Covers wrong current password, collision/weak/mismatch/redaction, persistent
  lockout, role-only invalidation, replacement JWT, sequential and concurrent
  duplicates, RLS, failed commit/token creation and safe trusted recovery.
  Business tables and all non-auth Settings fields remain equal in rotation tests.
- **161 frontend tests passed**, zero failures/skips: six new form/session-handoff
  cases plus existing route, floor, request, cart/photo, reporting, checkout and
  recovery coverage. [Actual output](evidence/hsr-phase5-frontend-tests.log).
- Existing [shared manager regression](evidence/hsr-phase5-manager-tests.log)
  passes: max one stream, forced-503 fallback, reconnect and subscriber cleanup.
  This does not claim a new production SSE rollout.
- [Lint](evidence/hsr-phase5-lint.log), [build](evidence/hsr-phase5-build.log),
  [theme guard](evidence/hsr-phase5-theme.log) and whitespace checks passed.
  Existing build warning: main chunk exceeds 500kB.
- Whole-repo source guard remains red on **seven unchanged existing findings**:
  three spacing literals in ordering CSS and four print-only colors in checkout
  CSS. [Source inventory](evidence/source-contract.json); no new raw controls,
  component colors, type literals or icon fallbacks. Those files are unchanged.
- Local backend tests use Python 3.13. Exact-version parity comes from
  [GitHub CI 51624561790](https://github.com/KingShivesh/hsr-bms/actions/runs/51624561790),
  **passed for final runtime `227c180`**: frontend checks plus a fresh requirements
  install, Python 3.11.9 production-shaped app import, PostgreSQL regressions
  including login controls and the Postgres soak. See the
  [per-step receipt](evidence/github-ci.json). Subsequent commits are evidence/docs
  only; no main merge or deployment is implied by this passing review run.

Implementation commit: `abbb63d492413f172903c535f05504e0ffae7c51`.
Final runtime candidate: `227c180f5398d58befb0df6936c28522a8e6f7da` adds
focusable server-error feedback so long mobile forms do not fail silently.
Actual failed-save browser focus remains part of the manual checkpoint below.

## Limits / release risks

- **Manual browser saves were reported successful by the Owner on 24 December.**
  Both QA changes worked and the Owner remained signed in. Browser automation
  did not enter any new credential. The original tab was no longer available
  for an independent post-save screenshot; the retained SQLite fixture still
  has version-zero logins and cannot corroborate the reported saves. Treat this
  as user-confirmed acceptance, not an independently recorded browser replay.
  Successful rotations,
  new/old login checks, hashes, session versions and rollback were verified via
  raw clients against disposable databases. Browser form and pure handoff tests
  do not establish a complete browser-to-server rotation or cross-tab handoff.
- Mobile means browser viewports, not physical iOS/Android/password managers.
  A blocked browser token store or network loss at commit can require sign-in
  with the intended new details. General silent token refresh is not built.
- One additive `login_change_guard` table is a schema change. This rollout had
  idle-club/current-backup confirmation and verified backend-first deployment;
  retain those checkpoints for future releases.
  Never roll back to unsecured old credential handlers. Stale frontend forms
  will fail closed until refreshed. See the recovery guide for exact boundaries.
- Implementation tests did not use production. After approval, both unchanged
  live logins were verified, Staff access to Owner metadata returned 403, and
  both production editors were opened/cancelled across themes and viewports.
  No credential or business mutations were submitted and no production QA rows
  were created, so no production cleanup is required. See the deployment receipt.
  The local disposable SQLite fixture is retained; the preview servers can stop.
  The named throwaway PostgreSQL container `hsr-phase5-login-qa` was removed
  after its successful suite. The browser fixture's role versions remain zero;
  no rotation was performed against that separate local preview database.
- Phase 6 full navigation/session verification has not started. Phase 5 approval
  is not permission to rotate live logins or resume SSE expansion.

## Completed approval checkpoint

The Owner confirmed both local QA changes worked, including staying signed in
after the Owner change, then explicitly approved merging/deploying Phase 5 only
and stopping before Phase 6. Idle club and current backup were separately
confirmed. That rollout is complete and recorded separately. Stop before Phase 6.
