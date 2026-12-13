import test from "node:test";
import assert from "node:assert/strict";
import { addCartLine, cartAmount, cartPayload, menuRows } from "../src/features/orders/cartModel.js";

test("one tap adds and repeated taps increment without mutating the prior cart", () => {
  const first = addCartLine([], "Tea"), second = addCartLine(first, "Tea");
  assert.equal(first[0].qty, 1); assert.equal(second[0].qty, 2); assert.equal(second.length, 1);
});
test("different notes remain separate item variants", () => {
  const first = [{ ...addCartLine([], "Tea")[0], notes: "Less sugar" }];
  const cart = addCartLine(first, "Tea"); assert.equal(cart.length, 2); assert.equal(cart[0].notes, "Less sugar");
});
test("quantity and line caps agree with server constraints", () => {
  const cart = [{ ...addCartLine([], "Tea")[0], qty: 100 }];
  assert.equal(addCartLine(cart, "Tea")[0].qty, 100);
  const full = Array.from({ length: 100 }, (_, i) => ({ id: String(i), item: String(i), qty: 1 }));
  assert.equal(addCartLine(full, "New item"), full);
});
test("legacy and object menu data are normalized fail-closed", () => {
  const rows = menuRows({ Tea: 20, Soda: { price: 30, available: true, low_stock: true }, Sold: { price: 40, available: false }, Broken: { price: "20" } });
  assert.equal(rows[0].available, true); assert.equal(rows[1].lowStock, true); assert.equal(rows[2].available, false); assert.equal(rows[3].valid, false);
});
test("subtotal uses menu prices and preserves the existing manual MRP plus 3 rule", () => {
  const cart = [...addCartLine([], "Tea"), ...addCartLine([], "QA Cigarettes", 15)];
  assert.equal(cartAmount(cart, { Tea: 20 }), 38);
});
test("send payload excludes UI IDs and new empty defaults for legacy intent compatibility", () => {
  assert.deepEqual(cartPayload(addCartLine([], "Tea")), [{ item: "Tea", qty: 1, mrp: null }]);
  const cart = [{ ...addCartLine([], "Tea")[0], notes: "Extra ice" }];
  assert.equal(cartPayload(cart)[0].notes, "Extra ice");
});
