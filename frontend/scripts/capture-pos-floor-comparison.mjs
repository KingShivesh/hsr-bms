import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { PNG } from "pngjs";

const out = "../docs/pos-floor-phase-1/comparison";
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
const report = { before: "Archived main efd98b3 frontend", after: "Phase 1 production build", scope: "Same disposable local DB; no business mutations", captures: [], sheets: [] };
try {
  report.sharedAppearanceSources = [];
  for (const file of ["design-tokens.css", "table-states.css", "index.css", "presentation.css", "main.jsx"]) {
    const current = await fs.readFile(`src/${file}`);
    const baseline = execFileSync("git", ["show", `efd98b3:frontend/src/${file}`]);
    assert.ok(current.equals(baseline), `${file} must remain unchanged`);
    report.sharedAppearanceSources.push({ file, unchanged: true, sha256: createHash("sha256").update(current).digest("hex") });
  }
  const release = JSON.parse(await fs.readFile("../docs/daily-use-readiness/phase-2/deployment.json", "utf8"));
  report.fontAssets = [];
  for (const asset of release.assets.filter(asset => /\.woff2?$/.test(asset.path))) {
    const sha256 = createHash("sha256").update(await fs.readFile(`dist${asset.path}`)).digest("hex");
    assert.equal(sha256, asset.sha256);
    report.fontAssets.push({ path: asset.path, sha256, matchesVerifiedRelease: true });
  }
  for (const width of [1440, 375, 414]) for (const theme of ["light", "dark"]) for (const stage of ["before", "after"]) {
    const port = stage === "before" ? 5195 : 5193, apiPort = stage === "before" ? 8015 : 8013;
    const auth = await fetch(`http://127.0.0.1:${apiPort}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json", Connection: "close" }, body: JSON.stringify({ username: "admin", password: "admin123" }) }).then(r => r.json());
    assert.ok(auth.token);
    const height = width === 375 ? 812 : width === 414 ? 896 : 1000;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 768, isMobile: width < 768, reducedMotion: "reduce" });
    await context.addInitScript(({ auth, theme }) => { for (const key of ["token", "username", "role"]) localStorage.setItem(key, auth[key]); localStorage.setItem("theme", theme); }, { auth, theme });
    await context.route("**/*", route => {
      if (!["127.0.0.1"].includes(new URL(route.request().url()).hostname)) return route.abort();
      if (!["GET", "HEAD", "OPTIONS"].includes(route.request().method())) return route.abort();
      return route.continue();
    });
    const page = await context.newPage();
    await page.mouse.move(width - 1, 0);
    await page.goto(`http://127.0.0.1:${port}/live-floor`);
    await page.locator('.live-floor-page[data-realtime-state="connected"]').waitFor();
    await page.locator(".lf-table-card").last().waitFor();
    await page.evaluate(() => document.fonts.ready);
    const file = `${stage}-${theme}-${width}.png`;
    await page.screenshot({ path: `${out}/${file}`, animations: "disabled" });
    const cards = await page.locator(".lf-table-card").evaluateAll(nodes => nodes.map(n => {
      const s = getComputedStyle(n), timer = n.querySelector(".table-state-timer");
      return { id: n.querySelector(".lf-table-card-head strong").textContent, top: n.getBoundingClientRect().top,
        actions: [...n.querySelectorAll(".lf-card-actions button")].map(b => ({ label: b.textContent.trim(), ...b.getBoundingClientRect().toJSON() })),
        colors: { background: s.backgroundColor, color: s.color, border: s.borderColor },
        font: s.fontFamily, timerFont: timer ? getComputedStyle(timer).fontFamily : null };
    }));
    report.captures.push({ stage, width, height, theme, file, cards });
    await context.close();
  }
  for (const width of [1440, 375, 414]) {
    const rows = report.captures.filter(x => x.width === width);
    const height = rows[0].height;
    const output = new PNG({ width: width * 2 + 8, height: height * 2 + 8 });
    output.data.fill(128); for (let i = 3; i < output.data.length; i += 4) output.data[i] = 255;
    for (const row of rows) {
      const bytes = await fs.readFile(`${out}/${row.file}`), input = PNG.sync.read(bytes);
      row.sha256 = createHash("sha256").update(bytes).digest("hex");
      PNG.bitblt(input, output, 0, 0, width, height, row.stage === "after" ? width + 8 : 0, row.theme === "dark" ? height + 8 : 0);
    }
    const before = rows.filter(x => x.stage === "before"), after = rows.filter(x => x.stage === "after");
    for (const old of before) {
      const current = after.find(x => x.theme === old.theme);
      assert.deepEqual(current.cards.map(x => [x.colors, x.font, x.timerFont]), old.cards.map(x => [x.colors, x.font, x.timerFont]));
    }
    const file = `before-after-${width}.png`;
    await fs.writeFile(`${out}/${file}`, PNG.sync.write(output));
    report.sheets.push({ file, width, legend: "Before left; after right. Light top; dark bottom. Original screenshots without retouching." });
  }
  report.colorsAndFontFamiliesMatch = true;
} finally { await browser.close(); await fs.writeFile(`${out}/measurements.json`, JSON.stringify(report, null, 2)); }
console.log(JSON.stringify({ captures: report.captures.length, colorsAndFontFamiliesMatch: report.colorsAndFontFamiliesMatch }));
