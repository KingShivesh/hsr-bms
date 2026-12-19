# Phase 3: Menu Photos

Status: approved, merged and verified live on 19 December 2026 (IST), with 31
approved representative photos assigned. See the [deployment receipt](deployment/README.md).
The report below retains the original 18 December pre-release evidence and
limits; the deployment receipt supersedes its former pending approval status.

Photo-set addendum: [31 proposed food and drink images](photo-review/README.md)
were prepared as a local review pack, with full-size previews, bounded
upload candidates and exact menu-name mapping. They are AI-generated
representatives, not actual HSR food photography. After approval, all 31 were
assigned to exact production matches. Two live-only water-bottle entries were
identified and left unchanged because they were not in that approved set.

## Delivered

- Owner catalog rows show a thumbnail and a named, tooltip-equipped photo action.
  The shared modal supports file selection, compressed preview, Save, replacement,
  removal and removal Undo. Existing item-delete Undo also restores its photo.
- The shared order composer shows photo, name, price and stock state. The same
  component covers counter ordering and the running-table order modal. Images
  never determine availability, cart quantities, pricing or send-button readiness.
- Missing, loading and failed images retain a fixed-size placeholder, avoiding
  layout shifts. Reads are lazy, deduplicated, bounded to a 32-entry blob cache,
  time out after 4 seconds without retries, and cannot trigger global backend or
  authentication errors. Mounted object URLs are revoked on unmount. Images are
  not embedded in menu JSON or stored in the order outbox.
- Colors, Syne + DM Mono, canonical table states, credentials, financial logic,
  realtime transport and the frontend dependency lockfile are unchanged.

Files: new `backend/menu_photos.py`, `backend/routers/menu_photos.py`,
`MenuPhoto` model and `Pillow==13.0.0`; metadata/Undo support in settings routes;
new `frontend/src/features/menu-photos/` components; small catalog/composer/API
changes; regression scripts and existing CI workflow updated.

## Storage And Safety

Storage is the existing **Supabase PostgreSQL database**, not Render disk and
not a new public Storage bucket. No storage keys or public access were added.
One additive `menu_photos` table holds authenticated image bytes and stable
item-ID associations. PostgreSQL RLS is enabled when the table is created,
with no public policies. Backend reads still require existing JWT authentication;
only Owner may change a photo. Responses are private/no-store.

- Input picker: JPEG/PNG/WebP, <=8 MiB, <=24 megapixels; browser resizes first.
- Server: strict raster decoding, <=128 KiB encoded input and <=1024px source
  dimensions; rejects SVG, invalid/animated/oversized images. It re-encodes to
  WebP <=320px and <=64 KiB, stripping metadata. Originals are not stored.
- App quota: at most 400 photo rows, including retained unused versions. Maximum
  compressed image payload is 25 MiB; database/index/audit overhead is additional.
  Replaced/removed images are retained for Undo and eligible for pruning after
  24 hours, on the next successful photo write. Attached photos are never pruned.
- Every edit compares the expected photo ID. A stale tab receives 409 rather
  than overwriting a newer image. Failed validation/commit preserves the old
  image; all database changes are transactional.

Supabase currently lists **500 MB database size and 5 GB egress** on Free, with
a separate 1 GB file-storage allowance that this implementation does **not** use.
[Official limits](https://supabase.com/pricing), checked 18 December 2026.
100 maximum-size photos would use 6.25 MiB of image payload. This shares space
with business data; actual production quota usage was not inspected or assumed.
For a larger catalog, object storage should replace this bounded thumbnail store.

## Evidence

| Check | Actual result |
| --- | --- |
| Frontend regression | 145 passed, 0 failed, 0 skipped |
| PostgreSQL photo suite | 10 passed: permissions, byte/dimension limits, metadata, stale/concurrent edits, remove/Undo, delete/restore, quota/pruning, failed-commit rollback and RLS |
| Existing PostgreSQL regression | 52 passed: full-stack, fast ordering, checkout and order recovery |
| SQLite photo suite | 9 passed; 1 Postgres-only RLS check skipped |
| Environment parity | New venv installed complete requirements; production-shaped app import against isolated PostgreSQL 16 passed; WebP supported |
| Responsive layout | 18/18: order, catalog and editor x both themes x 1440/375/414px; no horizontal overflow; new photo controls >=44px |
| Icon regression | 6/6 theme/width cases: visible 18px SVG action icons, direct children of 44px buttons |
| Actual upload | 96,503-byte sample JPEG; browser preview approximately 5 KB; server stored 3,532-byte, 232x320 WebP |
| Broken-image orders | Deliberately corrupt QA photo showed fallback; 3 actual local T1 order tickets confirmed at unchanged Rs 80 each, desktop dark + 375px light/dark |
| UI removal recovery | Remove/Undo verified on desktop dark and 375px light |
| Lint / build / theme guard | Passed |
| Source style contract | Same 7 pre-existing findings; 0 new colors, controls, type, spacing or icon findings |
| Cleanup | 0 local QA business rows remain, including photo blobs, audit rows and the 3 orders; local QA settings retained; throwaway Postgres container removed |

Token families and accents measured unchanged: `"Syne Variable", Syne, sans-serif`,
`"DM Mono", monospace`; light `#006b3c`, dark `#00ff7f`.

The browser checks caught narrow image framing, undersized actions and an
inherited icon-hiding rule; each was fixed and rechecked before this report.
Test logs and raw JPEGs are under `evidence/`. The corrupt photo was inserted
only by a guarded local failure fixture; the upload endpoint rejects such data.
No production records, logins or credentials were accessed or modified.

## Screenshots

Actual before left / after right, light above / dark below. Capture-time attention
alerts can differ. Catalog after captures were scrolled to inspect the item rows;
they are not represented as identical scroll positions. Raw screenshots remain
unaltered; comparison sheets only add labels and arrange the captures.

![Ordering before and after](evidence/compare-order-1440.jpg)
![Catalog before and after](evidence/compare-catalog-1440.jpg)
![Mobile ordering before and after](evidence/compare-order-375.jpg)
![Mobile photo editor, light and dark](evidence/editor-mobile-themes.jpg)

QA sample photo: [Unsplash source](https://images.unsplash.com/photo-1544787219-7f47ccb76574?w=1200&auto=format&fit=crop&q=85).
This is disposable test imagery, not a claim about HSR's actual menu and not a
production prefill. Real item photos must be uploaded by the Owner.

## Limits And Approval

- **Mobile replacement file selection/save remains unverified in the browser.**
  The supported file-chooser automation twice stalled/expired. Desktop selection,
  resizing, Save, removal/Undo were observed working; API replacement is tested
  with different image contents. The mobile editor and removal/Undo work, but
  those are not substitutes for the missing picker check. See `workflows.json`.
- Viewport emulation, not physical Android/iPhone testing. Full rendered contrast
  scanning and a production photo upload were not performed. Existing source
  findings remain: 3 ordering spacing literals and 4 print-only color declarations.
- Fresh environment was Python 3.13; production's exact Python 3.11 runtime and
  remote CI were not run for this unpushed branch. The new test is wired into
  the existing Python 3.11 PostgreSQL CI workflow. No live quota usage was checked.
- Before deployment: approve this review, finish/accept the mobile-picker check,
  confirm backup/idle window and database headroom, deploy backend/Pillow/new
  table first, then frontend. Rollback retains the additive photo table and
  business data; older clients ignore the extra metadata.

Approval question: hold for the remaining manual mobile-picker check, or accept
that explicit verification limit and approve merge/deployment? Phase 4 has not
started. No merge or production deployment will happen without approval.
