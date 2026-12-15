# POS Phase 3 Deployment

Date: 15 December 2026, IST. Owner approved merge/deployment and explicitly
required stopping before Phase 4. Before the backend push, the owner confirmed
the club was idle and a current database backup was ready. The backup was owner
confirmation, not an independently inspected/downloaded backup.

| Stage | Evidence |
| --- | --- |
| Approved review | `918f5f0`; feature `f5fd106`, separate test-clock fix `fd1879a` |
| Backend first | `1c2e3f445b607cf688163d43c383fa7790cf441e`; entire backend tree exactly matches the approved branch; frontend unchanged |
| Backend gate | `ci-backend-stage.json`: both jobs passed, including new checkout Postgres regressions; local 12-test checkout rerun also passed |
| Backend live | `backend-stage.json`: two consecutive healthy new-revision observations, database ok and financial protocol 2; verified at 17:52:36 IST |
| Application merge | `62948993911ff63e637267be8a6ba442d9c4c07c`; conflict-free, entire tree identical to reviewed `918f5f0` |
| Merge gate | `ci-app-merge.json`: both jobs successful before promotion to main; `ci-app-test-output.json` confirms 175 backend test executions |
| Served UI | `production-app-release.json`: `/assets/index-DKkYlOCV.js`; all **39** JS/CSS/font assets matched the production-configured local build by SHA-256 |
| Live backend compatibility | Served revision `1c2e3f4` is an ancestor of the application merge; backend source is byte-identical to that merge, not merely assumed current |
| Vercel status | `vercel-status.json`: successful deployment for exact application merge |
| Public live verification | Completed at **18:00:51 IST**: health/readiness 200, database ok, protocol 2, correct bundle, all assets matching, early theme bootstrap present |
| Final main CI | `ci-main.json`: both jobs passed for `6294899`, separately from the rollout-branch run |

The only additive schema change is
`payments.allocation_json TEXT NOT NULL DEFAULT '[]'`. Existing payment uniqueness,
financial values, credentials, prices, balances and receipt records were not
rewritten. No production QA account, session, menu item, order or payment was
created. Verification used public read-only health/readiness/static requests.
Approved schema DDL is distinct from business-record mutation.

## Checks

- Final merged result passed lint, production build, theme guard, Python compile,
  and **42 frontend unit tests**. See `merged-*.log` and `merged-checks.json`.
- Fresh-requirements/Postgres CI passed on the backend staging commit and full
  application merge before each main promotion. The merge executed **175 backend
  tests** plus its full Postgres soak; raw sanitized output is retained in
  `ci-app-postgres-parity.log`.
- [Backend staging CI](https://github.com/KingShivesh/hsr-bms/actions/runs/49528999616)
  and [application merge CI](https://github.com/KingShivesh/hsr-bms/actions/runs/49539514427).
  [Final main CI](https://github.com/KingShivesh/hsr-bms/actions/runs/49540159139)
  also passed; its separate receipt is `ci-main.json`.
- All **11 approved Syne/DM Mono font assets** are unchanged (`fonts.json`).
  No palette or font declaration changed. The original 24 successful payment
  flows across both themes and 1440/375/414, 52 contrast-checked captures, and
  whole-app zero-violation scan cover the identical deployed source tree.
- The production build used `/private/tmp/hsr-pos3-production-dist`; local review
  previews were not redirected to the production API.
- Both completed branches are ancestors of main; no verified feature is left
  unmerged. Other working copies and unrelated branches were not altered.

## Observations / Limits

The first preflight request timed out at 90 seconds before any production push;
the retry returned health/readiness 200 on the old deployed revision. During
backend observation there were two failed probe pairs and a roughly 50-minute
sampling gap. The log later contains two consecutive healthy samples on the new
revision. These observations do **not** establish an outage duration, a continuous
uptime claim, the cause of the failures, or a Render build duration. No claim of
zero downtime is made.

The final GitHub CI observer also needed a retry after a connection timeout to
api.github.com; this was an observation failure, not a failed test result.
The public OpenAPI probe returned 404 because production deliberately disables
API documentation (`main.py`); no schema visibility claim is made. Backend proof
uses revision ancestry, identical backend source and successful readiness.

A normal fetch hit an existing malformed local branch reference. Remote heads
were checked directly and matched available objects. The unrelated reference was
left unchanged; no destructive Git repair or forced push was used.

No production checkout mutation, bank transfer, actual print/share delivery or
physical phone test was performed during deployment. Those are not inferred from
the static-asset checks. Prior local Cash/UPI/Credit/Split ledger tests remain the
behavioral evidence for this identical release.

## Stop / Rollback

**POS Phase 3 is shipped. STOP before Phase 4.** SSE expansion remains paused.
No keyboard/gesture/sound/attention/offline work was started in this rollout.

If rollback is required, revert the frontend first while retaining the compatible
backend and additive allocation column. Preserve all saved tender allocations,
receipts, payment rows and member-credit entries. Do not drop the column or
rewrite historical financial data to undo the UI deployment.
