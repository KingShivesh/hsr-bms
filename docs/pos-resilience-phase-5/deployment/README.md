# POS Phase 5 Deployment

Date: 16 December 2026, IST. The owner approved merging/deploying Phase 5 and
required stopping before Phase 6. Before the UI switch, the owner confirmed
there were no unconfirmed Phase 4 sends and counter tabs could close/reopen.
There is no schema or dependency change in this release.

| Gate | Evidence |
| --- | --- |
| Approved source | `31b9de00974a08eeb6e33f65f244fcb55d894c8e`; runtime `83d863a`, final test tooling `4b922d3` |
| Backend first | `5cee6bafbeb511921231abfa62ce05939d04e739`; entire backend matches approved source; frontend, workflow and deploy config remain Phase 4 |
| Backend checks | `ci-backend-stage.json`: both jobs passed; the staging workflow runs the existing 175 backend / 55 frontend tests. Separately, all nine new recovery tests passed on fresh local PostgreSQL (`backend-stage-recovery.log`) |
| Backend live | `backend-stage.json`: two consecutive new-revision observations, database ok, financial protocol 2, recovery protocol 1; both new paths return HEAD 405 with Allow POST; old UI still served. Verified **12:25:16 IST** |
| Application merge | `0afab6313e8ee46f46688618ac5b4beb8121b66f`; conflict-free; entire tree identical to approved `31b9de0` before deployment evidence |
| Merge checks | `merged-checks.json`: lint, theme guard, 74 frontend tests, production build, Python compile and fresh-requirements PostgreSQL import passed |
| Independent merge CI | `ci-app-merge.json`: both jobs passed before promotion to main. `ci-app-test-output.json` confirms **184 backend tests + 87-request PostgreSQL soak PASS** |
| Served frontend | `production.json`: `/assets/index-CN1_ZanS.js`; all **39 JS/CSS/font assets plus `counter-sw.js`** match the production-configured build by SHA-256. Early theme bootstrap present; verified **12:27:14 IST** |
| Backend compatibility | Served `5cee6ba` is an ancestor of the application merge with byte-identical backend source. Readiness reports database ok, financial protocol 2 and recovery protocol 1 |
| Vercel | `vercel-status.json`: successful deployment for exact application merge |
| Fresh browser | `live-browser.json`: six separate unauthenticated contexts, both themes at 1440/375/414px; worker installed/controlled; offline reload succeeds; zero overflow, application errors or write attempts |
| Final main CI | `ci-main.json`: financial-client and postgres-parity passed separately for exact deployed merge `0afab63` |

[Backend staging CI](https://github.com/KingShivesh/hsr-bms/actions/runs/49737673864)
and [application merge CI](https://github.com/KingShivesh/hsr-bms/actions/runs/49738257875)
were required before their respective main promotions. The backend-only stage
intentionally retains the previous workflow because the new frontend modules
are not present yet; its additional nine recovery tests were run locally, not
misrepresented as part of that older CI suite. The full application workflow
includes those new backend and frontend tests.
The independent [main run](https://github.com/KingShivesh/hsr-bms/actions/runs/49739107685)
also passed after application promotion.

## Browser And Preservation

Each fresh context installed the actual live worker and held exactly one
`hsr-counter-shell-*` cache containing **40** resources: `/index.html` plus the
39 immutable build assets. The cached HTML references the new entry bundle.
There are no API responses, tokens or business records in Cache Storage.
After the browser was placed offline, `/login` reloaded with rendered form,
fonts and the selected theme. This proves a previously installed public shell
can boot offline, not that first-ever offline login works.

![Offline mobile dark login](offline-dark-375.png)

[Offline mobile light](offline-light-375.png) |
[Offline desktop light](offline-light-1440.png) |
[Offline desktop dark](offline-dark-1440.png)

All six shared color/type source files and all 11 approved Syne/DM Mono font
assets remain unchanged from Phase 4. SSE expansion remains paused. The
approved local both-theme/mobile order-recovery, lost-response, two-tab,
price-conflict and storage-failure evidence covers the identical deployed
source tree: [Phase 5 report](../README.md). No new product changes were made
during rollout.

Production verification used public static requests, `/health`, `/ready` and
HEAD route probes only. The six fresh contexts were unauthenticated and
blocked writes. **Zero production account/session/menu/order/payment records
were created or modified**, so there is no production QA residue to remove.
The disposable local release-check PostgreSQL container was stopped/removed;
existing review servers, databases and other worktrees were left untouched.

## Observations / Limits

- Before any production push, both public backend preflight requests timed out
  at 30 seconds. Subsequent backend observations returned healthy old and then
  new revisions. These samples do not establish an outage duration, confirmed
  cold start or continuous zero downtime.
- A local import and recovery test initially overlapped while initializing the
  same disposable PostgreSQL schema. The import hit a duplicate catalog object;
  the nine tests passed. The standalone sequential import passed afterward.
  Both logs are retained. This was local test setup, not a production incident.
- GitHub CI uses fresh Python 3.11.9/PostgreSQL 16. The additional fresh local
  venv check uses Python 3.13; it does not replace production-version CI.
- Existing unrelated malformed Git refs prevent normal fetch. Remote heads were
  checked directly against available commits. No force push, ref repair or
  changes to the user's other working copies were made.
- The production browser check deliberately did not authenticate or replay an
  order. Live financial mutations, authenticated recovery and API timing were
  not retested on real production records. Their behavioral evidence is local
  QA plus the PostgreSQL suite on byte-identical deployed code.
- No physical phone, mobile OS termination, power loss, storage eviction,
  actual bank transfer, printer or WhatsApp delivery was verified.

## Stop / Rollback

**POS Phase 5 is shipped. STOP before Phase 6.** Staff timing/tuning has not
started and requires the owner's next instruction.

Old counter tabs must close/reopen to pick up this release. Subsequent worker
updates also wait for old tabs to close; there is no forced refresh during a
sale. Unsynced data can be lost by clearing site storage, browser eviction or
device loss. Native warnings cannot guarantee protection from OS termination.

If rollback is needed, retain compatible guarded backend endpoints and all
receipt records until pending outboxes are resolved. Do not clear site storage,
drop data or re-enter unknown sends as fresh orders. Plain drafts are unbilled;
queued Cash/UPI/Card requests require staff acknowledgement and only become
confirmed after a valid server receipt. Checkout is not queued offline.
