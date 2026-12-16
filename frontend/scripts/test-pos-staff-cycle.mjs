import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { spawnSync, execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { scanRenderedContrast } from "./rendered-contrast.mjs";

const base = "http://127.0.0.1:5206", api = "http://127.0.0.1:8026";
const database = "/private/tmp/hsr-pos6-qa.db", output = "../docs/pos-staff-phase-6/cycles";
const python = process.env.POS_QA_PYTHON || "/private/tmp/hsr-pos5-release-venv/bin/python";
const report = { scope: "Automated warm-local browser times, not human task timings. Disposable Phase 6 database only; external requests blocked; SSE forced unavailable with REST up.", cases: [], errors: [], apiTimings: [] };
await fs.mkdir(output, { recursive: true });
const seed = mode => {
  const result = spawnSync(python, ["-B", "scripts/seed-fast-checkout-qa.py", mode], { encoding: "utf8", env: { ...process.env, DATABASE_URL: `sqlite:///${database}`, APP_ENV: "development", SECRET_KEY: "phase6-local-qa-secret-at-least-32-characters" } });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};
const rows = query => JSON.parse(execFileSync("sqlite3", ["-json", database, query], { encoding: "utf8" }));
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
let context, page;
try {
  for (const width of [1440, 375, 414]) for (const theme of ["light", "dark"]) for (const method of ["Cash", "UPI", "Credit"]) {
    seed("cycle");
    const response = await fetch(api + "/auth/login", { method: "POST", headers: { "Content-Type": "application/json", Connection: "close" }, body: JSON.stringify({ username: "staff", password: "staff123" }) });
    assert.equal(response.status, 200);
    const auth = await response.json();
    const row = { width, theme, method, flows: [], requests: [], passed: false };
    report.cases.push(row);
    context = await browser.newContext({ viewport: { width, height: width === 1440 ? 1000 : width === 375 ? 812 : 896 }, isMobile: width < 768, hasTouch: width < 768, timezoneId: "Asia/Kolkata", reducedMotion: "reduce" });
    await context.addInitScript(({ auth, theme }) => { for (const key of ["token", "role", "username"]) localStorage.setItem(key, auth[key]); localStorage.setItem("theme", theme); }, { auth, theme });
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      if (![base, api].includes(url.origin)) return route.abort();
      if (url.pathname === "/events/stream") return route.fulfill({ status: 503, json: { detail: "Polling-only QA" } });
      return route.continue();
    });
    page = await context.newPage(); page.setDefaultTimeout(20000);
    page.on("pageerror", error => report.errors.push(error.message));
    page.on("request", request => { if (new URL(request.url()).origin === api && request.method() === "POST") row.requests.push({ path: new URL(request.url()).pathname, key: request.headers()["idempotency-key"] || null }); });
    page.on("requestfinished", request => { if (new URL(request.url()).origin === api && request.method() === "POST") report.apiTimings.push({ width, theme, method, path: new URL(request.url()).pathname, responseEndMs: request.timing().responseEnd }); });
    const card = id => page.locator(".lf-table-card").filter({ has: page.locator(".lf-table-card-head strong", { hasText: new RegExp(`^${id}$`, "i") }) });
    await page.goto(base + "/live-floor"); await card("t1").getByRole("button", { name: "Start Session", exact: true }).waitFor(); await page.evaluate(() => document.fonts.ready);
    let taps = 0, inspectionMs = 0;
    const tap = async locator => { await locator.click(); taps++; };
    const flow = async (name, target, task) => {
      const previous = taps, previousInspection = inspectionMs, start = performance.now(); await task();
      row.flows.push({ name, targetTaps: target, taps: taps - previous, warmLocalMs: Math.round(performance.now() - start - (inspectionMs - previousInspection)), excludedInspectionMs: Math.round(inspectionMs - previousInspection), targetMet: target === null ? null : taps - previous <= target });
    };
    await flow("start-session", 1, async () => {
      const result = page.waitForResponse(r => new URL(r.url()).pathname === "/sessions/start" && r.request().method() === "POST");
      await tap(card("t1").getByRole("button", { name: "Start Session", exact: true })); assert.equal((await result).status(), 200);
      await card("t1").getByRole("button", { name: "Pause", exact: true }).waitFor();
    });
    const sessionKey = rows("SELECT session_key FROM active_sessions WHERE table_id='t1';")[0].session_key;
    for (const name of ["Pause", "Resume"]) await flow(name.toLowerCase(), 1, async () => {
      const result = page.waitForResponse(r => new URL(r.url()).pathname === "/sessions/pause/t1" && r.request().method() === "POST");
      await tap(card("t1").getByRole("button", { name, exact: true })); assert.equal((await result).status(), 200);
      await card("t1").getByRole("button", { name: name === "Pause" ? "Resume" : "Pause", exact: true }).waitFor();
    });
    await flow("add-food-two-items", 4, async () => {
      await tap(card("t1").getByRole("button", { name: "Food", exact: true }));
      await tap(page.getByRole("button", { name: "Add QA Checkout Tea", exact: true }));
      await tap(page.getByRole("button", { name: "Add QA Checkout Coffee", exact: true }));
      const result = page.waitForResponse(r => new URL(r.url()).pathname === "/sessions/t1/send-saved-food" && r.request().method() === "POST");
      await tap(page.getByRole("button", { name: "Send order", exact: true })); assert.equal((await result).status(), 200);
      await page.locator(".lf-food-modal").waitFor({ state: "hidden" });
      assert.equal(rows("SELECT food_total FROM active_sessions WHERE table_id='t1';")[0].food_total, 60);
    });
    await flow("move-table", 3, async () => {
      await tap(card("t1").locator(".lf-table-card-head strong"));
      await tap(page.getByRole("group", { name: "Destination table" }).getByRole("button", { name: /T2/ }));
      const result = page.waitForResponse(r => new URL(r.url()).pathname === "/sessions/transfer/t1" && r.request().method() === "POST");
      await tap(page.getByRole("button", { name: "Move Session", exact: true })); assert.equal((await result).status(), 200);
      await page.locator(".lf-detail-drawer").waitFor({ state: "hidden" });
      await card("t2").getByRole("button", { name: "Pause", exact: true }).waitFor();
      assert.equal(rows("SELECT session_key FROM active_sessions WHERE table_id='t2';")[0].session_key, sessionKey);
    });
    await flow(`checkout-${method.toLowerCase()}`, { Cash: 3, UPI: 4, Credit: 5 }[method], async () => {
      await tap(card("t2").getByRole("button", { name: "End", exact: true }));
      const primary = page.locator(".fc-footer button").last(); await primary.waitFor();
      await page.waitForFunction(() => !!document.querySelector(".fc-total strong") && !document.querySelector(".fc-footer button:last-child")?.disabled);
      if (method !== "Cash") await tap(page.locator(".fc-methods").getByRole("button", { name: method, exact: true }));
      if (method === "Credit") {
        const member = page.getByRole("combobox"); await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "combobox");
        await member.fill("QA Checkout"); await tap(page.getByRole("option", { name: /QA Checkout Member/ }));
      }
      await page.waitForFunction(() => !document.querySelector(".fc-footer button:last-child")?.disabled);
      const result = page.waitForResponse(r => new URL(r.url()).pathname === "/sessions/checkout/t2" && r.request().method() === "POST");
      await tap(primary); const saved = await result; assert.equal(saved.status(), 200); const receipt = await saved.json();
      assert.equal(receipt.session_key, sessionKey); assert.equal(receipt.payment_method, method); assert.equal(receipt.payment_status, method === "Credit" ? "credit" : "paid"); assert.equal(receipt.famt, 60);
      row.receipt = { sessionKey, total: receipt.tot, food: receipt.famt, method: receipt.payment_method, status: receipt.payment_status };
      await page.getByRole("article", { name: "Receipt preview" }).waitFor();
      const inspectionStart = performance.now();
      row.receiptContrast = await scanRenderedContrast(page, { theme, route: "/live-floor", state: `cycle-${method}`, minimumContrast: 4.5, includeDisabled: true, viewportOnly: true });
      assert.deepEqual(row.receiptContrast, []);
      await page.screenshot({ path: `${output}/receipt-${method.toLowerCase()}-${theme}-${width}.png` });
      inspectionMs += performance.now() - inspectionStart;
      await tap(page.getByRole("button", { name: "Next", exact: true }));
      await card("t2").getByRole("button", { name: "Start Session", exact: true }).waitFor();
    });
    row.ledger = rows("SELECT (SELECT count(*) FROM transactions) AS transactions,(SELECT count(*) FROM payments) AS payments,(SELECT count(*) FROM credit_ledger) AS credits,(SELECT count(*) FROM active_sessions) AS open_sessions,(SELECT coalesce(sum(current_balance),0) FROM members) AS debt;")[0];
    assert.equal(row.ledger.transactions, 1); assert.equal(row.ledger.payments, method === "Credit" ? 0 : 1); assert.equal(row.ledger.credits, method === "Credit" ? 1 : 0); assert.equal(row.ledger.open_sessions, 0); assert.equal(row.ledger.debt, method === "Credit" ? row.receipt.total : 0);
    for (const path of ["/sessions/start", "/sessions/t1/send-saved-food", "/sessions/transfer/t1", "/sessions/checkout/t2"]) assert.equal(row.requests.filter(r => r.path === path).length, 1, path);
    assert.ok(row.flows.every(f => f.targetMet));
    row.overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.equal(row.overflow, 0);
    await page.screenshot({ path: `${output}/completed-${method.toLowerCase()}-${theme}-${width}.png` });
    row.passed = true; console.log(JSON.stringify({ width, theme, method, passed: true, flows: row.flows, ledger: row.ledger }));
    await context.close(); context = null;
  }
  assert.deepEqual(report.errors, []);
} catch (error) {
  report.error = error.stack;
  report.errorCause = error.cause ? { name: error.cause.name, code: error.cause.code, message: error.cause.message } : null;
  if (page && !page.isClosed()) await page.screenshot({ path: `${output}/failure.png` }).catch(() => {});
  process.exitCode = 1;
} finally {
  await context?.close(); await browser.close(); report.cleanup = seed("cleanup");
  await fs.writeFile(`${output}/results.json`, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ cycles: report.cases.length, passed: report.cases.filter(c => c.passed).length, error: report.error, cleanup: report.cleanup.totalRows }));
}
