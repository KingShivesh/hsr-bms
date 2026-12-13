import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { scanRenderedContrast } from "./rendered-contrast.mjs";

const base = "http://127.0.0.1:5197", api = "http://127.0.0.1:8017", out = "../docs/pos-fast-ordering-phase-2/browser";
const python = process.env.POS_QA_PYTHON || "/private/tmp/hsr-pos-audit-venv/bin/python";
await fs.mkdir(out, { recursive: true });
const report = { scope: "Disposable loopback QA only; no production access", checks: [], captures: [], feedback: [], errors: [], sessions: [] };
function seed(mode = "standard") {
  const r = spawnSync(python, ["-B", "scripts/seed-fast-ordering-qa.py", mode], { encoding: "utf8", env: { ...process.env, DATABASE_URL: "sqlite:////private/tmp/hsr-pos2-qa.db", PYTHONDONTWRITEBYTECODE: "1" } });
  assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout);
}
let browser, page;
const contexts = [];
async function session({ width = 1440, theme = "light", role = "staff", origin = base, fallback = false, video = false } = {}) {
  const response = await fetch(api + "/auth/login", { method: "POST", headers: { "Content-Type": "application/json", Connection: "close" }, body: JSON.stringify({ username: role, password: role === "admin" ? "admin123" : "staff123" }) });
  assert.equal(response.status, 200); const auth = await response.json();
  const context = await browser.newContext({ viewport: { width, height: width === 1440 ? 1000 : width === 375 ? 812 : 896 }, hasTouch: width < 768, isMobile: width < 768, reducedMotion: "reduce", ...(video ? { recordVideo: { dir: `${out}/recordings` } } : {}) });
  contexts.push(context);
  await context.addInitScript(({ auth, theme }) => { for (const key of ["token", "role", "username"]) localStorage.setItem(key, auth[key]); localStorage.setItem("theme", theme); }, { auth, theme });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (![base, "http://localhost:5197", api].includes(url.origin)) return route.abort();
    if (fallback && url.pathname === "/events/stream") return route.fulfill({ status: 503, json: { detail: "Local QA polling-only mode" } });
    return route.continue();
  });
  const p = await context.newPage(); p.setDefaultTimeout(15000); p.on("pageerror", err => report.errors.push(err.message));
  const call = async (method, path, body) => {
    const r = await fetch(api + path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth.token}`, "Idempotency-Key": crypto.randomUUID(), Connection: "close" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await r.json(); assert.ok(r.ok, JSON.stringify({ path, status: r.status, data })); return data;
  };
  return { page: p, context, origin, call };
}
const card = id => page.locator(".lf-table-card").filter({ has: page.locator(".lf-table-card-head strong", { hasText: new RegExp(`^${id.toUpperCase()}$`) }) });
async function floor(s) { await page.goto(s.origin + "/live-floor"); await card("t1").getByRole("button", { name: "Food", exact: true }).waitFor(); }
async function food(s) { await floor(s); await card("t1").getByRole("button", { name: "Food", exact: true }).click(); await page.getByRole("button", { name: "Add QA Tea", exact: true }).waitFor(); }
async function capture(name, theme, width) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${out}/${name}-${theme}-${width}.png`, animations: "disabled" });
  const geometry = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth - innerWidth,
    buttons: [...document.querySelectorAll(".fast-send-bar button")].map(b => { const r = b.getBoundingClientRect(); return { text: b.textContent, ...r.toJSON(), unobscured: b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) }; }),
    targets: [...document.querySelectorAll(".fast-ordering button,.fast-ordering summary,.fast-ordering input")].filter(b => b.getClientRects().length).map(b => ({ name: b.getAttribute("aria-label") || b.textContent, ...b.getBoundingClientRect().toJSON() })) }));
  assert.equal(geometry.overflow, 0);
  for (const b of geometry.buttons) { assert.ok(b.y >= 0 && b.bottom <= (width === 1440 ? 1000 : width === 375 ? 812 : 896), JSON.stringify(b)); assert.ok(b.unobscured); }
  assert.ok(geometry.targets.every(b => b.height >= 44 && b.width >= 44), JSON.stringify(geometry.targets.filter(b => b.height < 44 || b.width < 44)));
  const violations = await scanRenderedContrast(page, { theme, route: "/ordering", state: name, minimumContrast: 4.5, includeDisabled: true, viewportOnly: true });
  assert.deepEqual(violations, []);
  report.captures.push({ name, width, theme, ...geometry, violations: 0 });
}
async function addMeasured(name, quantity) {
  const button = page.getByRole("button", { name: `Add ${name}`, exact: true });
  await button.evaluate((button, qty) => {
    window.__orderFeedback = null;
    button.addEventListener("pointerdown", () => {
      const start = performance.now();
      const observer = new MutationObserver(() => {
        if (document.querySelector(".fast-send-bar > div > span")?.textContent.includes(`${qty} item`)) {
          observer.disconnect(); requestAnimationFrame(() => { window.__orderFeedback = performance.now() - start; });
        }
      }); observer.observe(document.querySelector(".fast-ordering"), { childList: true, subtree: true, characterData: true });
    }, { once: true });
  }, quantity);
  await button.click(); await page.waitForFunction(() => window.__orderFeedback !== null);
  report.feedback.push({ name, ms: Math.round(await page.evaluate(() => window.__orderFeedback) * 10) / 10 });
}
try {
  browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
  for (const width of [1440, 375, 414]) for (const theme of ["light", "dark"]) {
    seed(); const s = await session({ width, theme, video: width === 1440 && theme === "light" }); page = s.page;
    await food(s);
    await addMeasured("QA Tea", 1); await addMeasured("QA Fries", 2);
    await capture("two-item-cart", theme, width);
    const response = page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === "/sessions/t1/send-food");
    await page.getByRole("button", { name: "Send order", exact: true }).click();
    const sent = await (await response).json(); assert.equal(sent.food_total, 100); assert.equal(sent.items.length, 2);
    await page.locator(".lf-food-modal").waitFor({ state: "hidden" });
    report.sessions.push({ width, theme, flow: "Floor > Food > Tea > Fries > Send", taps: 4, total: sent.food_total });
    await page.goto(s.origin + "/cafe-pos"); await page.getByRole("button", { name: "Add QA Tea", exact: true }).waitFor();
    await capture("counter-empty", theme, width);
    await page.getByRole("button", { name: "Tickets & holds", exact: true }).click();
    await page.getByRole("button", { name: "Start preparing", exact: true }).waitFor(); await capture("ticket-new", theme, width);
    for (const name of ["Start preparing", "Mark ready", "Mark served"]) await page.getByRole("button", { name, exact: true }).click();
    await page.getByRole("button", { name: "Served", exact: true }).click(); await page.locator(".fast-ticket").waitFor(); await capture("ticket-served", theme, width);
    if (width === 1440 && theme === "light") report.recording = await page.video().path();
    await s.context.close();
  }
  report.checks.push("Both themes, 1440/375/414: four-tap two-item send, ticket progression, reachable 44px action bar, no overflow, strict contrast");

  seed(); let s = await session({ width: 375, theme: "dark", fallback: true }); page = s.page; await food(s);
  await page.getByRole("button", { name: "Favorite QA Coffee", exact: true }).click();
  await page.getByRole("button", { name: "Favorites", exact: true }).click(); assert.equal(await page.locator(".fast-product").count(), 1);
  await page.getByRole("button", { name: "All", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search menu", exact: true }).fill("QA Special 26");
  await page.getByRole("button", { name: "Add QA Special 26", exact: true }).waitFor();
  await page.getByRole("searchbox", { name: "Search menu", exact: true }).fill("QA Sold Out");
  assert.equal(await page.getByRole("button", { name: "Add QA Sold Out", exact: true }).isDisabled(), true);
  await page.getByRole("searchbox", { name: "Search menu", exact: true }).fill("QA Lime Soda"); await page.getByText("Low stock", { exact: true }).waitFor(); await capture("stock-warning", "dark", 375);
  await page.getByRole("searchbox", { name: "Search menu", exact: true }).fill("");
  await page.getByRole("button", { name: "Add QA Tea", exact: true }).click();
  await page.getByRole("button", { name: "Order (1)", exact: true }).click();
  await page.getByRole("button", { name: "Increase QA Tea", exact: true }).click();
  await page.getByRole("button", { name: "Remove QA Tea", exact: true }).click();
  await page.getByRole("button", { name: "Undo last cart change", exact: true }).click();
  await page.locator(".fast-notes summary").click(); await page.getByRole("textbox", { name: "Notes for QA Tea", exact: true }).fill("Less sugar; extra hot");
  await page.getByRole("button", { name: "Hold order", exact: true }).click();
  await page.getByRole("button", { name: "Resume order", exact: true }).waitFor(); await capture("held-ticket", "dark", 375);
  const held = (await s.call("GET", "/food/tickets?status=held")).tickets[0];
  assert.equal(held.items[0].qty, 2); assert.equal(held.items[0].notes, "Less sugar; extra hot");
  const floorState = await s.call("GET", "/sessions/live-floor"); assert.equal(floorState.floor.tables.find(row => row.id === "t1").session.food_total, 0);
  await page.reload(); await page.getByRole("button", { name: "Food", exact: true }).first().waitFor();
  await card("t1").getByRole("button", { name: "Food", exact: true }).click(); await page.getByRole("button", { name: "Unfavorite QA Coffee", exact: true }).waitFor(); await page.getByRole("button", { name: "Tickets & holds", exact: true }).click();
  await page.getByRole("button", { name: "Resume order", exact: true }).click(); await page.getByRole("button", { name: "Send order", exact: true }).click();
  await page.locator(".lf-food-modal").waitFor({ state: "hidden" });
  const resumed = (await s.call("GET", "/food/tickets?status=new")).tickets[0];
  assert.equal(resumed.id, held.id); assert.equal(resumed.items[0].notes, "Less sugar; extra hot"); assert.equal(resumed.items[0].qty, 2);
  await card("t1").getByRole("button", { name: "Food", exact: true }).click();
  await page.getByRole("button", { name: "Add QA Cigarettes", exact: true }).click();
  await page.getByRole("spinbutton", { name: "Cigarette MRP", exact: true }).fill("15");
  await page.getByRole("button", { name: "Add item", exact: true }).click(); await page.getByRole("button", { name: "Send order", exact: true }).click();
  await page.locator(".lf-food-modal").waitFor({ state: "hidden" });
  assert.equal((await s.call("GET", "/sessions/live-floor")).floor.tables[0].session.food_total, 58);
  report.checks.push("Stream forced 503: search beyond first 24, favorites, OOS disabled, low stock, steppers/remove/Undo, persisted unbilled hold across reload, resume/send same ticket with notes");
  await s.context.close();

  seed(); s = await session({ width: 414, theme: "dark" }); page = s.page;
  await page.goto(s.origin + "/cafe-pos"); await page.getByRole("button", { name: "Add QA Tea", exact: true }).waitFor();
  let counterPosts = 0; page.on("request", r => { if (r.method() === "POST" && new URL(r.url()).pathname === "/food/send") counterPosts++; });
  for (const method of ["Cash", "UPI", "Card"]) {
    await page.getByRole("textbox", { name: "Counter customer name", exact: true }).fill(`QA ${method} Guest`);
    await page.getByRole("button", { name: "Add QA Tea", exact: true }).click();
    await page.getByRole("button", { name: method, exact: true }).click();
    const response = page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === "/food/send");
    await page.getByRole("button", { name: `Collect ${method} & send`, exact: true }).evaluate(b => { b.click(); b.click(); });
    const saved = await (await response).json(); assert.equal(saved.total, 20); assert.equal(saved.payment_method, method);
    await page.locator(".fast-send-bar").getByText(new RegExp(`${method} collected`)).waitFor();
    await page.waitForFunction(() => !document.querySelector('.fast-ordering button[aria-busy="true"]'));
    await capture(`counter-sent-${method.toLowerCase()}`, "dark", 414);
  }
  assert.equal(counterPosts, 3); report.counter = { modes: ["Cash", "UPI", "Card"], attemptedDoubleClicks: 3, requests: counterPosts };
  report.checks.push("Counter Cash/UPI/Card: correct saved payment, visible authoritative confirmation; double clicks send only one POST each");
  await s.context.close();

  seed(); s = await session({ width: 375, theme: "dark" }); page = s.page; await food(s);
  await page.getByRole("button", { name: "Add QA Tea", exact: true }).click();
  await page.route("**/sessions/t1/send-food", route => route.fulfill({ status: 404, json: { detail: "Not Found" } }), { times: 1 });
  await page.getByRole("button", { name: "Send order", exact: true }).click();
  await page.getByText(/ordering update is not ready/).waitFor();
  assert.equal((await s.call("GET", "/sessions/live-floor")).floor.tables[0].session.food_total, 0);
  await page.getByRole("button", { name: "Order (1)", exact: true }).waitFor();
  report.checks.push("Unsupported backend simulated by send-route 404: no charge and cart retained, not silent notes loss");
  await s.context.close();

  seed(); s = await session({ width: 414, theme: "light" }); page = s.page; await food(s);
  await page.getByRole("button", { name: "Add QA Tea", exact: true }).click();
  const keys = [];
  await page.route("**/sessions/t1/send-food", async route => { keys.push(route.request().headers()["idempotency-key"]); const response = await route.fetch(); assert.equal(response.status(), 200); await route.abort("failed"); }, { times: 1 });
  await page.getByRole("button", { name: "Send order", exact: true }).click();
  await page.getByText(/Send unconfirmed/).waitFor();
  assert.equal(await page.getByRole("button", { name: "Add QA Fries", exact: true }).isDisabled(), true);
  await capture("uncertain-send", "light", 414);
  const retry = page.waitForRequest(r => r.method() === "POST" && new URL(r.url()).pathname === "/sessions/t1/send-food");
  await page.getByRole("button", { name: "Retry unchanged order", exact: true }).click(); keys.push((await retry).headers()["idempotency-key"]);
  await page.locator(".lf-food-modal").waitFor({ state: "hidden" }); assert.equal(keys[0], keys[1]);
  assert.equal((await s.call("GET", "/food/tickets?status=new")).tickets.length, 1);
  assert.equal((await s.call("GET", "/sessions/live-floor")).floor.tables[0].session.food_total, 20);
  report.lostResponse = { sameRequestKey: true, tickets: 1, foodTotal: 20 };
  report.checks.push("Real QA server accepted send, browser lost response: edits locked; unchanged retry replayed one charge/one ticket");
  await s.context.close();

  seed(); const a = await session({ origin: base }), b = await session({ origin: "http://localhost:5197" });
  page = b.page; await page.goto(b.origin + "/cafe-pos"); await page.getByRole("button", { name: "Tickets & holds", exact: true }).click(); await page.getByText("No tickets here", { exact: true }).waitFor();
  const start = Date.now(); await a.call("POST", "/food/order", { customer_name: "QA Separate Counter", items: [{ item: "QA Tea", qty: 1 }] });
  await page.getByRole("button", { name: "Start preparing", exact: true }).waitFor({ timeout: 18000 });
  report.propagation = { origins: [a.origin, b.origin], ms: Date.now() - start, mechanism: "15s light polling, not new SSE" };
  await a.context.close(); await b.context.close();
  report.checks.push("Two origin-isolated sessions: new ticket propagates through light polling");
  seed(); const owner = await session({ role: "admin" }), observer = await session({ origin: "http://localhost:5197", width: 375, theme: "dark" });
  await owner.call("POST", "/settings/menu/update", { old_name: "QA Lime Soda", new_name: "QA Lime Soda", price: 50, category: "Cold Beverages", low_stock: false });
  page = observer.page; await food(observer); await page.getByRole("searchbox", { name: "Search menu", exact: true }).fill("QA Lime Soda");
  assert.equal(await page.getByText("Low stock", { exact: true }).count(), 0);
  page = owner.page; await page.goto(owner.origin + "/inventory"); await page.getByRole("button", { name: "Edit QA Lime Soda", exact: true }).click();
  await page.getByRole("dialog").getByText("Low stock", { exact: true }).click();
  assert.equal(await page.getByRole("checkbox", { name: "Low stock", exact: true }).isChecked(), true);
  const stockStart = Date.now(); await page.getByRole("button", { name: "Save Menu Item", exact: true }).click();
  page = observer.page; await page.getByText("Low stock", { exact: true }).waitFor({ timeout: 18000 });
  report.stockPropagation = { ms: Date.now() - stockStart, mechanism: "Owner Inventory edit -> origin-isolated Staff picker light poll" };
  await owner.context.close(); await observer.context.close();
  report.checks.push("Actual Inventory UI low-stock flag reaches a separate Staff origin through light polling");
  assert.deepEqual(report.errors, []);
} catch (error) {
  report.error = error.message; process.exitCode = 1; console.error(error);
  if (page && !page.isClosed()) await page.screenshot({ path: `${out}/failure.png`, animations: "disabled" });
} finally {
  for (const context of contexts) await context.close().catch(() => {});
  await browser?.close(); report.cleanup = seed("cleanup");
  await fs.writeFile(`${out}/results.json`, JSON.stringify(report, null, 2));
}
console.log(JSON.stringify({ checks: report.checks, error: report.error, captures: report.captures.length, feedback: report.feedback, propagation: report.propagation }));
