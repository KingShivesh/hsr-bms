import fs from "node:fs/promises";
import { chromium } from "playwright";
import { scanRenderedContrast } from "./rendered-contrast.mjs";
import { scanTextContrast } from "./contrast-dom.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { PNG } from "pngjs";

const out = "../docs/pos-fast-ordering-phase-2/comparison";
await fs.mkdir(out, { recursive: true });
const response = await fetch("http://127.0.0.1:8017/auth/login", { method: "POST", headers: { "Content-Type": "application/json", Connection: "close" }, body: JSON.stringify({ username: "admin", password: "admin123" }) });
if (!response.ok) throw Error(`Local QA login: ${response.status}`);
const auth = await response.json(), results = [];
const proof = { baseline: "c00402b", scope: "Matched local fixtures; original before/after screenshots without retouching", captures: results, sharedSources: [], fonts: [], sheets: [] };
for (const file of ["design-tokens.css", "table-states.css", "presentation.css", "index.css", "main.jsx"]) {
  const current = await fs.readFile(`src/${file}`), original = execFileSync("git", ["show", `c00402b:frontend/src/${file}`]);
  assert.ok(current.equals(original), `${file} must not change`);
  proof.sharedSources.push({ file, unchanged: true, sha256: createHash("sha256").update(current).digest("hex") });
}
const previous = JSON.parse(await fs.readFile("../docs/pos-floor-phase-1/comparison/measurements.json", "utf8"));
for (const font of previous.fontAssets) {
  const hash = createHash("sha256").update(await fs.readFile(`/private/tmp/hsr-pos2-dist${font.path}`)).digest("hex");
  assert.equal(hash, font.sha256); proof.fonts.push({ ...font, unchanged: true });
}
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
try {
  for (const stage of ["before", "after"]) for (const width of [1440, 375, 414]) for (const theme of ["light", "dark"]) {
    const base = `http://127.0.0.1:${stage === "before" ? 5198 : 5197}`;
    const context = await browser.newContext({ viewport: { width, height: width === 1440 ? 1000 : width === 375 ? 812 : 896 }, isMobile: width < 768, hasTouch: width < 768, reducedMotion: "reduce" });
    await context.addInitScript(({ auth, theme }) => { for (const key of ["token", "username", "role"]) localStorage.setItem(key, auth[key]); localStorage.setItem("theme", theme); }, { auth, theme });
    await context.route("**/*", route => ["127.0.0.1", "localhost"].includes(new URL(route.request().url()).hostname) && ["GET", "HEAD", "OPTIONS"].includes(route.request().method()) ? route.continue() : route.abort());
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    const errors = []; page.on("pageerror", err => errors.push(err.message));
    await page.goto(base + "/live-floor");
    await page.locator('.live-floor-page[data-realtime-state="connected"]').waitFor();
    await page.locator(".lf-table-card").filter({ has: page.locator(".lf-table-card-head strong", { hasText: /^T1$/ }) }).getByRole("button", { name: "Food", exact: true }).click();
    await page.getByRole("button", { name: stage === "after" ? "Add QA Tea" : /QA Tea.*20/ }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${out}/${stage}-floor-picker-${theme}-${width}.png`, animations: "disabled" });
    const floor = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth - innerWidth,
      send: [...document.querySelectorAll(".fast-send-bar button")].map(n => ({ text: n.textContent, ...n.getBoundingClientRect().toJSON() })),
      clipped: [...document.querySelectorAll(".fast-send-bar button")].map(n => { const r = n.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { text: n.textContent, visible: n.contains(hit), disabled: n.disabled }; }) }));
    const contrast = stage === "after" ? await scanRenderedContrast(page, { theme, route: "/live-floor", state: "food-picker", minimumContrast: 4.5, includeDisabled: true, viewportOnly: true }) : [];
    await page.getByRole("button", { name: "Close dialog", exact: true }).click();
    await page.goto(base + "/cafe-pos");
    await page.getByRole("button", { name: stage === "after" ? "Add QA Tea" : "Add QA Tea to order", exact: true }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${out}/${stage}-cafe-${theme}-${width}.png`, animations: "disabled" });
    await page.goto(base + "/inventory"); await page.getByRole("button", { name: "Edit QA Lime Soda", exact: true }).click();
    await page.getByRole("dialog").waitFor();
    const inventoryContrast = stage === "after" ? await scanRenderedContrast(page, { theme, route: "/inventory", state: "edit-low-stock", minimumContrast: 4.5, includeDisabled: true, viewportOnly: true }) : [];
    await page.screenshot({ path: `${out}/${stage}-inventory-${theme}-${width}.png`, animations: "disabled" });
    const checkbox = stage === "after" ? await page.getByRole("checkbox", { name: "Low stock", exact: true }).evaluate(n => n.closest("label").getBoundingClientRect().toJSON()) : null;
    if (checkbox) assert.ok(checkbox.height >= 44 && checkbox.width >= 44);
    await page.goto(base + "/daily-closing"); await page.locator(".closing-variance.warn").waitFor();
    await page.locator(".closing-variance.warn").screenshot({ path: `${out}/${stage}-variance-${theme}-${width}.png` });
    const varianceContrast = (await page.evaluate(scanTextContrast, { collect: true, includeDisabled: true, minimumContrast: 4.5, route: "/daily-closing", theme, state: "cash-variance" })).filter(row => row.selector === "div.closing-variance.warn");
    assert.equal(varianceContrast.length, 1);
    if (stage === "after") assert.ok(varianceContrast[0].ratio >= 4.5);
    results.push({ stage, width, theme, floor, contrast, inventoryContrast, varianceContrast, checkbox, errors });
    assert.deepEqual(contrast, []); assert.deepEqual(inventoryContrast, []); assert.deepEqual(errors, []);
    await context.close();
  }
  for (const width of [1440, 375, 414]) for (const surface of ["floor-picker", "cafe", "inventory"]) {
    const h = width === 1440 ? 1000 : width === 375 ? 812 : 896;
    const canvas = new PNG({ width: 2 * width + 8, height: 2 * h + 8 }); canvas.data.fill(128); for (let i = 3; i < canvas.data.length; i += 4) canvas.data[i] = 255;
    for (const theme of ["light", "dark"]) for (const stage of ["before", "after"]) {
      const input = PNG.sync.read(await fs.readFile(`${out}/${stage}-${surface}-${theme}-${width}.png`));
      PNG.bitblt(input, canvas, 0, 0, width, h, stage === "before" ? 0 : width + 8, theme === "light" ? 0 : h + 8);
    }
    const file = `before-after-${surface}-${width}.png`; await fs.writeFile(`${out}/${file}`, PNG.sync.write(canvas)); proof.sheets.push({ file, legend: "Before left, after right; light above, dark below" });
  }
} finally { await browser.close(); await fs.writeFile(`${out}/measurements.json`, JSON.stringify(proof, null, 2)); }
console.log(JSON.stringify(results.map(row => ({ stage: row.stage, width: row.width, theme: row.theme, contrast: row.contrast.length, errors: row.errors, send: row.floor.send, clipped: row.floor.clipped }))));
