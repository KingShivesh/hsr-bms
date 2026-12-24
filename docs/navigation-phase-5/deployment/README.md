# Phase 5: Account / Login verified live

24 December 2026 (IST). Owner approved merge/deployment after reporting both
disposable QA saves successful and remaining signed in. Idle club and current
backup were separately confirmed. Stop before Navigation Phase 6.

## Deployment

| Check | Actual result |
| --- | --- |
| Previous main | `dc45f80a216c1b7b9765f429059c801cb25913ca` |
| Backend-first main stage | `025e652dd9b778b30037da5699176a470f2e9e72`; approved backend/security table and recovery guide only |
| Stage Render deployment | `dep-dcml2eui0phs73eavg0g`, Live, 4m 56s; [provider receipt](render-stage.json) |
| Stage gate | Exact new health revision, DB readiness ok, unauthenticated `/auth/logins` 401 and passing fresh PostgreSQL CI before UI push |
| Runtime merge | `e93a7867f8e3d0f38e433eb5b9847cfc4f10f815`, conflict-free and whole-tree identical to approved head `1e2ba50e6b111d0c94ce50843b72cb835ea52ccb` |
| Served entry | `/assets/index-ByXnl7ef.js`, previously `/assets/index-CliOXKMI.js` |
| Actual asset bytes | All 39 JS/CSS/font assets match the production-configured build by SHA-256; [full asset proof](production-assets.json) |
| Offline worker | 3,400 bytes; SHA-256 `728fe104587cffc0176beb63855270081859154bd79d6e358960c77dd1a84e17`, exact build match |
| Fonts/branding | All 11 font hashes unchanged from Phase 4; Syne + DM Mono and approved color/token sources unchanged |
| Vercel | Successful deployment for exact runtime merge, `68B19azUhQBHX2E8qiFuHiAYpswz`; [CI/hosting receipt](github-ci.json) |
| Final Render deployment | `dep-dcml56e0tbcc73dlb3og`, Live, 4m 51s; [provider receipt](render-final.json) |
| Final backend | `/health` exactly `e93a786`; `/ready` database ok, financial protocol 2 / recovery protocol 1; [readiness proof](backend-final-ready.json) |
| Exact-merge CI | [51632077449](https://github.com/KingShivesh/hsr-bms/actions/runs/51632077449), frontend and fresh Python 3.11.9/PostgreSQL parity pass, including login controls and soak |
| Stage CI | [51631133974](https://github.com/KingShivesh/hsr-bms/actions/runs/51631133974), both jobs pass |
| Merged local checks | 161 frontend tests, lint, production build, theme guard, whitespace; all 68 backend Python files parse |

The new frontend was held until the backend stage was healthy and its CI passed.
The staged backend and final merge have identical backend source. All approved
feature commits are ancestors of main. Later documentation-only commits do not
change that tested runtime. See [preservation checks](safeguards.json).

## Live Verification

- The existing Owner login succeeded normally. Reload retained the authenticated
  Owner and displayed Account / Login. Neither the Owner password nor login ID
  was changed. Owner sees both Change buttons and both correct four-field forms.
- [Existing Staff sign-in](staff-auth-smoke.json) returned 200, `/auth/me` 200
  with Staff role, and Owner-only login metadata 403. No password, token, hash,
  login ID or customer data was written into that receipt.
- [18 live cases](live-measurements.json): Account section + Owner/Staff editors
  x light/dark x 1440/375/414px. Zero page-width overflow, minimum actionable
  target 44px; all password/ID fields empty. Editors were opened and Cancelled,
  never saved. Original light theme and default viewport were restored.
- [Console receipt](live-console.json): zero errors in this recorded Settings
  smoke tab, not a claim about every user/browser. A rapid-resize screenshot
  caught a transient frame; final private desktop captures were retaken after
  layout settled. [Settled framing](settled-desktop.json): sidebar ends at x=288,
  content starts x=312, no page overflow. No layout code was changed for this.
- Private live screenshots are retained locally under
  `/private/tmp/hsr-navigation-phase5-private-live/`, not committed because they
  show live account identifiers. Final captures are
  `account-light-1280-settled.jpg` and `account-dark-1280-settled.jpg`.
  Publicly committed before/after media uses only disposable QA identities in
  the [implementation report](../README.md).
- No production table, order, payment, member, menu, closing, credential-change
  or recovery mutation was submitted. Only normal sign-in and read-only
  Settings/assets/readiness checks were performed. No QA production records were
  created, and none require deletion. Passwords/tokens were not saved in receipts.

## Boundaries

This release adds only the `login_change_guard` security table; its counts and
timestamps do not rewrite existing credentials or financial records. Existing
passwords remain accepted; the stronger policy applies to future changes.
PostgreSQL RLS/rotation/concurrency/rollback are tested on disposable Postgres;
no privileged production DB query or live credential rotation was used to test
them. Do not revert to unsecured old credential handlers; retain the guard table
on a frontend rollback. See [recovery guidance](../../ACCOUNT_RECOVERY.md).

The Owner-reported QA browser saves are acceptance evidence, not an independently
captured browser replay: the original tab was unavailable and the retained local
fixture did not corroborate those writes. Automated raw-client rotation, session
invalidation and rollback tests passed separately; production testing deliberately
did not repeat a credential change. Physical-device/password-manager behavior,
full rendered contrast scanning, actual staff timing and full session/navigation
regression remain outside this deploy check. The existing seven source-style
guard findings and main-bundle-size warning are unchanged as documented earlier.

Observed public health samples stayed healthy during the rollouts, but these
are periodic samples, not a continuous zero-downtime proof. The initial asset
proof accepted the live backend stage only after ancestry and exact backend-
source equality checks; the final receipt confirms the exact runtime SHA.

**Phase 5 is shipped. Stop before Phase 6. SSE expansion remains paused.**
