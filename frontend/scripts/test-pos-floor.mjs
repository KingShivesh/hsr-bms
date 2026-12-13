import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { scanRenderedContrast } from "./rendered-contrast.mjs";

const app = "http://127.0.0.1:5193", api = "http://127.0.0.1:8013";
const output = "../docs/pos-floor-phase-1/browser";
const python = process.env.POS_QA_PYTHON || "/private/tmp/hsr-pos-audit-venv/bin/python";
const report = { scope: "Disposable local DB only; production build", captures: [], checks: [], feedback: [], errors: [] };
await fs.mkdir(output, { recursive: true });
function seed(mode) {
  const result = spawnSync(python, ["-B", "scripts/seed-pos-floor-qa.py", mode], { encoding: "utf8", env: { ...process.env, DATABASE_URL: "sqlite:////private/tmp/hsr-pos-flow-audit.db", PYTHONDONTWRITEBYTECODE: "1" } });
  assert.equal(result.status, 0, result.stderr); return JSON.parse(result.stdout);
}
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
let context, page;
async function session(role = "staff", width = 1440, theme = "light", polling = false) {
  const response = await fetch(api + "/auth/login", { method: "POST", headers: { "Content-Type": "application/json", Connection: "close" }, body: JSON.stringify({ username: role, password: role === "admin" ? "admin123" : "staff123" }) });
  assert.equal(response.status, 200); const auth = await response.json();
  context = await browser.newContext({ viewport: { width, height: width === 375 ? 812 : width === 414 ? 896 : 1000 }, hasTouch: width < 768, isMobile: width < 768, reducedMotion: "reduce" });
  await context.addInitScript(({ auth, theme }) => { for (const key of ["token", "username", "role"]) localStorage.setItem(key, auth[key]); localStorage.setItem("theme", theme); }, { auth, theme });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (![app, api].includes(url.origin)) return route.abort();
    if (polling && url.pathname === "/events/stream") return route.fulfill({ status: 503, json: { detail: "QA polling-only mode" } });
    return route.continue();
  });
  page = await context.newPage(); page.setDefaultTimeout(12000);
  page.on("pageerror", error => report.errors.push(error.message));
  await floor();
  if (!polling) await page.locator('.live-floor-page[data-realtime-state="connected"]').waitFor();
  return auth;
}
const card = id => page.locator(".lf-table-card").filter({ has: page.locator(".lf-table-card-head strong", { hasText: new RegExp(`^${id.toUpperCase()}$`) }) });
async function floor() { await page.goto(app + "/live-floor"); await page.locator(".lf-table-card").last().waitFor(); await page.evaluate(() => document.fonts.ready); }
async function shot(name, theme, width) {
  await page.mouse.move(width - 1, 0);
  await page.screenshot({ path: `${output}/${name}-${theme}-${width}.png`, animations: "disabled" });
  const geometry = await page.evaluate(() => ({ overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
    cards: [...document.querySelectorAll(".lf-table-card")].map(n => ({ id: n.querySelector(".lf-table-card-head strong").textContent, state: n.dataset.tableState,
      bounds: n.getBoundingClientRect().toJSON(), timer: n.querySelector(".table-state-timer")?.textContent,
      actions: [...n.querySelectorAll(".lf-card-actions button")].map(b => ({ text: b.textContent.trim(), ...b.getBoundingClientRect().toJSON() })) })),
    dialogs: [...document.querySelectorAll('[role="dialog"]')].filter(n => n.getClientRects().length).map(n => n.getBoundingClientRect().toJSON()) }));
  assert.equal(geometry.overflow, 0);
  const contrast = await scanRenderedContrast(page, { route: "/live-floor", theme, state: name, minimumContrast: 4.5, includeDisabled: true, viewportOnly: true });
  assert.deepEqual(contrast, []);
  report.captures.push({ name, theme, width, ...geometry, contrastViolations: contrast.length });
  return geometry;
}
async function closePanel() { await page.getByRole("dialog").getByRole("button", { name: "Close panel", exact: true }).click(); await page.getByRole("dialog").waitFor({ state: "hidden" }); }
async function feedback(id, name, pattern) {
  const button = card(id).getByRole("button", { name, exact: true });
  await button.scrollIntoViewIfNeeded();
  await page.route(pattern, async route => { await new Promise(resolve => setTimeout(resolve, 300)); await route.continue(); }, { times: 1 });
  await button.evaluate(button => {
    window.__posSample = null;
    button.addEventListener("pointerdown", () => {
      const start = performance.now(), card = button.closest(".lf-table-card");
      const observer = new MutationObserver(() => {
        if (card.getAttribute("aria-busy") === "true") {
          observer.disconnect(); requestAnimationFrame(() => { window.__posSample = Math.round((performance.now() - start) * 10) / 10; });
        }
      });
      observer.observe(card, { attributes: true, attributeFilter: ["aria-busy"] });
    }, { once: true });
  });
  await button.click(); await page.waitForFunction(() => window.__posSample !== null);
  report.feedback.push({ table: id, action: name, ms: await page.evaluate(() => window.__posSample), responseDelayMs: 300 });
  await page.waitForFunction(() => !document.querySelector('.lf-table-card[aria-busy="true"]'));
}
try {
  seed("idle"); await session("staff", 1440, "light", true);
  for (const [id, name, route] of [["t1", "Start Session", "**/sessions/start"], ["t2", "Start Session", "**/sessions/start"], ["t1", "Pause", "**/sessions/pause/t1"], ["t1", "Resume", "**/sessions/pause/t1"]]) await feedback(id, name, route);
  await context.close();

  for (const mode of ["standard", "states"]) {
    seed(mode);
    for (const width of [1440, 375, 414]) for (const theme of ["light", "dark"]) {
      await session("admin", width, theme);
      const geometry = await shot(mode, theme, width);
      for (const row of geometry.cards) for (const target of row.actions) assert.ok(target.width >= 44 && target.height >= 44, JSON.stringify(target));
      if (mode === "standard") {
        if (width < 768) { assert.ok(geometry.cards[0].bounds.y <= 240, JSON.stringify(geometry.cards[0])); assert.ok(geometry.cards[0].actions[0].y <= 460); }
        else assert.ok(geometry.cards.every(row => row.actions.every(action => action.bottom <= 1000)));
        await card("t3").locator(".lf-table-card-head strong").click();
        await page.getByRole("dialog").getByRole("button", { name: "Start Session", exact: true }).waitFor();
        await shot("available-drawer", theme, width); await closePanel();
        await card("t1").locator(".lf-table-card-head strong").click();
        for (const label of ["Pause", "Add items", "Checkout"]) await page.getByRole("dialog").getByRole("button", { name: label, exact: true }).waitFor();
        await shot("running-drawer", theme, width);
        const actionTargets = await page.locator(".pos-session-actions button,.pos-transfer-targets button").evaluateAll(buttons => buttons.map(n => n.getBoundingClientRect().toJSON()));
        assert.ok(actionTargets.every(r => r.width >= 44 && r.height >= 44));
        await closePanel();
      } else {
        assert.deepEqual(geometry.cards.map(row => row.state), ["running", "paused", "reserved", "maintenance", "available"]);
        await card("t2").locator(".lf-table-card-head strong").click();
        await page.getByRole("dialog").getByRole("button", { name: "Resume", exact: true }).waitFor();
        await closePanel();
        await card("t3").getByRole("button", { name: "Review Booking", exact: true }).click();
        await page.getByRole("heading", { name: "Reservation desk", exact: true }).waitFor();
      }
      await context.close();
    }
  }
  report.checks.push("Both themes at 1440/375/414: compact fold, all states, card/drawer 44px targets, contrast, available/paused/reserved drawer paths");

  seed("standard"); await session("staff");
  await card("t1").focus(); await page.keyboard.press("ArrowRight");
  assert.equal(await page.evaluate(() => document.activeElement.querySelector(".lf-table-card-head strong")?.textContent), "T2");
  await page.keyboard.press("Enter"); await page.getByRole("dialog").waitFor(); await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.keyboard.press("Meta+k"); await page.getByPlaceholder("Search actions, pages, reports...").waitFor(); await page.keyboard.press("Escape");
  await page.locator(".command-palette").waitFor({ state: "detached" });
  const sourceBounds = await card("t1").locator(".lf-table-card-head").boundingBox();
  const sourcePoint = { x: sourceBounds.x + 12, y: sourceBounds.y + 12 };
  assert.equal(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest(".lf-table-card")?.querySelector(".lf-table-card-head strong").textContent, sourcePoint), "T1");
  await page.mouse.click(sourcePoint.x, sourcePoint.y);
  const destination = page.getByRole("group", { name: "Destination table" }).getByRole("button", { name: /T3/ });
  await destination.click();
  await page.getByText(/Hourly rate ₹320\/hr → ₹270\/hr/).waitFor();
  const move = page.waitForResponse(r => r.url().endsWith("/sessions/transfer/t1") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Move Session", exact: true }).click();
  assert.equal((await move).status(), 200);
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await card("t3").getByRole("button", { name: "Pause", exact: true }).waitFor();
  report.move = { taps: 3, sourceDrawerClosed: true, destinationRateShown: true, sourceSessionKeySent: !!(await move).request().postDataJSON().session_key };
  await page.route("**/sessions/pause/t3", route => route.fulfill({ status: 503, json: { detail: "QA pause failure" } }), { times: 1 });
  await card("t3").getByRole("button", { name: "Pause", exact: true }).click();
  await page.getByText(/QA pause failure|unavailable|could not update|could not complete the request/i).first().waitFor();
  await card("t3").getByRole("button", { name: "Pause", exact: true }).waitFor({ state: "visible" });
  assert.equal(await card("t3").getAttribute("data-table-state"), "running");
  await context.close();
  report.checks.push("Arrow/Enter/Esc/Command-K; three-tap guarded transfer and auto-close; failed pause rolls back");

  seed("idle"); await session("staff", 375, "dark", true);
  await page.route("**/sessions/start", route => route.fulfill({ status: 503, json: { detail: "QA start failure" } }), { times: 1 });
  await card("t1").locator(".lf-table-card-head strong").click();
  await page.getByRole("dialog").getByRole("button", { name: "Start Session", exact: true }).click();
  await page.getByText(/QA start failure|unavailable|could not start|could not complete the request/i).first().waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "Start Session", exact: true }).waitFor();
  assert.equal(await card("t1").getAttribute("data-table-state"), "available");
  await closePanel();
  let starts = 0;
  page.on("request", r => { if (r.method() === "POST" && r.url().endsWith("/sessions/start")) starts++; });
  await card("t1").getByRole("button", { name: "Start Session", exact: true }).evaluate(b => { b.click(); b.click(); });
  await card("t1").getByRole("button", { name: "Pause", exact: true }).waitFor();
  await page.waitForFunction(() => !document.querySelector('.lf-table-card[aria-busy="true"]'));
  assert.equal(starts, 1); report.rapidStartRequests = starts;
  await card("t1").getByRole("button", { name: "Food", exact: true }).click();
  assert.equal(await page.getByRole("dialog").count(), 1);
  await page.locator(".order-item").filter({ hasText: "QA Tea" }).click(); await page.getByRole("button", { name: "Add Food to Session", exact: true }).click();
  await page.locator(".lf-food-modal").waitFor({ state: "hidden" });
  await card("t1").getByRole("button", { name: "End", exact: true }).click();
  await page.locator(".checkout-summary-grid").waitFor();
  await page.getByRole("button", { name: /Confirm & Close/ }).click();
  await page.getByRole("heading", { name: "Payment Complete", exact: true }).waitFor();
  await page.getByRole("button", { name: "Close Receipt", exact: true }).click();
  await context.close();
  report.checks.push("Forced stream 503 with REST up; failed drawer start retained and retryable; double-click sends one start; food and real Cash checkout work");
  seed("standard"); await session("staff"); seed("boundary");
  let floorReads = 0;
  page.on("request", r => { if (new URL(r.url()).pathname === "/sessions/live-floor") floorReads++; });
  const boundaryResponse = page.waitForResponse(r => new URL(r.url()).pathname === "/sessions/live-floor");
  await floor();
  const boundaryData = await (await boundaryResponse).json();
  const boundarySession = boundaryData.floor.tables.find(row => row.id === "t1").session;
  const nextTotal = boundarySession.display_projection.points[0].total;
  assert.notEqual(nextTotal, boundarySession.running_total);
  await page.waitForFunction(total => [...document.querySelectorAll(".lf-table-card")].find(n => n.querySelector(".lf-table-card-head strong").textContent === "T1")?.querySelector(".pos-card-total strong").textContent === `₹${total.toLocaleString("en-IN")}`, nextTotal, { timeout: 6000 });
  report.liveEstimate = { before: boundarySession.running_total, after: nextTotal, floorReads, extraRequestToTick: false };
  assert.equal(floorReads, 1);
  await context.close();
  report.checks.push("Server-calculated total advances across a minute boundary without a new REST request");
  assert.deepEqual(report.errors, []);
} catch (error) {
  report.error = error.message; console.error(error); process.exitCode = 1;
  if (page && !page.isClosed()) await page.screenshot({ path: `${output}/failure.png`, animations: "disabled" });
} finally {
  await browser.close();
  report.cleanup = seed("cleanup");
  await fs.writeFile(`${output}/results.json`, JSON.stringify(report, null, 2));
}
console.log(JSON.stringify({ checks: report.checks, feedback: report.feedback, error: report.error, captures: report.captures.length }));
