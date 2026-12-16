import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from '/private/tmp/hsr-pos-flow-audit/frontend/node_modules/playwright/index.mjs';

const site = 'https://hsr-bms.vercel.app';
const backend = 'https://hsr-bms-backend.onrender.com';
const out = '/private/tmp/hsr-pos5-deployment';
const html = await fs.readFile('/private/tmp/hsr-pos5-production-release-dist/index.html', 'utf8');
const expectedEntry = html.match(/src="(\/assets\/index-[^"]+\.js)"/)[1];
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const report = { site, expectedEntry, scope: 'Fresh unauthenticated browser; public login, health/readiness and static assets only. No production business/account mutations.', cases: [], verified: false };
try {
  for (const width of [1440, 375, 414]) for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width, height: width === 1440 ? 1000 : 896 }, colorScheme: theme, serviceWorkers: 'allow' });
    const blocked = [], writes = [], errors = [];
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
        writes.push({ method: request.method(), path: url.pathname });
        return route.abort();
      }
      if (url.origin === backend && !['/health', '/ready'].includes(url.pathname)) {
        blocked.push({ method: request.method(), path: url.pathname });
        return route.abort();
      }
      return route.continue();
    });
    await context.addInitScript(theme => { localStorage.setItem('theme', theme); localStorage.setItem('darkMode', String(theme === 'dark')); }, theme);
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(site + '/login', { waitUntil: 'networkidle', timeout: 60000 });
    await page.locator('input[type="password"]').waitFor();
    await page.evaluate(() => Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => setTimeout(() => reject(Error('Worker installation timed out')), 60000)),
    ]));
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, { timeout: 30000 });
    const cache = await page.evaluate(async () => {
      const names = await caches.keys(), entries = [];
      for (const name of names) {
        const cache = await caches.open(name);
        entries.push({ name, paths: (await cache.keys()).map(r => new URL(r.url).pathname) });
      }
      const shell = await caches.match('/index.html');
      return { entries, shell: shell ? await shell.text() : null, controller: navigator.serviceWorker.controller.scriptURL };
    });
    assert.ok(cache.controller.endsWith('/counter-sw.js'));
    assert.equal(cache.entries.length, 1);
    assert.ok(cache.entries[0].name.startsWith('hsr-counter-shell-'));
    assert.ok(cache.entries[0].paths.every(path => path === '/index.html' || path.startsWith('/assets/')));
    assert.ok(cache.shell.includes(expectedEntry));
    await page.screenshot({ path: `${out}/online-${theme}-${width}.png`, fullPage: true });
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.locator('input[type="password"]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    const ui = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      text: document.getElementById('root').innerText.slice(0, 600),
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      password: !!document.querySelector('input[type="password"]'),
      controller: navigator.serviceWorker.controller?.scriptURL,
    }));
    assert.equal(ui.theme, theme);
    assert.equal(ui.password, true);
    assert.equal(ui.overflow, false);
    assert.ok(ui.text.length > 30);
    assert.equal(writes.length, 0);
    assert.equal(errors.length, 0);
    await page.screenshot({ path: `${out}/offline-${theme}-${width}.png`, fullPage: true });
    const row = { width, theme, cachedResourceCount: cache.entries[0].paths.length, cache: cache.entries, controller: cache.controller, expectedEntryInCachedShell: true, offlineReload: ui, blocked, writes, errors, passed: true };
    report.cases.push(row);
    console.log(JSON.stringify({ width, theme, cachedResourceCount: row.cachedResourceCount, offlineReload: true, overflow: ui.overflow, writes: writes.length, errors: errors.length }));
    await context.close();
  }
  report.verified = report.cases.length === 6 && report.cases.every(row => row.passed);
  report.verifiedAt = new Date().toISOString();
} finally {
  await fs.writeFile(`${out}/live-browser.json`, JSON.stringify(report, null, 2) + '\n');
  await browser.close();
}
