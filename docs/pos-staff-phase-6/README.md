# POS Phase 6: Staff Testing And Tuning

Date: 16 December 2026, IST. Branch `codex/pos-staff-testing-phase-6` from deployed
main `f91b5a7`. Test tooling commit `ab7ecd9`. **Owner-approved merge/push of the
test tooling and report only. Actual staff testing, timings and tuning remain
pending until real staff results are available.**

## Staff Exercise

Use [the timed task script](staff-task-script.md) and
[blank results sheet](staff-results.csv). One practice plus three measured
rounds per person, with 1-2 real counter staff. Record seconds, taps, scrolls,
mistakes, hesitations over two seconds and help required. Do not coach the timed
attempt. Compare medians and the worst attempt, not a single fastest run.

Practice workspace: `http://127.0.0.1:5206/live-floor`, API 8026.
Local-only Staff `staff/staff123`, Owner `admin/admin123`. Automated tests
finished and cleaned their records before an intentional six-row training
fixture was installed: Settings, security control, three QA menu items and one
QA member. No sessions, sales, payments, credit entries or held orders remain.
See `checks/staff-workspace.json`. This is not production data or a pilot-club
trial. Do not run reset scripts while staff are practicing.

There are **no human participants/times recorded yet**. We cannot identify the
slowest actual staff task, observed hesitation or physical-phone issue from
Playwright timings. Collect that evidence before choosing UX changes. No product
fix was needed by the automated checks, and no speculative tuning was made.

## What Changed

- `frontend/scripts/test-fast-checkout.mjs`: a fixed, loopback-only Phase 6
  profile uses new ports/database/output; the Phase 3 profile stays the default.
- `frontend/scripts/seed-fast-checkout-qa.py`: permits only the two explicit
  disposable SQLite paths, validates modes and adds the empty-floor QA cycle
  fixture. A production-shaped URL is rejected before any database import.
- `frontend/scripts/test-pos-staff-cycle.mjs`: full browser starts, pause/resume,
  two-item sends, guarded transfers, Cash/UPI/Credit checkout, exact receipt and
  ledger checks, tap counts, isolated timings and cleanup. External origins are
  blocked and SSE deliberately returns 503 while REST works.
- This report, staff script, results sheet and raw evidence. **No runtime,
  backend, schema, dependency, permission, palette or font changes.**

## Final Regression

| Gate | Actual Result | Evidence |
| --- | --- | --- |
| Frontend suite | 74 passed, 0 failed | `checks/frontend-unit.log` |
| Production-shaped backend | Fresh requirements/import, 184 PostgreSQL tests passed; 87-request soak PASS | `checks/postgres-parity.json` and per-suite logs |
| Checkout browser matrix | 24 Cash/UPI/Credit/Split cases; both themes at 1440/375/414px; every double-click produced one payment POST; correct ledger totals | `checkout/results.json` |
| Additional checkout regressions | Lost-response same-key recovery; old-backend rejection; Owner discount; Staff discount denial and trusted time edit; member rate; split reprint; held-order guard; guest naming; Sharing display | `checkout/results.json` |
| Full session cycles | 18/18: browser start, pause/resume, add Tea/Coffee, move, checkout, receipt and return to idle; one transaction each, correct collected/debt distinction, zero open sessions | `cycles/results.json` |
| Strict contrast | 21 routes x both themes; 4.5:1 minimum including disabled/large text; **0 violations / 0 errors** | `checks/contrast.json` |
| Feedback | 24 delayed-payment probes, **43.9-59.6ms** to rendered pending feedback | `checkout/results.json` |
| Static checks | Lint, theme guard, production build and Python compile passed | `checks/` |
| Branding/runtime preservation | Entire runtime source unchanged; all 11 Syne/DM Mono assets match the approved production build | `checks/preservation.json` |
| Independent CI | Financial-client and PostgreSQL jobs passed for exact test-tool commit `ab7ecd9` | `checks/ci.json` |
| Production smoke | 39 assets plus worker hash-match; backend revision ancestry/source match; health/readiness 200, DB ok, financial v2/recovery v1; guarded paths HEAD 405, Allow POST | `production/asset-readiness.json` |
| Production browser | Six fresh unauthenticated contexts: both themes, 1440/375/414px; 40 public cached resources only; offline shell reload; no overflow/errors/write attempts | `production/live-browser.json` |

[Exact-commit CI](https://github.com/KingShivesh/hsr-bms/actions/runs/49749016573).
The checkout captures enforce 44px new controls, visible footer/hit targets and
strict contrast. There are 52 checkout captures, plus receipt/completed captures
for each of the 18 cycles. These are browser emulations, not physical devices.

## Tap Targets And Timings

The before column is the original Phase 0 observation, **not a new pre-fix
capture**. No product UI changed during Phase 6. Measured current paths meet
the listed targets. Optional cash tender/reference fields add focus taps.

| Task | Phase 0 Taps | Target | Current Taps | Warm-Local Median |
| --- | ---: | ---: | ---: | ---: |
| Start | 1 | 1 | 1 | 135.5ms |
| Pause / resume | 1 / 1 | 1 / 1 | 1 / 1 | 80 / 84ms |
| Add two different items | 6 | 4 | 4 | 468ms |
| Move table | 5 | 3 | 3 | 354.5ms |
| Cash checkout through Next | 3 | 3 | 3 | 215.5ms |
| UPI checkout through Next | 4 | 4 | 4 | 287.5ms |
| Member Credit through Next | 6 | 5 | 5 | 532.5ms |
| Cash + UPI Split | Not built | <=6 provisional | 5 | Not separately timed in this run |

Cycle sample sizes: 18 for common actions, six per Cash/UPI/Credit method.
Screenshot/contrast inspection time is explicitly subtracted. Typing is instant
in automation; Playwright auto-scrolls. These are **not staff completion times,
human swipe counts, touch-to-photon readings or a controlled speedup study**.
No new stopwatch timing or tap-count claim is made for walk-in, discount,
historical reprint or EOD close; those remain in the staff exercise. Discount,
reprint and closing integrity are covered separately by automated regressions.

Local HTTP medians: start 16.8ms, pause/resume 13.4ms, food 11ms, transfer 10.8ms,
quote 12ms, checkout 15.6ms. Full ranges and sample counts are in
`checks/summary.json`; these are loopback SQLite, not Render/Postgres latency.
No production checkout timing or confirmed cold-start measurement is claimed.

## Visible Evidence

Current-release receipts, not before/after product changes:

![Cash receipt, mobile light](checkout/receipt-cash-light-375.png)

![Cash receipt, mobile dark](checkout/receipt-cash-dark-375.png)

[Full cycle, mobile Credit](cycles/receipt-credit-dark-414.png) |
[Desktop Split](checkout/receipt-split-light-1440.png) |
[Offline public login](production/offline-dark-375.png)

[Checkout recording](checkout/recordings/page@e847d4665b102e897be11b68c6cbd3ed.webm).

## Failures Retained / Limits

- The first checkout run stopped after three passing cases because the local
  video encoder was absent. It was installed under a temporary test cache; the
  complete rerun passed. `checks/checkout-tooling-blocker.*` preserves that run.
- The first full-cycle run passed six desktop cases, then the test runner's next
  local login fetch failed before a browser case started. Its exact socket cause
  was not captured. The runner now uses fresh login connections, as the existing
  checkout harness does; the full 18-case rerun passed. The original failure is
  in `checks/cycle-local-login-failure.*`, not silently counted as a pass.
- Initial production health/readiness samples timed out at 30 seconds. Later
  readiness and then both probes returned 200, with source/asset proof. A separate
  public health sample completed in 122.6ms. The failures are retained; this
  does not prove their cause, a confirmed Render cold start or zero downtime.
- No production account, session, menu, order or payment was created/modified.
  Production smoke is public/read-only, not an authenticated financial exercise.
- Automated fixture cleanup left zero rows across all 29 tables. The separate
  final training seed is intentional, has no financial/session records, and is
  recorded rather than called zero residue. The disposable PostgreSQL container
  was removed. Older review databases/servers/worktrees were untouched.
- Real staff times/hesitations, physical phones, power loss/browser eviction,
  actual bank confirmation, printer and WhatsApp delivery were not verified.
  Merge/split-existing-session operations remain unbuilt; split tender is distinct.

## Approved Scope / Stop

**The owner approved merging and pushing the Phase 6 test tooling and report.**
This is not completion of actual staff testing or approval of speculative UX
changes. Runtime product code, colors, fonts and accounting rules are unchanged.
Keep SSE expansion paused. **Stop after this merge/push; staff testing and tuning
remain pending real staff results.** Prioritize correctness first, then repeated
slow/hesitant tasks, rerun relevant checks after each warranted fix, and report
before requesting approval to merge any product fixes.

**Next question:** Can 1-2 staff run the script and return their timing sheet so
we can choose evidence-backed tuning before merging any fixes?
