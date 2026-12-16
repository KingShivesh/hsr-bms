import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { spawnSync, execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { scanRenderedContrast } from "./rendered-contrast.mjs";

const stage = process.argv[2] || "after", base = `http://127.0.0.1:${stage === "before" ? 5204 : 5203}`, api = "http://127.0.0.1:8023";
assert.ok(["before", "after"].includes(stage));
const out = "../docs/pos-resilience-phase-5", python = "/private/tmp/hsr-pos-audit-venv/bin/python";
const selection = process.env.POS5_CASES || "all";
const widths = JSON.parse(process.env.POS5_WIDTHS || "[1440,375,414]"), themes = JSON.parse(process.env.POS5_THEMES || '["light","dark"]');
const suffix = process.env.POS5_REPORT_SUFFIX || ""; assert.match(suffix, /^[a-z0-9-]*$/);
const report = { stage, matrixRequested: { widths, themes }, scope: "Disposable local Phase 5 only; external requests blocked", checks: [], captures: [], feedback: [], apiTimings: [], errors: [] };
await fs.mkdir(`${out}/${stage}`, { recursive: true });
const seed = (mode = "seed") => { const result = spawnSync(python, ["-B", "scripts/seed-pos-resilience-qa.py", mode], { encoding: "utf8", env: { ...process.env, DATABASE_URL: "sqlite:////private/tmp/hsr-pos5-qa.db", APP_ENV: "development", SECRET_KEY: "local-only-pos-resilience-secret-at-least-32-characters" } }); assert.equal(result.status, 0, result.stderr); return JSON.parse(result.stdout); };
const sql = query => execFileSync("sqlite3", ["-json", "/private/tmp/hsr-pos5-qa.db", query], { encoding: "utf8" });
const ledger = () => JSON.parse(sql("SELECT (SELECT count(*) FROM food_only_orders) AS orders,(SELECT count(*) FROM order_tickets) AS tickets,(SELECT count(*) FROM mutation_receipts) AS receipts;"))[0];
let browser, context, page, posts = [];
async function session(width, theme, video = false) {
  const auth = await (await fetch(api + "/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "staff", password: "staff123" }) })).json(); assert.ok(auth.token);
  context = await browser.newContext({ viewport: { width, height: width === 1440 ? 1000 : width === 375 ? 812 : 896 }, isMobile: width < 768, hasTouch: width < 768, reducedMotion: "reduce", timezoneId: "Asia/Kolkata", ...(video ? { recordVideo: { dir: `${out}/recordings` } } : {}) });
  await context.addInitScript(({ auth, theme }) => { if (!localStorage.getItem("qa:session-initialized")) { for (const key of ["token", "username", "role"]) localStorage.setItem(key, auth[key]); localStorage.setItem("qa:session-initialized", "1"); } localStorage.setItem("theme", theme); }, { auth, theme });
  await context.route("**/*", route => { const url = new URL(route.request().url()); if (!["localhost", "127.0.0.1"].includes(url.hostname)) return route.abort(); if (url.pathname === "/events/stream") return route.fulfill({ status: 503, json: { detail: "Polling-only QA" } }); return route.continue(); });
  posts = []; page = await context.newPage(); page.setDefaultTimeout(20000);
  context.on("request", request => { if (request.method() === "POST" && /\/food\/send-saved$|\/send-saved-food$/.test(new URL(request.url()).pathname)) posts.push({ key: request.headers()["idempotency-key"], url: new URL(request.url()).pathname, body: request.postDataJSON() }); });
  page.on("pageerror", error => report.errors.push(error.message));
  page.on("requestfinished", request => { if (new URL(request.url()).origin === api && ["/food/send-saved", "/ready"].includes(new URL(request.url()).pathname)) { const timing = request.timing(); report.apiTimings.push({ path: new URL(request.url()).pathname, responseEndMs: timing.responseEnd }); } });
  await page.goto(base + "/cafe-pos"); await page.getByRole("button", { name: "Add QA Tea", exact: true }).waitFor();
  if (stage === "after") { await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForFunction(() => !!navigator.serviceWorker.controller); }
}
const quantity = () => page.getByRole("spinbutton", { name: "QA Tea quantity", exact: true });
async function capture(name, width, theme) {
  await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: `${out}/${stage}/${name}-${theme}-${width}.png`, timeout: 60000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.equal(overflow, 0);
  const controls = await page.evaluate(() => [...document.querySelectorAll('.fast-recovery button,.fast-send-bar button,.order-recovery-strip button')].filter(node => { const r = node.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; }).map(node => { const r = node.getBoundingClientRect(); return { label: node.getAttribute('aria-label') || node.textContent, width: r.width, height: r.height, hit: node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) }; }));
  for (const control of controls) { assert.ok(control.width >= 44 && control.height >= 44, JSON.stringify(control)); assert.ok(control.hit, JSON.stringify(control)); }
  const contrast = await scanRenderedContrast(page, { theme, route: new URL(page.url()).pathname, state: name, minimumContrast: 4.5, includeDisabled: true, viewportOnly: true });
  assert.deepEqual(contrast, []); report.captures.push({ name, width, theme, overflow, contrast, controls });
}
async function timedClick(button, name, expression) {
  await button.scrollIntoViewIfNeeded();
  await button.evaluate((node, expression) => {
    window.__feedback = null; window.__pressFeedback = null; window.__clickAt = null;
    const before = getComputedStyle(node).filter;
    node.addEventListener("click", () => { window.__clickAt = performance.now(); }, { once: true, capture: true });
    node.addEventListener("pointerdown", () => {
      const start = performance.now(), check = new Function(`return (${expression})`);
      requestAnimationFrame(() => { const filter = getComputedStyle(node).filter, firstFrameMs = performance.now() - start; if (filter !== before) requestAnimationFrame(() => { window.__pressFeedback = { ms: firstFrameMs, corroboratingFrameMs: performance.now() - start, before, after: filter }; }); });
      const observer = new MutationObserver(() => { if (check()) { observer.disconnect(); requestAnimationFrame(() => { window.__feedback = { fromPointerDownMs: performance.now() - start, commitAfterClickMs: performance.now() - window.__clickAt }; }); } });
      observer.observe(document.body, { attributes: true, childList: true, characterData: true, subtree: true });
    }, { once: true });
  }, expression);
  const box = await button.boundingBox(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  await page.waitForFunction(() => window.__pressFeedback !== null); const press = await page.evaluate(() => window.__pressFeedback); await page.mouse.up();
  await page.waitForFunction(() => window.__feedback !== null); const commit = await page.evaluate(() => window.__feedback);
  report.feedback.push({ name, firstVisibleFeedbackMs: press.ms, pressedFilter: press, ...commit });
  // Collect every recovery case even if the timing budget misses; fail it separately.
}
async function prepare() {
  await page.getByRole("textbox", { name: "Counter customer name", exact: true }).fill("QA Resilience");
  if (stage === "after") await timedClick(page.getByRole("button", { name: "Add QA Tea", exact: true }), "Cart add", `document.querySelector('.fast-announcement')?.textContent.includes('QA Tea added')`);
  else await page.getByRole("button", { name: "Add QA Tea", exact: true }).click();
  await page.getByRole("button", { name: "Add QA Tea", exact: true }).click();
  await page.getByText("Item note", { exact: true }).click(); await page.getByRole("textbox", { name: "Notes for QA Tea", exact: true }).fill("Less sugar");
}
async function assertDraft() { await quantity().waitFor(); assert.equal(await quantity().inputValue(), "2"); const notes = page.getByRole("textbox", { name: "Notes for QA Tea", exact: true }); if (!await notes.isVisible()) await page.locator(".fast-notes summary").click(); assert.equal(await notes.inputValue(), "Less sugar"); }
try {
  browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
  for (const width of selection === "extras" ? [] : widths) for (const theme of themes) {
    seed(); await session(width, theme, stage === "after" && width === 414 && theme === "dark"); await prepare(); await capture("draft", width, theme);
    await page.goto(base + "/live-floor"); await page.goBack();
    if (stage === "before") { await page.getByRole("button", { name: "Add QA Tea", exact: true }).waitFor(); assert.equal(await quantity().count(), 0); await capture("returned", width, theme); report.checks.push(`${width}/${theme}: baseline document navigation/back loses unsent cart, target and notes`); await context.close(); continue; }
    await assertDraft(); await capture("returned", width, theme);
    await context.setOffline(true); await page.reload(); await assertDraft(); await capture("offline-restored", width, theme);
    await timedClick(page.getByRole("button", { name: "Cash received · queue order", exact: true }), "Offline submit feedback", `document.querySelector('.fast-recovery')?.textContent.includes('will sync')`);
    assert.equal(posts.length, 0); await capture("offline-queued", width, theme);
    assert.equal(await page.evaluate(() => { const row = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(key => key.includes("order-recovery:v1:")))); return row.id === row.request.key; }), true);
    await page.reload(); await assertDraft(); assert.equal(await page.getByRole("button", { name: "Add QA Tea", exact: true }).isDisabled(), true);
    await context.setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event("online"))); await page.getByRole("button", { name: "Next order", exact: true }).waitFor();
    assert.equal(posts.length, 1); assert.equal(posts[0].body.items[0].notes, "Less sugar"); assert.equal(posts[0].body.expected_total, 40); assert.match(posts[0].key, /^[0-9a-f]{32}$/); assert.deepEqual(ledger(), { orders: 1, tickets: 1, receipts: 1 });
    await capture("confirmed", width, theme); await page.reload(); await page.getByRole("button", { name: "Next order", exact: true }).waitFor(); assert.equal(posts.length, 1);
    const caches = await page.evaluate(async () => (await Promise.all((await window.caches.keys()).map(async key => ({ key, paths: (await (await window.caches.open(key)).keys()).map(request => new URL(request.url).pathname) }))))); for (const cache of caches) assert.ok(cache.paths.every(path => path === "/index.html" || path.startsWith("/assets/")));
    report.checks.push({ width, theme, passed: "Draft/notes/target survive document back and fully offline refresh; offline submit persists before any POST; refresh while queued; reconnect auto-sync; confirmed refresh does not resend", posts: posts.length, ledger: ledger(), caches });
    await page.getByRole("button", { name: "Next order", exact: true }).click();
    await page.goto(base + "/live-floor");
    const table = page.locator('.lf-table-card').filter({ has: page.locator('.lf-table-card-head strong', { hasText: /^T1$/ }) });
    await table.getByRole("button", { name: "Food", exact: true }).click(); await page.getByRole("button", { name: "Add QA Fries", exact: true }).click();
    await context.setOffline(true); await page.keyboard.press("Escape"); await page.reload();
    await page.getByRole("button", { name: "Saved orders", exact: true }).click(); await page.getByRole("button", { name: "Review order", exact: true }).click();
    await page.getByRole("spinbutton", { name: "QA Fries quantity", exact: true }).waitFor();
    await timedClick(page.getByRole("button", { name: "Send when online", exact: true }), "Offline table submit feedback", `document.querySelector('.fast-recovery')?.textContent.includes('will sync')`);
    await capture("table-offline-queued", width, theme); assert.equal(posts.length, 1);
    await context.setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event("online"))); await page.getByRole("button", { name: "Next order", exact: true }).waitFor();
    assert.equal(posts.length, 2); assert.equal(posts[1].url, "/sessions/t1/send-saved-food"); assert.deepEqual(ledger(), { orders: 1, tickets: 2, receipts: 2 });
    const tableBill = JSON.parse(sql("SELECT food_total,food_items FROM active_sessions WHERE table_id='t1';"))[0]; assert.equal(tableBill.food_total, 80); assert.equal(JSON.parse(tableBill.food_items).length, 1);
    await capture("table-confirmed", width, theme); report.checks.push({ width, theme, tableRecovery: "Closed drawer, full offline floor refresh, explicit saved-order recovery, same original session UUID, one table-food line and receipt", tableBill: tableBill.food_total, posts: posts.length });
    console.log(JSON.stringify({ completed: `${width}/${theme}`, posts: posts.length }));
    if (width === 414 && theme === "dark") report.recording = await page.video().path(); await context.close();
  }
  if (stage === "after" && selection !== "matrix") {
    seed(); await session(375, "dark"); await prepare(); let first = true;
    await page.route("**/food/send-saved", async route => { if (first) { first = false; const result = await route.fetch(); assert.equal(result.status(), 200); await context.setOffline(true); await route.abort(); } else await route.continue(); });
    await page.getByRole("button", { name: "Collect Cash & send", exact: true }).click(); await page.waitForFunction(() => document.querySelector('.fast-recovery')?.textContent.includes('edits locked'));
    await page.waitForFunction(() => !navigator.onLine); assert.deepEqual(ledger(), { orders: 1, tickets: 1, receipts: 1 }); await page.reload(); await quantity().waitFor(); await context.setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event("online"))); await page.getByRole("button", { name: "Next order", exact: true }).waitFor(); assert.equal(posts.length, 2); assert.equal(posts[0].key, posts[1].key); assert.deepEqual(ledger(), { orders: 1, tickets: 1, receipts: 1 }); await capture("lost-reply-recovered", 375, "dark"); report.checks.push({ acceptedLostReply: true, sameKey: posts[0].key === posts[1].key, posts: posts.length, ledger: ledger() }); await context.close();

    seed(); await session(414, "light"); await prepare(); await context.setOffline(true); await page.getByRole("button", { name: "Cash received · queue order", exact: true }).click(); sql("UPDATE menu_items SET price=25 WHERE name='QA Tea';"); await context.setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event("online"))); await page.getByRole("button", { name: "Review rejected order", exact: true }).waitFor(); assert.deepEqual(ledger(), { orders: 0, tickets: 0, receipts: 0 }); await capture("price-rejected", 414, "light"); report.checks.push("Changed price: 409, no charge/ticket/receipt; explicit review required"); await context.close();

    seed(); await session(414, "dark"); await prepare(); await context.setOffline(true); await page.getByRole("button", { name: "Cash received · queue order", exact: true }).click(); const id = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(key => key.includes("order-recovery:v1:")))).id); const second = await context.newPage(); await second.goto(`${base}/cafe-pos?draft=${id}`); await context.setOffline(false); await second.goto(`${base}/cafe-pos?draft=${id}`); await page.evaluate(() => window.dispatchEvent(new Event("online"))); await second.evaluate(() => window.dispatchEvent(new Event("online"))); await second.getByRole("button", { name: "Next order", exact: true }).waitFor(); assert.equal(posts.length, 1); assert.deepEqual(ledger(), { orders: 1, tickets: 1, receipts: 1 }); report.checks.push({ twoRealTabs: true, requests: posts.length, ledger: ledger() }); await context.close();

    seed(); await session(375, "light"); await page.evaluate(() => { window.__storageSet = Storage.prototype.setItem; Storage.prototype.setItem = function(key, value) { if (key.includes("order-recovery:v1:")) throw Error("QA quota blocked"); return window.__storageSet.call(this, key, value); }; });
    await prepare(); await page.getByText(/Not saved on this device/).waitFor(); await capture("storage-blocked", 375, "light");
    let warnings = 0; const rejectLeave = dialog => { warnings++; dialog.dismiss(); }; page.on("dialog", rejectLeave); await page.reload({ timeout: 4000 }).catch(() => {}); page.off("dialog", rejectLeave); assert.equal(warnings, 1); await assertDraft(); assert.equal(posts.length, 0);
    await page.keyboard.press("Control+k"); await page.getByRole("textbox", { name: "Search commands" }).fill("Live Floor"); await page.keyboard.press("Enter"); await page.waitForURL(base + "/live-floor"); await page.goBack(); await assertDraft();
    await page.evaluate(() => { Storage.prototype.setItem = window.__storageSet; }); await page.getByRole("button", { name: "Retry local save", exact: true }).click(); await page.getByText(/Not saved on this device/).waitFor({ state: "hidden" }); await page.waitForTimeout(100); await page.reload(); await assertDraft();
    report.checks.push("Blocked persistence: clear warning; menu remains clickable; native refresh protection; SPA back restores memory fallback; retry saves and normal refresh restores; no financial POST"); await context.close();
    seed(); await session(375, "dark"); await prepare(); await page.evaluate(() => { window.__savedSignals = 0; window.addEventListener("hsr:mutation-saved", () => window.__savedSignals++); }); await page.route("**/food/send-saved", async route => { await context.setOffline(true); await route.fulfill({ status: 200, json: { ok: true } }); });
    await page.getByRole("button", { name: "Collect Cash & send", exact: true }).click(); await page.getByRole("button", { name: "Offline · order saved", exact: true }).waitFor(); assert.equal(await page.getByRole("button", { name: "Next order", exact: true }).count(), 0); assert.deepEqual(ledger(), { orders: 0, tickets: 0, receipts: 0 }); assert.equal(await page.evaluate(() => window.__savedSignals), 0); report.checks.push("Malformed HTTP 200 is not an order confirmation or Saved signal; frozen original request retained"); await context.close();
    assert.deepEqual(report.errors, []);
  }
} catch (error) { report.error = error.stack; if (page && !page.isClosed()) await page.screenshot({ path: `${out}/${stage}/failure.png` }).catch(() => {}); throw error; }
finally { await context?.close().catch(() => {}); await browser?.close(); report.cleanup = seed("cleanup"); report.timingBudget = { firstFeedbackLimitMs: 100, cartCommitLimitMs: 200, violations: report.feedback.filter(row => row.firstVisibleFeedbackMs >= 100 || row.commitAfterClickMs >= 200) }; if (!report.error && report.timingBudget.violations.length) process.exitCode = 2; await fs.writeFile(`${out}/${stage}${suffix || (selection === "all" ? "" : `-${selection}`)}-results.json`, JSON.stringify(report, null, 2) + "\n"); console.log(JSON.stringify({ stage, captures: report.captures.length, feedback: report.feedback, checks: report.checks, errors: report.errors, timingBudget: report.timingBudget, failure: report.error, cleanup: report.cleanup.totalRows })); }
