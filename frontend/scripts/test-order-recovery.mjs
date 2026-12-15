import assert from "node:assert/strict";
import test from "node:test";
import { createOrderRecovery, draftTarget } from "../src/features/orders/orderRecovery.js";

test("drawer-close and remote replacement cannot erase or redirect a table draft", () => {
  const original = { target: "table", table_id: "t1", session_key: "original", player_name: "" };
  assert.deepEqual(draftTarget(original, { target: "table", table_id: "", session_key: undefined }, true), original);
  assert.equal(draftTarget(original, { ...original, session_key: "replacement" }).session_key, "original");
  assert.equal(draftTarget(original, { ...original, player_name: "QA" }, true).player_name, "QA");
  assert.equal(draftTarget(original, { ...original, table_id: "t2", session_key: "selected" }).session_key, "selected");
});

function fixture() {
  let clock = 1000000, online = true, serial = 0, fail = null;
  const values = new Map(), posts = [], receipts = new Map();
  const storage = { get length() { return values.size; }, key: i => [...values.keys()][i], getItem: key => values.get(key) ?? null, setItem(key, value) { if (fail === "write") throw Error("Quota blocked"); values.set(key, value); }, removeItem: key => values.delete(key) };
  let responseError = null, loseResponse = false;
  const options = { storage, prefix: "qa:staff:", now: () => clock, uuid: () => String(++serial).padStart(32, "0"), canSend: () => online,
    send: async request => { posts.push(request); if (responseError) throw responseError; if (!receipts.has(request.key)) receipts.set(request.key, { id: receipts.size + 1, total: request.metadata.expected_total, ticket: { id: request.key } }); if (loseResponse) { loseResponse = false; throw Error("Lost reply"); } return receipts.get(request.key); },
  };
  const store = createOrderRecovery(options);
  const draft = id => store.saveDraft({ id, tab: "tab", scope: "cafe", target: { target: "counter", customer_name: "QA", payment_method: "Cash" }, cart: [{ id: "line", item: "Tea", qty: 2, mrp: null, notes: "Less sugar" }] });
  return { store, draft, storage, values, posts, receipts, options, tick: ms => { clock += ms; }, offline: () => { online = false; }, online: () => { online = true; }, failWrites: () => { fail = "write"; }, lose: () => { loseResponse = true; }, reject: status => { responseError = { response: { status }, userMessage: `Rejected ${status}` }; } };
}
test("draft survives recreation; no draft is auto-sent", async () => { const f = fixture(); f.draft("one"); const fresh = createOrderRecovery(f.options); assert.equal(fresh.read("one").cart[0].notes, "Less sugar"); await fresh.flush(); assert.equal(f.posts.length, 0); });
test("offline send freezes original data, survives restart and syncs once", async () => { const f = fixture(); f.draft("one"); f.offline(); const first = f.store.enqueue("one", 40); await f.store.flush(); assert.equal(f.posts.length, 0); f.store.saveDraft({ ...first, cart: [], target: { target: "counter", customer_name: "Wrong" } }); assert.equal(f.store.read("one").cart.length, 1); f.online(); const fresh = createOrderRecovery(f.options); await fresh.flush(); await fresh.flush(); assert.equal(f.posts.length, 1); assert.equal(fresh.read("one").status, "done"); assert.equal(f.posts[0].target.customer_name, "QA"); });
test("accepted lost response + recreation replays one receipt with same key", async () => { const f = fixture(); f.draft("one"); f.store.enqueue("one", 40); f.lose(); await f.store.attempt("one"); assert.equal(f.receipts.size, 1); f.tick(2000); const fresh = createOrderRecovery(f.options); await fresh.flush(); assert.equal(fresh.read("one").status, "done"); assert.equal(f.posts[0].key, f.posts[1].key); assert.equal(f.receipts.size, 1); });
test("double click and repeated flush collapse into one in-flight attempt", async () => { const f = fixture(); f.draft("one"); const first = f.store.enqueue("one", 40); assert.equal(f.store.enqueue("one", 999).request.key, first.request.key); await Promise.all([f.store.attempt("one"), f.store.attempt("one"), f.store.flush()]); assert.equal(f.posts.length, 1); });
test("unknown orders cannot clear or change payload, including after reload", async () => { const f = fixture(); f.draft("one"); f.store.enqueue("one", 40); assert.throws(() => f.store.remove("one")); assert.throws(() => f.store.revise("one")); });
test("definite rejection requires explicit review, retaining draft identity", async () => { for (const code of [400, 403, 404, 409, 422]) { const f = fixture(); f.draft("one"); const old = f.store.enqueue("one", 40).request.key; f.reject(code); await f.store.flush(); assert.equal(f.store.read("one").status, "rejected"); await f.store.flush(); assert.equal(f.posts.length, 1); f.store.revise("one"); assert.equal(f.store.enqueue("one", 40).request.key, old); } });
test("auth loss never automatically loops; same-account explicit retry required", async () => { const f = fixture(); f.draft("one"); f.store.enqueue("one", 40); f.reject(401); await f.store.flush(); assert.equal(f.store.read("one").status, "auth"); await f.store.flush(); assert.equal(f.posts.length, 1); });
test("Saved feedback fires only after acknowledgement is durable, once", async () => {
  const f = fixture(); f.draft("one"); let confirmed = 0;
  const store = createOrderRecovery({ ...f.options, onConfirmed: row => { assert.equal(store.read(row.id).status, "done"); confirmed++; } });
  store.enqueue("one", 40); await store.flush(); await store.attempt("one", true); assert.equal(confirmed, 1);
});
test("an existing-key payload conflict remains frozen, not editable", async () => {
  const f = fixture(); f.draft("one"); const store = createOrderRecovery({ ...f.options, send: async () => { throw { response: { status: 409 }, userMessage: "This request ID was already used for different details." }; } });
  store.enqueue("one", 40); await store.flush(); assert.equal(store.read("one").status, "review"); assert.throws(() => store.revise("one"));
});
test("automatic retries bounded and stale submits require review", async () => { const f = fixture(); f.draft("one"); f.store.enqueue("one", 40); f.reject(503); for (let i = 0; i < 8; i++) { await f.store.flush(); f.tick(15000); } assert.equal(f.posts.length, 5); assert.equal(f.store.read("one").status, "review"); const g = fixture(); g.draft("stale"); g.store.enqueue("stale", 40); g.tick(300001); await g.store.flush(); assert.equal(g.posts.length, 0); assert.equal(g.store.read("stale").status, "review"); });
test("persistence failure prevents first send; corrupt data is retained", async () => { const f = fixture(); f.draft("one"); f.failWrites(); assert.throws(() => f.store.enqueue("one", 40)); await f.store.flush(); assert.equal(f.posts.length, 0); const g = fixture(); g.values.set("qa:staff:corrupt", "{bad"); assert.throws(() => g.store.list()); assert.equal(g.values.get("qa:staff:corrupt"), "{bad"); });
test("different identities cannot read or send each other's drafts", async () => { const f = fixture(); f.draft("one"); f.store.enqueue("one", 40); const other = createOrderRecovery({ ...f.options, prefix: "qa:other:" }); assert.deepEqual(other.list(), []); await other.flush(); assert.equal(f.posts.length, 0); });
test("a stale suspended tab cannot turn a cleared completed draft into a new charge", async () => {
  const f = fixture(), snapshot = f.draft("one"); f.store.enqueue("one", 40); await f.store.flush(); f.store.remove("one");
  f.tick(1000); f.store.saveDraft(snapshot); f.store.enqueue("one", 40); await f.store.flush();
  assert.equal(f.posts[0].key, f.posts[1].key); assert.equal(f.receipts.size, 1);
});
test("the unresolved cap cannot be bypassed by retrying a volatile draft", () => {
  const f = fixture(); for (let i = 0; i < 50; i++) f.draft(`saved-${i}`);
  assert.throws(() => f.draft("extra"), /50 saved/); assert.throws(() => f.draft("extra"), /50 saved/);
  assert.equal([...f.values.keys()].length, 50); assert.equal(f.posts.length, 0);
});
test("receipt acknowledgement is durable; identical next sale is a new intent", async () => { const f = fixture(); f.draft("one"); f.store.enqueue("one", 40); await f.store.flush(); const fresh = createOrderRecovery(f.options); await fresh.attempt("one", true); assert.equal(f.posts.length, 1); f.store.remove("one"); f.draft("two"); f.store.enqueue("two", 40); await f.store.flush(); assert.equal(f.receipts.size, 2); });
