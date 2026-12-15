# POS Phase 4: Interaction And Feedback

Status: **owner-approved, merged and verified live** on 15 December 2026.
Application merge: `d97a429`; reviewed feature `ab6ef04`, evidence head `b407c1a`.
See [deployment evidence](deployment/README.md) for exact-commit CI, all 39 served
asset hashes, revision ancestry and health/readiness. All business writes used
the disposable local Phase 4 database. Backend code,
schema, financial permissions, approved colors and fonts are unchanged. SSE
expansion remains paused. Phase 5 has not started.

## Changes

| Area | Before | Applied / Verified |
| --- | --- | --- |
| Common action feedback | Promise-aware buttons, Start/Pause optimism, cart announcement/Undo already existed | Retained and tested under delayed/failing responses; no invented replacement framework |
| Routine success messages | Start and Pause popups could stack over mobile table actions | Removed these redundant popups; pending labels, confirmed table state and existing server-success Saved indicator remain. Errors, reminders and payment receipts remain explicit |
| Ticket filters | Selected filter changed immediately, but old ticket/empty content remained unmarked while fetching | Immediate content-shaped skeleton for filter/page changes; unchanged filter does not fabricate a reload |
| Table alert Review | Same-page table requests were not consistently consumed; closing left stale table parameters, reopening the drawer after refresh | Consume navigation requests and clear table/action parameters when closing or completing the drawer action |
| Menu keyboard flow | Global search/Undo did not target the order composer | `/` focuses menu search; Ctrl/Cmd+Z undoes the last add/remove/quantity change outside editable fields. N/navigation chords do not unexpectedly leave a focused composer |
| Discoverability / targets | Existing table P/R/O/E bindings had no action tooltip; command options were 38px tall | Named shortcut tooltips; 44px command options and counter-toolbar targets; native menus also support checkbox items via arrows/Enter |
| Device feedback | Venue reminder sound existed, no local opt-in/mute control for the whole counter flow | Default-muted, per-login/browser sound/haptics setting; desktop toolbar toggle, mobile User menu checkbox. Persists across reload and synchronizes between same-origin tabs |
| Completion cues | No order/payment cue | Subtle 80ms tone for cart add, confirmed order/receipt; existing reminder sound also respects the device mute. No payment cue for an uncertain reply. Saved-receipt keys deduplicate output |
| Attention | Existing overtime reminders and notification menu, no proactive combined operational heads-up | One compact, dismissible/restoreable attention band, relevant on any authenticated route; explicit error/Retry and last-checked fallback |
| Route motion | Route animation disabled | 80ms opacity-only fade, no slide/transform or delayed interaction. Disabled under reduced motion; vibration also suppressed under that preference |

The financial close/order handlers are unchanged except for an optional output
call after a confirmed result. Credit still records unpaid debt, not collection;
Split remains Cash + UPI only. No new gesture was added: the existing one-tap
mobile actions are faster than a hidden swipe/long-press for these tasks.

### Attention Policy

- Session check-in heads-up: within **5 minutes** of the existing configured
  overtime threshold. This is not a newly invented hard time limit or auto-close.
  Existing durable overtime reminders continue after that threshold.
- Booking arriving: booked reservations in the next **15 minutes**. Naive stored
  dates are interpreted in IST; cancelled/invalid/far-future bookings are excluded.
- Paused open bill: pause lasting **15 minutes or more**, using the real pause
  timestamp. No charge or checkout occurs automatically.
- Low stock: the real manual `low_stock` flag on an available menu item, not an
  invented quantity/reorder calculation. Review opens Cafe POS for safe Staff use.
- Polling: three existing REST reads every **30 seconds while visible**, with
  250ms coalescing after relevant invalidations. No SSE subscription was added.
  Timer lookahead is capped at 90 seconds when a read fails; last-checked state
  is labelled, with Retry, rather than silently treated as fresh.
- Dismissals are tab-session preferences, bounded to 200 IDs, with Restore.
  Resolved conditions clear their dismissal; rescheduled bookings have a new key.
  Dismiss/Restore and the output preference are browser-local; no new mutation
  endpoint was added.

The default attention band measured **75px** in all six theme/viewport cases.
It is absent when there is nothing to show; extra rows require explicit expansion.
Topbar height stayed **77px desktop / 157px mobile**, identical to the baseline.
Mute moved inside the existing mobile User menu so it did not crowd the header.

## Taps And Timing

| Action | Before -> After |
| --- | --- |
| Start / Pause / Resume | 1 -> 1 tap; no extra confirmation |
| Menu search / cart Undo | 1 pointer tap -> 0 pointer taps with `/` / Ctrl+Z; pointer controls retained |
| Cash / UPI / unlinked Credit / Split checkout | 3 / 4 / 5 / 5 taps unchanged from Phase 3, including return to Floor; typing separate |
| Counter feedback preference | New optional control: 1 tap desktop, 2 taps mobile via User menu |

Measurements are pointerdown to a rendered pending/result frame, not backend
latency. Common before/after actions use the same order, local fixture and delayed
responses (300ms for Start/Pause, 250ms payment). These are local samples, not a
controlled percentage-speedup benchmark or physical-device task timing. Existing
Start/Pause handlers already met the 200ms bar; scheduling differences are not
claimed as an algorithmic speedup.

| UI response | Before range | After range |
| --- | --- | --- |
| Start pending, 6 cases | 66.6-120ms | 34.8-42.4ms |
| Pause pending, 6 cases | 26.5-31.2ms | 13.2-14.5ms |
| Cart add, 6 cases | 29.6-48ms | 12.5-14.8ms |
| Ticket content loading, 6 cases | No skeleton during delayed GET | 12.6-13.8ms |
| Cash/UPI/Credit/Split pending, 24 cases | Not re-benchmarked in the baseline script | 37.2-43.9ms |

All **48** final measured responses were below 200ms (12.5-43.9ms). The separate
literal ticket comparison delays GET by 1000ms: at 150ms the old build still
shows its empty body, while the new build shows a skeleton. See `extra-evidence.json`.

## Screenshots

Raw pixels, no resizing or retouching. Before left / after right; light above / dark below:

![Floor, 375px](comparison/floor-375.png)

[Desktop](comparison/floor-1440.png) | [414px](comparison/floor-414.png) |
[Ticket delay comparison](comparison/ticket-delay-414.png) |
[Close then reload comparison](comparison/drawer-reload-414.png)

Both themes, light left / dark right:

![Expanded operational attention](comparison/attention-expanded-414.png)

[Mobile feedback setting](comparison/feedback-enabled-414.png) |
[Recorded interaction walkthrough](recordings/phase-4-walkthrough.webm)

The existing degraded-connection banner appears because QA deliberately returns
503 for the old SSE stream and operates through REST. It is not a new Phase 4 issue.
The existing table-state palette is intentionally unchanged, including its
legacy overdue badge rule; the new heads-up names the configured overtime threshold.

## Verification

- **91 main after captures** passed visible-text contrast >=4.5:1 in both themes
  at **1440/375/414**; 18 baseline captures plus focused paired captures retained.
  New/changed visible toolbar, attention, menu and foreground-dialog targets were
  >=44px and passed hit-testing without occlusion. Closed disclosures and clipped
  off-scroll controls are not misclassified as visible controls.
- **24 successful Cash/UPI/Credit/Split cases:** two themes x three widths. Each
  deliberate double-click produced exactly one POST/receipt. Collected methods
  had one Payment; Credit had one debit and no Payment. One completion cue each.
- Accepted-payment/lost-reply: no cue before receipt confirmation; same persisted
  key on retry, one completion cue afterward. Payment semantics remain server-led.
- Failed pause: optimistic state appears immediately, then rolls back with an
  explicit error. Menu add/Undo, scoped search, table arrows/R/E and palette
  arrows/Enter/Escape all passed. Opening checkout with E never submitted payment.
- Attention: all four conditions, repeated same-route Review, dismiss/reload,
  Restore, read failure with retained last check, Retry and recovery passed.
- Ten local invalidation signals produced **one three-GET attention refresh**.
  Across the whole app there were six REST reads plus one retry by the unchanged
  SSE manager, not ten refreshes. This is an invalidation burst, not a cross-device
  or ten-server-mutation test. Simulated hidden state plus 31-second clock advance
  produced zero menu polling requests.
- Real WebAudio nodes were observed after opt-in only; mute persistence and
  two-tab bidirectional mute synchronization passed. Haptic API calls were
  instrumented; reduced-motion cases made none. Unit tests cover unsupported APIs,
  duplicate keys, throttling, node disconnect and close during asynchronous unlock.
- Additional **12 Owner/Staff keyboard cases** passed: native Cmd+K, role-filtered
  Settings results, G then B, N, Escape, editable-field Undo safety and composer N
  protection. HTTP business writes were blocked for this extra check.
- Whole-app strict scanner: **21 routes x both themes, 0 violations / 0 errors**,
  including disabled/large text at the strict 4.5:1 threshold.
- **55 frontend unit tests**, lint, theme guard and build passed. Independent
  [GitHub CI](https://github.com/KingShivesh/hsr-bms/actions/runs/49586288049) passed
  for exact feature commit `ab6ef04`, including fresh Postgres parity and soak.
- All **11 approved font assets** and six shared font/palette/bootstrap source
  files are byte-identical to `a601668`; backend tree unchanged. No color token or
  typeface switch. No HSR production requests during implementation QA; deployment
  verification used only public read-only assets and health/readiness. No
  production account or business mutations.
- Disposable local QA cleanup: **0 rows across all 29 tables** (`cleanup.json`).

Evidence: [before](before-results.json), [after](after-results.json),
[measurements](comparison/measurements.json), [font/source hashes](comparison/preservation.json),
[keyboard checks](keyboard-extra.json), [focused comparisons](extra-evidence.json),
[contrast](contrast.json), [CI](github-ci.json), [test logs](checks).

## Files / Deployment Gate

Feature commit: **`ab6ef04`**. The following evidence-only commit adds this report,
screenshots, logs and CI receipt without changing runtime code.

- `features/counter`: pure attention rules, optional output engine/provider,
  attention band and token-only styles.
- Existing `App`, Topbar/User menu/Dropdown, Live Floor/table cards, order composer,
  ticket board, checkout completion and session reminders: integration/focused fixes.
- Reusable `test-counter-feedback.mjs`, `test-pos-feedback.mjs`, guarded fixture
  seed, compositor and CI entry. Extra read-only probe sources are in `checks`.

Not verified: physical iPhone/Android hardware, actual speaker loudness/vibration,
human staff task times, production/cold-start API latency, or every possible admin
form/button combination. This is a tested counter-flow pass plus shared-control
regressions and whole-app contrast coverage, not a claim of universal timing.
Offline draft recovery, refresh/back protection and durable sync remain Phase 5.

The owner approved merging and deploying Phase 4, with an explicit stop before
Phase 5. That release is verified live; see [the deployment receipt](deployment/README.md).
**STOP: Phase 5 has not started and requires a separate request.**
