import assert from "node:assert/strict";
import test from "node:test";
import { passwordIssue, validateLoginForm } from "../src/features/account/loginForm.js";
import { applyReplacementSession, beginCredentialTransition, deferCredentialExpiry, endCredentialTransition } from "../src/auth/sessionTransition.js";

const valid = { current_password: "QA Current Password", username: "", password: "QA Replacement Password!", confirm_password: "QA Replacement Password!", acknowledged: false };
test("approved eight-character passwords pass without changing the login ID", () => {
  for (const password of ["admin123", "staff123"]) {
    assert.deepEqual(validateLoginForm({ ...valid, password, confirm_password: password }), {});
  }
  assert.ok(passwordIssue("seven12"));
});
test("optional login ID and long passphrases are accepted", () => {
  assert.deepEqual(validateLoginForm(valid), {});
  assert.deepEqual(validateLoginForm({ ...valid, username: "qa.owner-2" }), {});
});
test("client validation covers confirmation, ID syntax and byte limits", () => {
  assert.ok(validateLoginForm({ ...valid, current_password: "" }).current_password);
  assert.ok(validateLoginForm({ ...valid, username: "bad name" }).username);
  assert.ok(validateLoginForm({ ...valid, confirm_password: "different" }).confirm_password);
  assert.ok(passwordIssue("short"));
  assert.ok(passwordIssue("a".repeat(20)));
  assert.ok(passwordIssue("QA \u00e9".repeat(25)));
});
test("affected-device acknowledgement and local pending-order checks apply", () => {
  assert.ok(validateLoginForm(valid, { requiresAcknowledgement: true }).form);
  assert.deepEqual(validateLoginForm({ ...valid, acknowledged: true }, { requiresAcknowledgement: true }), {});
  assert.ok(validateLoginForm(valid, { pendingOrders: true }).form);
});
function storage(values) {
  const data = new Map(Object.entries(values));
  return { data, getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
}
test("replacement session is saved before delayed old-session failures run", () => {
  const s = storage({ token: "old" });
  const transition = beginCredentialTransition("old");
  let expired = false, notified = false;
  assert.equal(deferCredentialExpiry("old", () => { if (s.getItem("token") === "old") expired = true; }), true);
  applyReplacementSession(s, "old", { token: "new", role: "admin", username: "qa.owner" }, () => { notified = true; });
  endCredentialTransition(transition);
  assert.equal(expired, false);
  assert.equal(notified, true);
  assert.equal(s.getItem("token"), "new");
  assert.deepEqual([...s.data.keys()].sort(), ["role", "token", "username"]);
});
test("a real session expiry is delivered after a failed credential request", () => {
  const transition = beginCredentialTransition("old");
  let expired = false;
  deferCredentialExpiry("old", () => { expired = true; });
  assert.throws(() => beginCredentialTransition("old"), /already in progress/);
  endCredentialTransition(transition);
  assert.equal(expired, true);
  assert.equal(deferCredentialExpiry("old", () => {}), false);
});
test("late success cannot sign a logged-out or different account back in", () => {
  const s = storage({ token: "different" });
  assert.equal(applyReplacementSession(s, "old", { token: "new" }, () => { throw Error("must not notify"); }), false);
  assert.equal(s.getItem("token"), "different");
});
