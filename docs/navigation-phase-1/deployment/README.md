# Phase 1 Deployment Receipt

Date: 18 December 2026 (IST).
Owner instruction: merge/deploy the approved navigation, verify production,
preserve colors/fonts/live credentials, then STOP before Phase 2.

## Release

| Item | Evidence |
| --- | --- |
| Approved implementation | `a7bad2c579f52d0f3ac95459294c84df93628993` |
| Initial conflict-free main merge | `5b6fac572ab0aea4788c8fc9248b9329c59d5506`; entire source tree matched approved branch |
| Offline compatibility correction | `d8026cd`; new route whitelist derived from the shared navigation config, not another manually maintained list |
| Final runtime merge | `9b4c90d328a1d5542c2058c27bbbef26edb2d4f4`; conflict-free and pushed to main |
| Local final regressions | 134 passed, 0 failed, including 20 navigation and 39 offline-worker checks |
| Local other gates | Lint, production-configured build, theme guard and whitespace check passed; all 60 backend Python files compiled without app imports or database access |
| Production frontend | `/assets/index-CsKoNawb.js`; all 39 JS/CSS/font assets match by SHA-256 (`production.json`) |
| Production worker | `/counter-sw.js`, 3328 bytes, SHA-256 `ba490a4b6467b2c3d89b122ba369499c24750581e4a283620b2865980316d192`; byte match |
| Vercel | Successful deployment for exact final runtime merge (`vercel.json`) |
| Public route smoke | 38/38 old/canonical URLs return the expected new app shell (`public-routes.json`) |
| Production backend | Health ok, database ok, financial protocol 2, recovery protocol 1 |
| Backend ancestry | Served `0afab63` is an ancestor with byte-identical backend source; no backend release or migration is required |
| Preservation | Backend, palette/type source files and dependency lockfile unchanged from pre-release `ad9be9c`; all 11 approved font files match production |
| CI | Exact runtime run `50289302802` completed successfully: frontend financial-client and fresh PostgreSQL parity jobs passed (`ci.json`, `ci-jobs.json`) |

The exact runtime [CI run](https://github.com/KingShivesh/hsr-bms/actions/runs/50289302802)
and [Vercel deployment](https://vercel.com/kingshivesh2510/hsr-bms/H1K8sAhwpCR8vVyS6pg2sdVzQDj5)
identify the same final merge.

## Narrow Compatibility Correction

During rollout inspection, the service worker was found to recognize only the
old route names. The initial UI merge could navigate normally online, but a
new grouped URL would not enter its existing offline shell recovery path.
The correction was isolated, tested, committed and merged as Phase 1 work.
It adds the new routes while retaining old paths, query strings and anchors.
It does not change authentication, API endpoints, caching scope or branding.
The worker still caches only public HTML and static assets, never API results
or credentials. Tests confirm API, unknown, cross-origin and mutation requests
are not intercepted. Navigation/worker checks now run in CI.

The approved UI itself is unchanged by this correction, so the prior both-theme
50-case responsive and 48-case secondary-workspace evidence still applies.

## What Was And Was Not Tested Live

Production verification used unauthenticated GETs for static assets, app-shell
routes, `/health` and `/ready`, plus public deployment/CI status APIs.
No page scripts were executed by the route smoke test. No production login,
credential update, account creation, order, session, payment or other business
write was performed. There is no production QA residue from this release.
Authenticated navigation, permissions and flows were verified locally on
disposable data in the approved report, not retested on the live club records.
No physical phone, real offline Wi-Fi interruption, bank transfer or printer
was tested during this rollout. No continuous zero-downtime claim is made.

An asset comparison made while Vercel was still pending correctly failed:
production was serving the previous build. It was not counted as deployment
proof. The final full comparison passed after Vercel reported success.
Normal Git fetch was blocked by an existing unrelated malformed local ref.
GitHub main was checked directly and matched the available pre-release commit;
no malformed refs were changed. Only an already-missing temporary worktree's
stale registration was pruned. Other worktrees and unfinished changes were
left untouched. No force push was used.

Existing source-style gate findings, dependency advisories and incomplete
full pixel-contrast/physical-device checks remain as disclosed in the approved
[review report](../README.md); this release does not mark them resolved.

## Stop And Existing Tabs

STOP before Phase 2. No Floor cleanup, photos, reporting redesign or account
security implementation is authorized by this deployment instruction.
The Owner-manages-both-logins decision remains recorded for Phase 5 only.

Existing counter tabs may retain the previous shell until closed/reopened
when idle. The worker does not force-refresh an active sale. Do not clear
browser storage or discard an unresolved order just to pick up navigation.
