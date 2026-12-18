# Navigation Phase 2 Deployment

Date: 18 December 2026 (IST).
Owner approved merge/deployment, preserving colors/fonts/live credentials,
then stopping before Phase 3.

## Release Evidence

| Check | Result |
| --- | --- |
| Approved branch | `codex/navigation-phase-2`, implementation `0483bbe`, receipt commit `070fe83` |
| Main runtime merge | `6b64f323f6b189916927601eccafbd0810a45827`; conflict-free; merged tree exactly matches approved branch |
| GitHub push | Main advanced from `a55d67c` to `6b64f32`; no force push |
| Local merged regression | 141 passed, 0 failed, 0 skipped |
| Other local checks | Lint, theme guard, production-configured build, diff whitespace and all 60 backend syntax files passed |
| Vercel | Successful deployment for exact runtime merge; `vercel.json` |
| Served entry | `/assets/index-CU-sXsDg.js` |
| Static files | All 37 JS/CSS/font assets match local production build by SHA-256; `production.json` |
| Offline worker | 3259 bytes; SHA-256 `bf2530997aa44e87d135e4ce41d573cfd41948104832c4e8282d83b1a05b0160`; exact match |
| Public route smoke | 38/38 old/canonical app-shell paths return HTTP 200 and the expected new entry; `public-routes.json` |
| Backend | Health ok; database ok; financial protocol 2; order recovery protocol 1 |
| Ancestry | Served backend revision `0afab63` is an ancestor with byte-identical backend source; no backend release/migration needed |
| Preservation | Backend, palette/type sources, canonical table-state palette, realtime transport and lockfile unchanged |
| Fonts | All 11 served font files SHA-256-identical to Phase 1; `fonts.json` |
| Exact-merge CI | Run `50303789000` successful; financial-client and fresh PostgreSQL parity jobs both successful |

[Exact-merge CI](https://github.com/KingShivesh/hsr-bms/actions/runs/50303789000)
and [Vercel deployment](https://vercel.com/kingshivesh2510/hsr-bms/23Pp9ZxYf72xTh1nW9tB9HGEDbAZ)
identify the same runtime merge. `merged-checks.json`, `ci.json` and
`ci-jobs.json` retain the detailed receipts.

The worker's generated precache manifest changed because the compiled asset
names/count changed. Worker source, route whitelist logic, API exclusions and
activation policy are unchanged. Only public app-shell/static resources are
cached; no credentials or business/API responses are cached.

One GitHub status response was stale (pending after a successful deployment).
It was not used as final evidence. Cache-bypassed status and both completed CI
jobs agree with the final live-byte comparison.

## Production Safety And Limits

Verification used unauthenticated GETs for static files, app-shell URLs,
`/health` and `/ready`, plus public GitHub status APIs. No page scripts were
executed and no production login, credential, session, booking, queue, order,
payment or other business mutation was performed. Live credentials are
unchanged. No production QA records were created, so none required cleanup.

Both-theme responsive views, permissions and operational actions were tested
on disposable local data before approval: 36 layout cases and 11 workflow
scenarios. See the [review report](../README.md). They are not represented as
new authenticated production UI tests. No physical-device or full rendered
contrast scan is claimed; the seven previously documented source-style
findings remain unchanged. No continuous zero-downtime claim is made.

## Stop

Phase 2 is merged and verified live. STOP before Phase 3 (menu photos).
SSE expansion and account/credential changes remain outside this release.
Existing counter tabs may retain the old shell until closed/reopened when
idle. Do not clear storage or discard unresolved orders to update the UI;
this release does not force-refresh an active sale.
