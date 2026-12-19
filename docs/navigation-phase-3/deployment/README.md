# Phase 3: Verified Live Menu Photos

Date: 19 December 2026 (IST).
Owner approved the 31-image set, merge, deployment and production assignment;
also confirmed the club idle and a current backup ready. Stop before Phase 4.

## Shipped

| Check | Observed result |
| --- | --- |
| Backend-first main merge | `bc5675116a8c0fdf194ca07095eb6affb7d1fde9` |
| Complete runtime merge | `a4a65bfe761543ae091e723b590df9b5ee6e08a5`; conflict-free; tree identical to approved Phase 3 branch |
| Backend rollout | Render auto-deploy `dep-dcj533uk1f9s739ju220`, 5m 28s, Live; direct health/readiness checked before frontend push |
| Final backend | Health revision exactly `a4a65bfe761543ae091e723b590df9b5ee6e08a5`; `backend-final.json` |
| Vercel | Successful exact-runtime-merge deployment; `vercel.json` |
| Served entry | `/assets/index-CVB7lKSB.js` |
| Asset verification | All 39 JS/CSS/font assets and the 3324-byte offline worker match the local production build by SHA-256; commit ancestry and backend source identity pass |
| Exact-merge CI | Run `50472947007`: financial-client and Python 3.11.9/PostgreSQL parity both successful |
| Local frontend checks | 144 tests pass; realtime-manager regression also passes; lint, build and theme guard pass |
| Local backend syntax | All 63 backend Python files parse |
| Photo suite rerun | SQLite: 9 pass, 1 PostgreSQL-only RLS check skipped; PostgreSQL photo/RLS coverage passes in CI |
| Live catalog | 34 items; all 31 reviewed food/drink names and categories match exactly |
| Production photo assignment | 31 uploads, 31 distinct photo IDs; every stored WebP fetched, decoded, bounded and compared with its approved candidate |
| Stored image payload | 315,538 bytes total; no new object-storage bucket or public image access |
| Menu preservation | Full non-photo menu fingerprint identical before/after: `2305a2395f576594819e0274112a4e41e5fcb674218f98e154c9267685b5d705` |
| Live responsive check | Both themes at 1440, 375 and 414px; 6/6 no page overflow; live images render; raw captures and `live-measurements.json` retained |
| Brand preservation | Live computed font remains Syne Variable/Syne; palette tokens, font lockfile and auth sources unchanged from pre-release main |
| Local QA cleanup | 0 local business rows remain; local QA settings retained |

[Exact-merge CI](https://github.com/KingShivesh/hsr-bms/actions/runs/50472947007),
[Vercel release](https://vercel.com/kingshivesh2510/hsr-bms/2wAgNarkTk9oQBQP4HyGdbGJAdWz),
[backend-first Render deploy](https://dashboard.render.com/web/srv-d9a0b3mcjfls7391v0g0/deploys/dep-dcj533uk1f9s739ju220).

## Production Write Boundary

`apply_approved_photos.py` first ran in read-only planning mode, then once with
`--apply`. Only the authenticated photo endpoint received production writes:
31 `PUT /settings/menu/{id}/photo` calls, each expecting no existing photo.
Normal photo audit entries were created by that endpoint. No production QA
menu items, orders, sessions, reservations, payments or people were created.
No credential-change endpoint was called. Owner login succeeded unchanged.
The menu fingerprint covers every field except `photo_id`, including stable
IDs, names, categories, prices, availability and low-stock flags, for all 34
items. Other business tables were not independently snapshotted or inspected.

The existing live-only entries **Water Bottle 0.5L** and **Water Bottle 1L**
were not in the approved image set, so remain without photos. Cigarettes is
intentionally excluded. The 31-image claim does not mean all 34 live entries
have photographs. The images are approved AI-generated representatives, not
actual HSR dish photography. `photo-plan.json` and `photo-assignment.json`
record the exact mappings and successful image-verification results.

`production-assets.json` describes only the read-only deployment verifier;
its zero-mutation counter does not include the separately recorded, approved
photo-assignment run. Credentials/tokens are never written to these receipts.
The local Python installation needed its installed trusted certifi CA bundle
via `SSL_CERT_FILE`; certificate verification was never disabled.

## Evidence And Limits

![Actual live menu: light/dark and desktop/mobile](live-menu-proof.jpg)

The original pre-release before/after screenshots and local workflow evidence
remain in [the Phase 3 implementation report](../README.md). The image above
uses actual production captures, not a painted mockup; only panel labels,
resizing and arrangement are added. Mobile scrolled captures expose the food
images inside the existing ordering scroller. The initial 375px viewport is
vertically tight, with little menu visible above the existing checkout bar;
no additional layout redesign was included in this photo rollout.

Manual mobile selection/save was reported complete by the user. The automated
file-picker continuation still failed, and that manual result was not
independently captured. Browser/API replacement coverage passed separately;
do not represent it as a new physical-phone picker test. No physical-device
test, full rendered contrast scan, quota/headroom inspection, zero-downtime
guarantee or production financial mutation test is claimed.

Phase 3 is shipped. SSE expansion, water-bottle image selection and Phase 4
remain outside this completed rollout.
