# POS Phase 3: Fast Checkout

Status: owner-approved, merged and verified live on 15 December 2026. Backend-first
stage `1c2e3f4`, application merge `6294899`; all 39 served assets matched by
SHA-256. See [deployment evidence](deployment/README.md). No production business
records were used or changed by verification. Phase 4 and SSE expansion remain
paused. The implementation baseline below was deployed main `f6b6d81`.

## What Changed

- One checkout drawer with total and payment choices first, itemized bill,
  visible discount presets, and a pinned final action. Desktop uses two columns;
  mobile uses one scrolling body without scrolling the final action away.
- Cash: exact amount by default, quick-cash buttons, tendered amount and automatic
  change. Short or invalid cash cannot be submitted.
- UPI: amount, existing configured UPI ID or counter-QR label, optional reference,
  and explicit **Mark UPI received** action. This is staff acknowledgement after
  checking the transfer, not bank/payment-gateway verification.
- Member Credit: one name/phone field, 150ms search debounce, automatic focus,
  member selection and explicit outstanding/not-collected wording. Unselected
  search text cannot silently become a guest name. Guest naming stays optional.
- Split: exactly two positive whole-rupee parts, Cash + UPI, totaling the bill.
  Full member Credit remains separate. Partial Credit is **not implemented**;
  the approved rollout uses Cash + UPI Split only.
- Saved receipt: itemized notes, tax/discount, tender/change/reference, existing
  Sharing player allocations, print/copy/share/WhatsApp text, then one Next action.
  Sales reprints use the same receipt and classify Split into Cash and UPI.
- Unsent held orders block checkout and link back to ordering. Applied time edits
  no longer remain incorrectly dirty; unapplied edits block payment. Trusted Staff
  time access and Owner-only discounts remain unchanged.

Scope is table/session checkout, including its attached food. Counter-only Cafe
POS retains Phase 2's collect-and-send flow; this is not a new counter checkout.
Frame/package labels and Sharing allocations are preserved, not re-priced locally.

### Backend Safety

`POST /sessions/checkout/{table}` reuses the existing locked, atomic close handler.
The legacy stop route remains compatible. The new client requires capability
version 1 and never silently falls back to old close on a missing endpoint.

One aggregate Payment still belongs to each collected transaction; the existing
unique transaction constraint is unchanged. The only additive schema change is
`payments.allocation_json TEXT NOT NULL DEFAULT '[]'`. It stores the Cash/UPI
collection details; canonical receipt allocation and payment allocation must
reconcile exactly. Credit creates debt only, never collected money.

Signed quotes, expected-total checks, discounts, permissions, closing date/lock,
food attachment and receipt creation remain server-authoritative. Old persisted
idempotency fingerprints exclude default values of new optional fields. An
accepted request with a lost response freezes the exact payload and reuses its
persisted key; method changes and dismissal are blocked while the result is
uncertain. A floor-refresh error after a successful payment cannot erase receipt
success. Offline/refresh recovery remains Phase 5, not a claim of this phase.

## Before / After

Tap convention: from the Floor's End action through Next back to Floor; field
focus counts as a tap, text entry is separate, swipes are not counted. Before tap
counts are the executable Phase 0 baseline in `../pos-flow-audit/README.md`;
geometry below is freshly captured from archived current main and this branch.

| Task | Before | After | Input / qualification |
| --- | ---: | ---: | --- |
| Cash exact | 3 | 3 | No extra confirmation or scrolling to choose Cash |
| UPI | 4 | 4 | Final action now explicitly acknowledges receipt |
| Credit, initially unlinked | 6 | 5 | One search query; Credit auto-focuses lookup |
| Cash + UPI Split | Unavailable | 5 | One cash-portion entry; UPI remainder calculated |
| Owner 10% discount + Cash | 5 | 4 | Required reason auto-focuses; amount re-priced first |

Optional reference or cash tendered adds one field-focus tap. The browser test
uses deliberate double-clicks only as a safety probe, not as normal task steps.

| Geometry, same in both themes | Before | After |
| --- | ---: | ---: |
| Payment choices top, 1440x1000 | y=1274 | y=211.39 |
| Payment choices top, 375x812 | y=1600 | y=195.39 |
| Payment choices top, 414x896 | y=1396 | y=195.39 |
| Desktop final action height | 40px | 44px |
| Mobile final action height | 44px | 44px |

After: all visible checkout buttons/inputs >=44x44, no horizontal overflow,
footer hit-testing unobscured in all 52 captured states. Fixture bills are the
same paused 60-minute session + three teas = Rs 300; session UUIDs/timestamps
are disposable and regenerated, not identical historical records.

![Before left / after right; light above / dark below, 375px](comparison/before-after-375.png)

[Desktop comparison](comparison/before-after-1440.png) |
[414px comparison](comparison/before-after-414.png) |
[Raw before measurements](comparison/before-measurements.json) |
[Raw after measurements](comparison/after-measurements.json)

All four methods, left to right Cash / UPI / Credit / Split; light above, dark below:

![Four payment modes, both themes, 375px](comparison/all-modes-375.png)

## Verification

- **24 payment flows passed:** Cash/UPI/Credit/Split x light/dark x 1440/375/414.
  Each had a deliberate double-click; exactly one POST and one receipt resulted.
  Collected modes produced one aggregate Payment; Credit produced one debit and
  zero Payments. Every ledger amount matched the Rs 300 bill.
- UI feedback from pointerdown to a rendered disabled/busy frame: **43.9-60.4ms**,
  24 samples, with payment responses deliberately delayed 250ms. This measures
  local UI feedback, not network latency, physical-device speed or total task time.
  There is no like-for-like saved before measurement for this exact control;
  no percentage speedup is claimed. Staff task timing remains Phase 6.
- Lost accepted response: two requests, same key, **one** transaction/payment.
  Forced old-backend 404: explicit error, no legacy fallback, no charge.
- Owner 10% discount collected Rs 270 with required reason. Member-rate change
  re-priced to Rs 240 before creating Credit. Trusted Staff pause adjustment
  applied and saved Rs 296; Staff discounts and short cash were blocked.
- Held order could not close; Review held orders returned to ordering without
  charging it. Sharing player allocation remained visible in both themes.
- Owner Sales reprint retained both split legs; UPI search found that receipt.
- Print media initially rendered blank despite computed visibility. The final
  print test checks actual PNG ink/white pixels, not just CSS; corrected output
  is [print-preview.png](browser/print-preview.png). The blank first iteration is
  retained as [print-before.png](browser/print-before.png).
- **42 frontend unit tests passed**; lint, theme guard and release build passed.
- Independent GitHub CI passed for exact feature commit `f5fd106`:
  [run 49240747388](https://github.com/KingShivesh/hsr-bms/actions/runs/49240747388).
  Both financial-client and postgres-parity jobs succeeded. Remote main remained
  `f6b6d81`; no merge/deployment occurred.
- **175 backend test executions passed** on disposable PostgreSQL 16, after a
  fresh Python 3.11.9 environment and exact requirements install, plus production-
  shaped psycopg app import. Includes 12 new checkout tests: allocation/validation,
  replays, rollback, stale total, held order, legacy fingerprint, corrupted ledger
  and additive schema upgrade. A full 87-request soak cycle also passed with zero
  failures or remaining sessions (local TestClient mean 12.3ms, p95 25.1ms).
- Whole-app strict contrast scan: **21 routes x two themes, 0 violations,
  0 errors**, including disabled text at 4.5:1. The 52 checkout/receipt captures
  separately enforce the same visible-text threshold.
- All five shared theme/bootstrap source files and all 11 approved Syne/DM Mono
  font assets are byte-identical to the release. Checkout CSS consumes existing
  tokens; only the printed paper output uses monochrome ink/background.
- All local QA rows removed across all 29 tables after verification. No production
  write or production login was part of this phase; old review databases untouched.

Evidence: [browser results](browser/results.json),
[recording](browser/recordings/phase-3-walkthrough.webm),
[contrast scan](contrast.json), [Postgres results](postgres/results.json),
[test logs](checks), [theme/font hashes](comparison/preservation.json).
CI receipt and exact feature commit are recorded separately in `github-ci.json`.

## Files / Commits

- Backend: `fast_checkout.py`, session proposal/close/quote, additive database/model
  field, reconciliation, batched history details, checkout tests/readiness gate.
- Frontend: checkout drawer/customer/payment model/shared receipt/CSS, existing time
  controls, Live Floor held-order handoff, Sales reprint and Split summary, new
  endpoint financial-intent classification, reproducible capture/QA scripts.
- Workflow: includes the new backend and client tests in production-parity CI.
- `fd1879a`: separate date-fixture correction. The historical business-date test
  must not submit an expired real-time quote. It now uses the existing server-
  clock close path for that date-only check; production expiry and signed-quote
  regression coverage are unchanged.
- `f5fd106`: checkout implementation, regression tests, screenshots, recording and
  local verification evidence. The subsequent evidence-only commit records CI.

Local review: <http://127.0.0.1:5199/live-floor>, API 8019. Disposable database was
cleared after tests; no seeded sessions/menu/members/payments remain. Local-only
default Owner login is admin/admin123; these are not production credentials.

## Limits / Approval Gate

No real printer, bank transfer, WhatsApp delivery, mobile software keyboard or
physical iPhone/Android test was performed. Browser share/clipboard/window APIs
were intercepted to inspect payloads without sending messages. Mobile uses Chrome
touch emulation; production/cold-start timings were not measured. There is no
partial-Credit split, bank polling, new SSE work or broader offline recovery.

The owner approved this report and confirmed an idle club/current backup. The
compatible backend was deployed and verified before the frontend. See the
deployment receipt for actual revision, ancestry and asset-hash checks.

**STOP before Phase 4.** Phase 4 requires its own approval; no further work was
started by the Phase 3 rollout.
