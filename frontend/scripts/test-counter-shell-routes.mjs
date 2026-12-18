import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import counterShell from "../counterShell.js";
import { PAGE_TO_ROUTE, LEGACY_ROUTES } from "../src/navigation.js";

function fixture() {
  const handlers = new Map(), matches = [], emitted = [];
  counterShell().generateBundle.call({ emitFile: file => emitted.push(file) }, {}, {
    "index.html": {}, "assets/index-qa.js": {}, "assets/qa.woff2": {},
  });
  const shell = { localStaticShell: true };
  vm.runInNewContext(emitted[0].source, {
    self: { location: { origin: "https://hsr.example" }, addEventListener: (name, handler) => handlers.set(name, handler) },
    URL, Set, AbortController, setTimeout, clearTimeout,
    fetch: async () => { throw new Error("QA offline"); },
    caches: { match: async (path, options) => { matches.push({ path, options }); return shell; } },
    Response: { error: () => ({ error: true }) },
  });
  const request = async (path, { method = "GET", mode = "navigate", origin = "https://hsr.example" } = {}) => {
    let response;
    handlers.get("fetch")({ request: { url: origin + path, method, mode }, respondWith: value => { response = value; } });
    return response === undefined ? undefined : await response;
  };
  return { request, matches, shell };
}

for (const route of new Set(["/", "/login", ...Object.values(PAGE_TO_ROUTE), ...Object.keys(LEGACY_ROUTES)])) {
  test(`offline shell handles ${route} with query and anchor`, async () => {
    const { request, matches, shell } = fixture();
    assert.equal(await request(route + "?table=t2&action=checkout#bill"), shell);
    assert.equal(matches.length, 1);
    assert.equal(matches[0].path, "/index.html");
  });
}
test("API, unknown routes, cross-origin and mutation requests are not intercepted", async () => {
  const { request, matches } = fixture();
  assert.equal(await request("/auth/login", { method: "POST" }), undefined);
  assert.equal(await request("/floor", { method: "POST" }), undefined);
  assert.equal(await request("/floor", { origin: "https://other.example" }), undefined);
  assert.equal(await request("/settings/menu", { mode: "cors" }), undefined);
  assert.equal(await request("/unknown-page"), undefined);
  assert.equal(matches.length, 0);
});
