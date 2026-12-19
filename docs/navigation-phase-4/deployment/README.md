# Phase 4: Analytics verified live

Date: 19 December 2026 (IST). The Owner approved merge/deployment and explicitly
requested a stop before Phase 5. No account/login feature work was started.

## Release evidence

| Check | Observed result |
| --- | --- |
| Previous main | `55225f4f009a6bc533e058505f78736e204c9c38` |
| Backend-first stage | `22378b9755bbd6ed49d8cafb3e5822096e4d5c97`; only the approved backend code, verified healthy before releasing the frontend |
| Render stage | Auto-deploy `dep-dcjb8smk1f9s739qr0v0`, Live, 4m 36s; `render-stage.json` |
| Runtime main merge | `9449c3b096b05a127913f223aea46ecca676e1eb`; conflict-free and whole-tree identical to approved branch head `998a434115fd7d6a596b0954c87bf6efd277b199` |
| Served frontend entry | `/assets/index-CliOXKMI.js` |
| Actual served bytes | All 40 JS/CSS/font assets match the production-configured local build by SHA-256; `production-assets.json` |
| Offline worker | 3,426 bytes, SHA-256 `adc0a36affa7e3c043f62282ff26a698fcad2bdd07513221a0084e9418bc6a6e`, exact build match |
| Vercel | Successful deployment for the exact runtime merge; `vercel.json` |
| Final backend | `/health` revision exactly `9449c3b096b05a127913f223aea46ecca676e1eb`; `/ready` database ok, financial protocol 2 and recovery protocol 1; `backend-final.json` |
| Exact-merge CI | Run `50513534256`: both financial-client and Python 3.11.9/PostgreSQL parity pass, including fresh requirements install, app import, Analytics scope tests and soak |
| Backend-stage CI | Run `50512817880` passed before the full release; reviewed branch CI had already passed |
| Merged local checks | 155 frontend tests, zero failures/skips; lint, production build, theme guard and whitespace checks pass; all 65 backend Python files parse |
| Live responsive matrix | Five requested report sections x light/dark x 1440/375/414px = 30 cases; zero document overflow or placeholder values; exactly one shared date form per page; period control 44px |
| Live behavior | Date Apply, cross-section persistence, reload, old Tables report redirect, scoped counter-order history and new read-only Shifts endpoint observed working |
| Existing Owner access | Existing authenticated Owner session survives reload and deployment; Settings loads both existing credential controls, without entering or submitting anything |
| Branding | Syne Variable/Syne + DM Mono; light accent `#006b3c`, dark `#00ff7f`; all 11 font asset hashes match the previous production release; protected brand/auth files unchanged |
| Browser console | Zero errors in the captured production smoke window |
| Data boundary | No production table/order/payment/member/menu/close/credential mutation requests; no QA rows created, so no production cleanup required |

[Exact-merge CI](https://github.com/KingShivesh/hsr-bms/actions/runs/50513534256),
[Vercel deployment](https://vercel.com/kingshivesh2510/hsr-bms/4q4RMKtyswrsjRA8bT9PMvQaeGeF),
[backend-first Render deployment](https://dashboard.render.com/web/srv-d9a0b3mcjfls7391v0g0/deploys/dep-dcjb8smk1f9s739qr0v0).

## Verification boundaries

The frontend was deliberately held on the old version until the new backend's
health revision and PostgreSQL readiness were verified. The later frontend merge
does not modify that staged backend. An ancestor health SHA is accepted only after
both Git ancestry and a zero backend-source diff pass. The approved feature branch
is now an ancestor of main; it is not completed-but-unmerged work.

The first complete asset verification observed the still-live staged backend
`22378b9`, which passed those ancestry/source checks. The later final health
receipt confirms Render has also advanced to the exact runtime merge `9449c3b`.

The production browser test used **1 January 2099**, then **2 January 2099**, as
empty read-only reporting periods. The zero figures in screenshots are expected
test filters, not erased sales or fabricated QA transactions. Actual customer,
sales and credential values were not copied into these published artifacts.
After testing, the live browser was returned to Sales > Today and the original
light theme; temporary viewport overrides were reset. No storage, cookies, drafts
or saved orders were cleared. Settings was viewed only, not edited.

The initial command-line health check hit a Cloudflare 429/challenge. A normal
browser subsequently showed Render waking the free instance and then healthy
JSON; later command-line probes and the complete asset verifier returned valid
health/readiness. No certificate, browser warning or security control was bypassed.
There is no new zero-downtime or cold-start-elimination claim.

No database migration, environment/secret change, new dependency, schema change,
or credential reset is included. Credential preservation is supported by unchanged
auth/settings code, zero credential mutation requests and the surviving Owner
session. A fresh password entry and separate Staff login were not re-tested; do
not represent session continuity as having rotated or re-entered either password.

The existing seven whole-repo source-style findings and the pre-release limits
(physical devices/printing, full rendered contrast scan, browser CSV completion)
remain as documented in the [implementation report](../README.md). Production
verification intentionally does not create financial records or test a real close.
Real staff task timing and SSE expansion remain outside this release.

## Actual production screenshots

These are browser captures of the live deployment. Only the comparison sheet adds
labels/resizing; the source JPEGs are unchanged. Empty future dates keep business
data out of the report. Transient "Connecting" chrome can appear during rapid
page changes; this is not an SSE acceptance test or a new transport change.

![Live Sales, light and dark](live-sales-themes.jpg)

![Live mobile reports, light and dark](live-mobile-themes.jpg)

Raw screenshots, `live-measurements.json`, `live-flows.json`, `live-console.json`,
`production-assets.json`, `safeguards.json`, `backend-final.json`, `github-ci.json`
and local check logs accompany this receipt.

Phase 4 is shipped. **Stop before Phase 5.**
