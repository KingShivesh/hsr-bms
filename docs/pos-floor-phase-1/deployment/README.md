# POS Phase 1 Deployment

Owner approval: merge/deploy Phase 1, then stop before Phase 2.
Date: 13 December 2026. No production business records were created or modified.

| Stage | Commit / Evidence |
| --- | --- |
| Backend first | `27099517887d196d0a3c1777fe3ad7cdcabdf847`; two consecutive healthy samples with database ready and financial protocol 2 |
| Reviewed branch merged | `5ba4334262402d5a048629bb430af99f7cef15ca`; automatic merge, no conflicts; entire tree identical to reviewed `7819d30` before the merge commit |
| Production frontend | `/assets/index-g58AJEtS.js`; all 35 JS/CSS/font assets matched the local production-configured build by SHA-256 |
| Backend ancestry | Live `2709951` is an ancestor of the merge; `git diff` across backend files is empty |
| Production verification | 20:36:30 IST; health and readiness 200, database `ok`, financial protocol 2 |

[Production receipt](production.json) records each asset hash and commit checks.
[Backend timeline](backend-stage.json) records 20 read-only health/readiness
observations, all 200: the previous healthy revision stayed visible until the new
stage was observed. These interval samples are not continuous uptime monitoring.
[Backend-stage CI](ci-backend-stage.json) passed both jobs. Final merged-release
[CI receipt](ci-main.json) also passed both jobs, including the fresh requirements
install, production import, all backend regression steps and the soak cycle.
[Exact main-branch workflow run](https://github.com/KingShivesh/hsr-bms/actions/runs/49125411170).

Final merged files passed lint, production build, 30 frontend unit tests, the
theme guard and backend Python syntax checks. The reviewed branch had already
passed all 147 backend tests and the full strict contrast gate (21 routes, both
themes, zero violations). The main CI independently passed the fresh Postgres gate.

The production build used a separate output directory so the local review server
was never repointed at production. Deployment verification used public read-only
health/readiness and asset requests, not authenticated transactions. Production
session creation, food ordering, payment, printer and physical-device tests were
not performed. The prior local flow/mobile evidence remains in the parent report.

The first-use feedback limitation remains documented; this deployment does not
claim the later under-100ms budget is solved. No colors, fonts, accounting rules,
schema or SSE implementation changed beyond the reviewed Phase 1 work.

**Stopped here. POS Phase 2 and SSE expansion remain paused.**
