import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { validatePhotoFile, validPhotoId, createPhotoCache, MAX_THUMBNAIL_BYTES } from "../src/features/menu-photos/photoModel.js";
import { menuRows, addCartLine, cartPayload, cartAmount } from "../src/features/orders/cartModel.js";

test("allow only bounded raster uploads and opaque photo IDs", () => {
  for (const type of ["image/jpeg", "image/png", "image/webp"]) assert.doesNotThrow(() => validatePhotoFile({ type, size: 8000 }));
  for (const file of [null, { type: "image/svg+xml", size: 80 }, { type: "image/gif", size: 80 }, { type: "image/png", size: 0 }, { type: "image/png", size: 8388609 }]) assert.throws(() => validatePhotoFile(file));
  assert.equal(MAX_THUMBNAIL_BYTES, 65536);
  assert.ok(validPhotoId("a".repeat(32)));
  for (const id of [null, "../../auth", "https://example.com/x", "a".repeat(31)]) assert.equal(validPhotoId(id), false);
});
test("concurrent thumbnail reads collapse and the cache is bounded", async () => {
  let calls = 0;
  const cache = createPhotoCache(async id => { calls++; return id; }, 2);
  const a = "a".repeat(32), b = "b".repeat(32), c = "c".repeat(32);
  await Promise.all([cache.load(a), cache.load(a)]);
  assert.equal(calls, 1);
  await cache.load(b); await cache.load(c); await cache.load(a);
  assert.equal(calls, 4);
});
test("photo failures do not poison later reads or any cart/pricing state", async () => {
  let failed = true;
  const cache = createPhotoCache(async () => { if (failed) throw Error("503"); return "photo"; });
  await assert.rejects(cache.load("a".repeat(32)));
  const menu = { Tea: { price: 20, available: true, photo_id: "a".repeat(32) } };
  const cart = addCartLine([], "Tea");
  assert.equal(cartAmount(cart, menu), 20);
  assert.equal(menuRows(menu)[0].available, true);
  assert.equal(menuRows(menu)[0].photoId, "a".repeat(32));
  assert.deepEqual(Object.keys(cartPayload(cart)[0]), ["item", "qty", "mrp"]);
  failed = false;
  assert.equal(await cache.load("a".repeat(32)), "photo");
});
test("optional media requests cannot trigger global backend/auth failure handling", () => {
  const api = readFileSync(new URL("../src/api/index.js", import.meta.url), "utf8");
  assert.match(api, /if \(err.config\?\.optionalMedia\) return Promise.reject\(err\)/);
  assert.match(api, /responseType: "blob", timeout: 4000, noRetry: true, optionalMedia: true/);
  const image = readFileSync(new URL("../src/features/menu-photos/MenuPhoto.jsx", import.meta.url), "utf8");
  assert.match(image, /URL.revokeObjectURL/);
  assert.match(image, /IntersectionObserver/);
  assert.match(image, /onError=\{\(\) => setFailed\(key\)\}/);
  const catalog = readFileSync(new URL("../src/components/tabs/ClubSuiteTab.jsx", import.meta.url), "utf8");
  assert.match(catalog, /<Button native type="button" className="cf-action-btn cf-icon-action menu-photo-manage"/);
});
