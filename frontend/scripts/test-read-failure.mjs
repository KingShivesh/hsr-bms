import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("DISPOSABLE QA: financial-client must block merge", () => {
  assert.fail("Intentional enforcement test; never merge this QA branch");
});

const source = async path => readFile(new URL(`../src/${path}`, import.meta.url), "utf8");

test("Floor retains its snapshot independently of read errors", async () => {
  const floor = await source("features/live-floor/LiveFloor.jsx");
  assert.match(floor, /\{!!floor && \(/);
  assert.doesNotMatch(floor, /!loading && !error &&/);
  assert.match(floor, /if \(canUseFloor\.current\) frozenTick\.current = tickRef\.current/);
  assert.match(floor, /readOnly \? frozenTick\.current : tick/);
  assert.match(floor, /readOnly=\{readOnly\}/);
  assert.match(floor, /Last successful update:/);
});

test("failed-read protection survives retry until a successful response", async () => {
  for (const path of ["features/live-floor/LiveFloor.jsx", "features/bookings/BookingsPage.jsx"]) {
    const body = await source(path);
    const start = body.search(/const load(?:Floor|Bookings) =/);
    const load = body.slice(start, body.indexOf("useEffect", start));
    assert.ok(load.indexOf('setError("")') > load.indexOf("await get"));
    assert.match(load, /setVerified\(false\)/);
    assert.match(load, /setVerified\(true\)/);
    assert.match(load, /version !== .*\.current/);
  }
});

test("booking failure is not a confirmed empty list or current availability", async () => {
  const bookings = await source("features/bookings/BookingsPage.jsx");
  assert.match(bookings, /\) : !verified \? \(/);
  assert.match(bookings, /This does not mean there are no bookings/);
  assert.match(bookings, /Availability unconfirmed/);
  assert.match(bookings, /if \(!verified \|\| floorReadOnly/);
  assert.match(bookings, /disabled=\{!verified \|\| !!busy/);
});

test("read-only cards cannot start, order, pause, checkout or keyboard-open", async () => {
  const card = await source("features/live-floor/TableCard.jsx");
  assert.match(card, /aria-disabled=\{isMaintenance \|\| readOnly\}/);
  assert.match(card, /if \(readOnly\) return;/);
  assert.match(card, /onClick=\{\(\) => !readOnly/);
  assert.match(card, /disabled=\{readOnly \|\| isMaintenance \|\| busy\}/);
  assert.equal((card.match(/disabled=\{busy \|\| readOnly\}/g) || []).length, 3);
});

test("stale-floor checkout blocks new payments but preserves uncertain replay and receipt exit", async () => {
  const checkout = await source("features/checkout/CheckoutPanel.jsx");
  assert.match(checkout, /if\(readOnly && !frozen\.current\)return;/);
  assert.match(checkout, /disabled=\{!uncertain&&\(readOnly\|\|/);
  assert.match(checkout, /<Button variant="primary" onClick=\{onClose\}>Next<\/Button>/);
});
