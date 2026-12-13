# Phase 0: POS Flow Audit

Date: 13 December 2026. Status: **audit only; Phase 1 is not implemented or approved**.
Branch: `codex/pos-flow-audit`. Application source, colors, fonts, billing rules,
permissions and realtime implementation are unchanged. Only audit evidence is added.
The production build's 13 CSS/font files are byte-identical to the verified live
release; see `appearance-assets.json`.

## Baseline and Method

GitHub main is `efd98b308b9b25cdafec87e2fe2dc55441ac9e35`, not the brief's older
`f4238af`. The public production login returns 200; entry
`/assets/index-CP9GdrbS.js` matches the SHA-256 of the previously verified Phase 2
release. This is an entry-asset check, not a fresh verification of every production
asset or authenticated production flow. See [baseline.json](baseline.json).
The earlier security review remains separate and unmerged; it is not silently
included in these measurements. The dirty desktop checkout was not edited.

- Actual UI actions ran against unchanged main, with isolated local SQLite and
  clearly disposable menu/member records. No production account or record was used.
- One button/item/card activation is one tap; a native select is two tap
  equivalents (open, choose). Focusing a field is one unless already focused.
  Typed characters, scrolling and OS print-dialog actions are **not** counted as
  taps; fields and scrolling are reported separately. Native selects were driven
  by Playwright selection, not filmed taps inside a physical OS picker.
- Counts include receipt dismissal where necessary to return to the floor. The
  checkout payment-success point is also reported separately. Walk-in, reprint
  and EOD counts include navigation from the operating shell, but not an extra
  return to Floor after the task. Optional fields remain blank.
- A view is a page or meaningful overlay stage. Bill and receipt are two stages
  of the same drawer, not two routes. An EOD confirmation is an additional overlay;
  the saved result remains on the Closing page.
- The 13-flow run deliberately blocked the existing SSE endpoint with local 503s;
  REST, optimistic updates, client timers and existing fallback polling stayed up.
  It did not change or expand SSE. Its warning-banner screenshots are explicitly
  **polling-only test conditions**, not the normal layout baseline.
- A separate connected run captured normal layouts and Staff access. Use its
  `healthy-*` screenshots for density findings; they do not include the injected
  connection warning. Both themes and widths 1440/375/414 were captured. Desktop
  viewport is 1440x1000; normal mobile views are 375x812 and 414x896.

## Tap Counts and Proposed Targets

Targets are proposals, **not after measurements**. No flow has been rebuilt.
`F` means the operating floor. View counts include the initial operating page.

| Flow | Current Taps | Views / Actual Path | Proposed Target | Specific Friction / Guardrail |
| --- | ---: | --- | ---: | --- |
| Start guest session | 1 | 1: F | 1 | Already optimal from the card button. Keep anonymous start; do not reintroduce compulsory names. |
| Add one food item to table | 3 | 2: F > picker > F | 3 | Food > item > Add. Keep an explicit send/save action. |
| Add two different items | 6 | 2, picker opened twice | 4 | Picker saves one selection then closes. Target Food > item > item > Send, reusing the existing atomic cart endpoint. |
| Move session to idle table | 5 | 2: F > details drawer > F | 3 | Open details + two-tap native picker + Move + dismiss the now-empty source drawer. Use destination buttons and return automatically after success. |
| Merge running tables | Unavailable | No executable UI or domain endpoint found | <=4, provisional | New accounting operation, not a hidden control. Requires rules for rates, elapsed time, food ownership and audit identity. Not Phase 1 scope. |
| Split an existing table/session | Unavailable | No executable UI found | <=5 + allocation entry, provisional | Legacy Sharing/LP data is not a split-existing-session operation. Requires allocation/rounding rules before implementation. |
| Pause / resume | 1 / 1 | 1: F | 1 / 1 | Already direct, optimistic, no confirmation. Preserve this. |
| Checkout Cash | 3; payment saved at 2 | 3: F > bill > receipt > F | 3 | Tap count is good; bill hierarchy, touch sizes and receipt handoff are the work. |
| Checkout UPI | 4; payment saved at 3 | 3: F > bill > receipt > F | 4 | Payment chips require scrolling. No distinct received-state control; generic Confirm & Close records the payment. Relabel/restructure verification, do not auto-assert bank receipt. |
| Checkout member Credit, starting unlinked | 6; saved at 5; one search field | 3: F > bill/member lookup > receipt > F | 5 + one search field | Search LP Member > match > separate Credit chip. Let a Credit action open/link the member within the same checkout; retain explicit confirmation and unpaid-credit semantics. |
| Split tender (Cash + UPI, etc.) | Unavailable | No Split chip; backend rejects split input | <=6 + one amount entry, provisional | Requires atomic allocation, validation, ledger and idempotency tests in POS Phase 3, not a chip-only UI change. |
| Add walk-in to queue | 4; one name field | 3: F > Waitlist > form > Waitlist | 3 + one name field | Separate navigation, add, focus, save. Staff's sidebar omits Waitlist although the command palette and direct route work. Distinct from the one-tap guest table start. |
| Apply 10% discount and checkout | 5; saved at 4; one reason field | 3: F > bill > receipt > F | 4 + required reason | Extra focus and scrolling. Autofocus the reason after choosing a discount; retain reason and Owner authority. Other discount variants were not walked. |
| Reprint a searched receipt | 5; one search field | 3: shell > Sales > receipt > Sales | 4 + one search field | Navigate > focus search > open receipt > Print > dismiss. Staff cannot access Sales; do not expose revenue dashboards just to permit scoped reprints. |
| EOD close, no open tables | 4; one counted-cash field | 3: shell > Closing > confirm > saved Closing | 4 + counted cash | Count and Close are separated by scrolling. Keep reconciliation gates and the irreversible-close confirmation. |

The two-item Cafe POS alternative also exists today: categories/search, one-tap
cart add, and quantity steppers work. But attaching two items from Floor through
that route takes **7 tap equivalents**: Cafe navigation + two items + table-mode
toggle + two-tap table picker + submit. It saves both items atomically, but repeats
table context the direct Floor route already knows. `supplement.json` records it.
The AST inventory found 114 route decorators. Its only merge/split-named route
is duplicate-member cleanup in `members.py`, not a table merge. Session split
payments are explicitly rejected in `sessions.py`; see `route-inventory.json`.

## Ranked Friction Found

| Priority | Actual Observation | Evidence | Planned Phase |
| --- | --- | --- | --- |
| 1 | Normal 375x812 Floor: first card y=939, its action row y=1374. At 414x896: y=923 / 1358. Staff must scroll before seeing even the first table. | `supplement.json`, `healthy-floor-*-375/414.png` | 1 |
| 2 | Each desktop and phone table card is 500px high. At 1440x1000, first card y=446 and fifth card y=963: all five tables' actions do not fit together. A prominent greeting and four metrics sit before the work. | `supplement.json`, `healthy-floor-*-1440.png` | 1 |
| 3 | Table body opens details/tabs and Transfer, not Start/Add/Checkout. An idle details state has no Start action. Move leaves the emptied source drawer open. Direct card buttons are faster than the card-body path. | `SessionWorkspace.jsx`; `transfer-result-*.png`; move action log | 1 |
| 4 | Direct food picker has a single selected product and submit; adding an item closes it. Cafe POS has a separate batch cart but requires reselecting the table. | `measurements.json`, `supplement.json`, food/cart captures | 2 |
| 5 | Checkout body is 1343px tall inside an 877px desktop scroll area; payment chips begin at y=1287. At 375x812, body is 1733px inside 705px and chips begin at y=1613. The sticky confirm is visible before the payment choices. | `supplement.json`; checkout top/payment capture pairs | 3 |
| 6 | Desktop Confirm & Close is 40px tall; Close Receipt/Print/walk-in/EOD buttons measured 36px. Floor card actions are already 44px. Mobile checkout actions measured 44px, so this is not a claim that every mobile control is too small. | Per-action geometry in `measurements.json`; supplemental viewport geometry | 1/3/4 by surface |
| 7 | Sold-out fixture is hidden in both pickers instead of visible-disabled. Cafe grid has search/categories and two active item steppers, but no item notes, hold/kitchen-state controls or last-add Undo in the audited order view. Session order management only offers Pending/Served. | `supplement.json`; `ProductSelector.jsx`, `FoodTab.jsx`, `SessionOrders.jsx` | 2 |
| 8 | Unsubmitted cart: one item before navigation -> zero on return; one before refresh -> zero after refresh. No browser confirmation and no backend write. | `draft-check.json`, draft before/after screenshots | 5; bring forward only with explicit scope approval |
| 9 | First start has a slow-feedback signal in development and the production build; later identical work is faster. The under-100ms goal is not yet met consistently. | Focused feedback probes below | Profile during 1; broader budget in 4/5 |
| 10 | Staff see Floor, Bookings, Cafe POS and Daily Closing in main's sidebar. Waitlist requires palette/direct-route discovery; Sales is blocked; discount controls are disabled. | Staff captures and `supplement.json` | Role-aware Phase 1 entry points; reprint policy needs decision |

## Measurements, Not Production Speed Claims

The focused card probes delayed each mutation response by 300ms. Pointerdown to
the first frame showing card busy state measured:

| Build / Role | First Start | Second Start | Pause | Resume |
| --- | ---: | ---: | ---: | ---: |
| Development / Owner | 310.1ms | 27.9ms | 17.1ms | 14.8ms |
| Production build / Staff, polling only | **402.3ms** | 12.2ms | 13.5ms | 14.0ms |

The slow first start reproduced locally in the production build. It is not a
pass of the 100ms budget; profiling must establish its cause. The samples are
not a broad benchmark or a claim about physical devices. `release-feedback.json`
records the production-build probe. The generic walkthrough probe also observed
slow first-use frames (533ms start, 556ms receipt opening), but it samples broader
DOM changes and is not a precise substitute for the focused probe.

Warm loopback API response observations, including browser-side scheduling:

| Operation | Samples | Median | Observed Range |
| --- | ---: | ---: | ---: |
| Start | 4 | 31.1ms | 14.0-105.1ms |
| Add table food | 3 | 20.9ms | 11.2-57.2ms |
| Pause/resume | 2 | 39.2ms | 31.9-46.4ms |
| Transfer | 1 | 36.6ms | 36.6ms |
| Checkout save | 4 | 44.9ms | 28.1-90.4ms |
| Member/payment preview | 4 | 15.2ms | 12.9-17.7ms |
| Add walk-in | 1 | 133.7ms | 133.7ms |
| EOD save | 1 | 60.7ms | 60.7ms |

These are tiny local SQLite samples, **not Render/Postgres, cold-start or human
task timings**. Full raw action/response logs are in `measurements.json` and
`api-timings.json`. Automated completion times there include browser waits; the
UPI/Credit/discount variants also include an uncounted QA session-start setup.
Do not use those durations as staff benchmarks or an apples-to-apples speed score.

The timer already increments on the client every second. The displayed running
amount reads the latest server snapshot, not that tick; it refreshes with REST
updates/polling. Phase 1 should distinguish a live estimate from the final
server-authoritative bill, preserving hourly/frame/package and pause semantics.

## Current Pixels and Recording

Current UI only, not an after mockup. Left is light; right is dark. Top: normal
Floor at 375x812. Middle: checkout at its top. Bottom: payment controls after
scrolling. No injected reconnect banner in this sheet.

![Current mobile POS evidence](current-mobile-evidence.png)

[Owner walkthrough recording](recordings/owner-flow-walkthrough.webm).
The recording includes screenshot/theme/viewport capture intervals, not a timed
human trial. Its print action is stubbed to record invocation; it does not open
an OS print dialog or send paper to a real printer.

## Verification and Limits

- Thirteen executable Owner flow cases passed, zero page errors. Cash/UPI/Credit
  saved locally; EOD persisted with zero open tables and reconciliation true.
- Supplemental Staff Cash checkout passed; Staff discount disabled; Waitlist
  palette/direct route verified; Sales direct navigation redirected to `/`.
- No horizontal document overflow in the recorded 77 main-run captures or the
  supplemental views. This does **not** prove primary controls were above the
  fold, every target was 44px, or the complete app passed a fresh contrast scan.
- Only QA records were written. Cleanup counts are saved in `cleanup.json`.
  Audit-only servers were stopped; the original checkout/security branch remain
  untouched. No production deploy or main merge was performed.
- Not verified: physical phone/tablet and one-handed use, arm's-length/glare
  readability, actual printer output, UPI bank receipt, real staff task times,
  production mutation latency, or Render cold-start duration. The full correctness
  and contrast suites were not rerun in this read-only phase. **No application fix
  is claimed.** Those gates remain required for implementation.

## Phase 1 Proposal and Approval

Reuse the existing LiveFloor/TableGrid/TableCard/SessionWorkspace and canonical
status resolver. Keep one-tap guest start, direct pause/resume/food/checkout,
approved tokens/fonts, and final server billing. Do not rebuild what already works.

1. Replace the operating greeting/metrics preamble with a compact floor toolbar.
   Proposed 375px target: first table y<=240 and first action row y<=460, versus
   939/1374 now. At desktop, all five tables and their main actions should fit in
   1440x1000, versus the fifth card beginning at 963 now. Validate actual content
   before finalizing card height; do not shrink numbers/targets to force a fit.
2. Make one card-body tap open a state-aware drawer containing Start/Add/Checkout.
   Retain direct quick actions. Surface move destinations without a native-menu
   hunt, preserve the session identity/tariff, and close the obsolete drawer on
   success. Proposed move count: five -> three taps including return.
3. Keep timers/pause state live locally and display an explicitly estimated
   running amount from the server snapshot, with light polling correction. Final
   quote, discounts, member Credit and ledger remain backend-authoritative. No SSE
   additions, schema changes or new money-allocation behavior in Phase 1.
4. Verify above-fold access, 44px targets, both themes, mobile widths, keyboard,
   first-action feedback, optimistic failure rollback and the existing financial
   tests before approval. Profile the first-start delay; do not hide it by timing
   only subsequent clicks or waiting for REST before showing progress.

Merge/split-session and split-tender targets need separate allocation/accounting
decisions. Staff reprint should be scoped to permitted receipts, not enabled by
opening Owner financial dashboards. The earlier security review still requires
its own approval; POS work must not silently merge or undo it.

**Approval question:** approve Phase 1 limited to compacting the existing Floor,
making the existing drawer action-ready, and improving transfer/estimated-display
behavior against these targets, with no branding/SSE expansion or merge/split
accounting changes? Draft persistence stays planned for Phase 5 unless you
explicitly bring that fix forward.
