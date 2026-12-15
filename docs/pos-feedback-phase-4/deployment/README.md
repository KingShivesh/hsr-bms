# POS Phase 4 Deployment

Date: 15 December 2026, IST. The owner approved merging/deploying Phase 4 and
explicitly required stopping before Phase 5. This release is frontend-only:
no backend, schema or dependency change and no production business mutation.

| Gate | Evidence |
| --- | --- |
| Approved source | Feature `ab6ef04`, evidence head `b407c1a67fd7c5bcf2461e159a4a51c35d649add` |
| Application merge | `d97a429516f03a60c46ac4ce0ce142e3dd6acb00`; conflict-free; entire tree identical to the approved evidence head |
| Local merged checks | `merged-checks.json`: lint, theme guard, 55 frontend tests, production build and Python compile passed |
| Independent merge CI | `ci-rollout.json`: financial-client and postgres-parity jobs passed before main promotion |
| Final main CI | `ci-main.json`: both jobs passed separately for the exact deployed merge |
| Production UI | `production.json`: `/assets/index-Bh7zFwSR.js`; all **39** JavaScript/CSS/font assets match the production-configured build by SHA-256; early theme bootstrap present |
| Vercel | `vercel-status.json`: successful deployment for exact merge `d97a429` |
| Public backend | Health/readiness 200; database ok; financial integrity version 2 |
| Backend compatibility | Served `62948993911ff63e637267be8a6ba442d9c4c07c` is an ancestor of the release with byte-identical backend source. No backend deployment was required |

[Rollout CI](https://github.com/KingShivesh/hsr-bms/actions/runs/49597675160)
ran on the exact merge before main was promoted. The separate
[main CI run](https://github.com/KingShivesh/hsr-bms/actions/runs/49598732968)
also passed; its receipt is retained alongside this report.

## Behavior And Preservation

The deployed runtime matches the approved both-theme/mobile test tree, including
24 Cash/UPI/Credit/Split cases, 48 local UI feedback measurements of 12.5-43.9ms,
keyboard regressions and the 21-route strict contrast scan with zero violations
or errors. Those results are in [the Phase 4 report](../README.md).

Approved colors, font declarations and all 11 Syne/DM Mono font assets remain
unchanged. SSE expansion remains paused. The attention band uses visible-only
REST polling. Sound/haptics remain optional and default-muted per browser/login.
No financial calculation, permission, saved payment or receipt was rewritten.

Production verification used only public static resources, `/health` and
`/ready`; **zero account/session/menu/order/payment mutations**. No live QA
records were created, so no production cleanup was necessary. Local review
previews and their databases were not modified or redirected to production.

## Observation Limits

Four GitHub observer connection errors occurred before the rollout CI result was
successfully retrieved; they were not test failures. An unrelated connectivity
probe's permission review timed out before execution. Neither is evidence of an
application outage. The first production observations still served Phase 3;
verification waited for the new entry and all asset hashes, rather than treating
a successful push or Vercel status alone as proof.

This is sampled health/static verification, not continuous uptime monitoring.
It does not establish zero downtime, physical-device timings, production API
latency, speaker loudness, real vibration, bank transfers or receipt delivery.
No live checkout test was performed during rollout.

Existing malformed unrelated local Git refs prevent normal fetch. Direct remote
head checks matched available objects; the refs were left untouched. No forced
push, destructive repair or changes to other worktrees were used.

## Stop / Rollback

**POS Phase 4 is shipped. STOP before Phase 5.** Offline drafts, safe syncing,
refresh/back protection and the production latency study have not started.

If rollback is required, revert the frontend Phase 4 release to the Phase 3
frontend while retaining the current compatible backend and all financial data.
Do not drop prior additive schema or rewrite records. Browser-local mute and
dismissal preferences are non-financial and safe for the older UI to ignore.
