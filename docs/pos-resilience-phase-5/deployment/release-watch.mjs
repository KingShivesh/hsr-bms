import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const root = '/private/tmp/hsr-pos-flow-audit';
const out = '/private/tmp/hsr-pos5-deployment';
const dist = '/private/tmp/hsr-pos5-production-release-dist';
const site = 'https://hsr-bms.vercel.app';
const backend = 'https://hsr-bms-backend.onrender.com';
const reviewed = '31b9de00974a08eeb6e33f65f244fcb55d894c8e';
const [mode, target, name = mode] = process.argv.slice(2);
const git = args => spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const pause = () => new Promise(resolve => setTimeout(resolve, 15000));
const request = (url, extra = {}) => fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(30000), ...extra });
await fs.mkdir(out, { recursive: true });
const health = async () => {
  const row = {};
  for (const part of ['health', 'ready']) {
    try { const response = await request(`${backend}/${part}`); row[part] = { status: response.status, body: await response.json() }; }
    catch (error) { row[part] = { error: error.message }; }
  }
  return row;
};
const capable = row => row.health?.status === 200 && row.ready?.status === 200 && row.ready.body.database === 'ok' && row.ready.body.financial_integrity_version === 2 && row.ready.body.order_recovery_version === 1;
const routeProbes = async () => {
  const rows = [];
  for (const path of ['/food/send-saved', '/sessions/route-probe/send-saved-food']) {
    const response = await request(backend + path, { method: 'HEAD' });
    rows.push({ path, method: 'HEAD', status: response.status, allow: response.headers.get('allow') });
  }
  return rows;
};

if (mode === 'backend' || mode === 'preflight') {
  const report = { target, reviewed, scope: 'Public read-only health/readiness/static/HEAD probes; no production accounts or business mutations', observations: [], verified: false };
  let streak = 0, previous;
  for (let i = 0; i < (mode === 'preflight' ? 1 : 48); i++) {
    const row = { at: new Date().toISOString(), ...await health() };
    try {
      const response = await request(`${site}/login?verify=${Date.now()}`), html = await response.text();
      row.htmlStatus = response.status; row.entry = html.match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1];
      if (mode === 'backend') {
        const revision = row.health?.body?.revision;
        row.containsStage = !!revision && git(['merge-base', '--is-ancestor', target, revision]).status === 0;
        row.backendMatchesApproved = !!revision && git(['diff', '--quiet', reviewed, revision, '--', 'backend']).status === 0;
        if (capable(row) && row.backendMatchesApproved && row.containsStage) row.routes = await routeProbes();
        row.phase4UiUnchanged = row.entry === '/assets/index-Bh7zFwSR.js';
        streak = capable(row) && row.containsStage && row.backendMatchesApproved && row.phase4UiUnchanged && row.routes?.every(r => r.status === 405 && r.allow?.includes('POST')) ? streak + 1 : 0;
        report.verified = streak >= 2;
      }
    } catch (error) { row.error = error.message; streak = 0; }
    report.observations.push(row);
    const state = JSON.stringify([row.health?.body?.revision, row.ready?.body, row.entry, report.verified]);
    if (state !== previous) { console.log(JSON.stringify(row)); previous = state; }
    if (report.verified) report.verifiedAt = new Date().toISOString();
    await fs.writeFile(`${out}/${name === 'backend' ? 'backend-stage' : name}.json`, JSON.stringify(report, null, 2) + '\n');
    if (mode === 'preflight' || report.verified) process.exit(0);
    await pause();
  }
  throw Error('Backend stage not verified within bounded watch');
}

if (mode === 'status') {
  const credentials = spawnSync('git', ['credential', 'fill'], { cwd: root, input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8' });
  const token = credentials.stdout.split('\n').find(line => line.startsWith('password='))?.slice(9);
  assert.ok(token);
  const res = await request(`https://api.github.com/repos/KingShivesh/hsr-bms/commits/${target}/status`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } });
  assert.ok(res.ok);
  const data = await res.json();
  const result = { sha: data.sha, state: data.state, statuses: data.statuses.map(s => ({ context: s.context, state: s.state, description: s.description, url: s.target_url, updatedAt: s.updated_at })) };
  await fs.writeFile(`${out}/vercel-status.json`, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result)); process.exit(0);
}

if (mode === 'ci') {
  const credentials = spawnSync('git', ['credential', 'fill'], { cwd: root, input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8' });
  const token = credentials.stdout.split('\n').find(line => line.startsWith('password='))?.slice(9);
  assert.ok(token, 'Existing GitHub login required');
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' };
  const observations = [];
  let previous;
  for (let i = 0; i < 60; i++) {
    try {
      const branch = name === 'ci-main' ? '&branch=main' : '';
      const res = await request(`https://api.github.com/repos/KingShivesh/hsr-bms/actions/workflows/backend-parity.yml/runs?head_sha=${target}&per_page=5${branch}`, { headers });
      assert.ok(res.ok, `GitHub observer status ${res.status}`);
      const data = await res.json();
      const run = data.workflow_runs.find(r => r.head_sha === target);
      if (run) {
        const receipt = { id: run.id, sha: run.head_sha, branch: run.head_branch, status: run.status, conclusion: run.conclusion, url: run.html_url, updatedAt: run.updated_at };
        if (JSON.stringify(receipt) !== previous) { console.log(JSON.stringify(receipt)); previous = JSON.stringify(receipt); }
        if (run.status === 'completed') {
          const jobsResponse = await request(run.jobs_url, { headers }); assert.ok(jobsResponse.ok);
          const jobs = await jobsResponse.json();
          receipt.jobs = jobs.jobs.map(j => ({ name: j.name, conclusion: j.conclusion }));
          receipt.observerErrors = observations;
          await fs.writeFile(`${out}/${name}.json`, JSON.stringify(receipt, null, 2) + '\n');
          if (run.conclusion !== 'success') { console.error('Exact-commit CI failed'); process.exit(1); }
          process.exit(0);
        }
      }
    } catch (error) {
      const row = { at: new Date().toISOString(), error: error.message };
      observations.push(row); console.log(JSON.stringify({ observerRetry: row }));
    }
    await pause();
  }
  throw Error('Exact-commit CI did not finish within bounded watch');
}

if (mode === 'verify') {
  assert.equal(git(['merge-base', '--is-ancestor', reviewed, target]).status, 0);
  assert.equal(git(['merge-base', '--is-ancestor', target, 'origin/main']).status, 0);
  assert.equal(git(['diff', '--quiet', reviewed, target, '--', 'backend', 'frontend', '.github']).status, 0);
  const expected = [];
  for (const filename of (await fs.readdir(`${dist}/assets`)).filter(n => /\.(js|css|woff2?)$/.test(n))) {
    const bytes = await fs.readFile(`${dist}/assets/${filename}`);
    expected.push({ path: `/assets/${filename}`, bytes: bytes.length, sha256: sha(bytes) });
  }
  const worker = await fs.readFile(`${dist}/counter-sw.js`);
  expected.push({ path: '/counter-sw.js', bytes: worker.length, sha256: sha(worker) });
  const html = await fs.readFile(`${dist}/index.html`, 'utf8');
  const expectedEntry = html.match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1]; assert.ok(expectedEntry);
  const report = { release: target, reviewed, site, expectedEntry, releaseOnOriginMain: true, reviewedCodeUnchanged: true, productionBusinessMutations: 0, mutationScope: 'Approved backend-first application release; no schema or production account/business mutation', observations: [], verified: false };
  let previous;
  for (let i = 0; i < 48; i++) {
    const row = { at: new Date().toISOString() };
    try {
      const response = await request(`${site}/login?verify=${Date.now()}`); const live = await response.text();
      row.htmlStatus = response.status; row.entry = live.match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1];
      if (response.ok && row.entry === expectedEntry && live.includes('window.HSRTheme')) {
        row.assets = [];
        for (const asset of expected) {
          const r = await request(site + asset.path); const actualSha256 = sha(Buffer.from(await r.arrayBuffer()));
          row.assets.push({ ...asset, status: r.status, actualSha256, matches: r.ok && actualSha256 === asset.sha256 });
        }
        row.allAssetsMatch = row.assets.every(a => a.matches); row.earlyThemeBootstrapPresent = true;
      }
      Object.assign(row, await health());
      const revision = row.health?.body?.revision;
      row.backendRevisionIsAncestor = !!revision && git(['merge-base', '--is-ancestor', revision, target]).status === 0;
      row.backendCodeUnchanged = row.backendRevisionIsAncestor && git(['diff', '--quiet', revision, target, '--', 'backend']).status === 0;
      if (capable(row) && row.backendCodeUnchanged) row.routes = await routeProbes();
      report.verified = !!row.allAssetsMatch && row.backendCodeUnchanged && capable(row) && row.routes?.every(r => r.status === 405 && r.allow?.includes('POST'));
    } catch (error) { row.error = error.message; }
    report.observations.push(row);
    const state = JSON.stringify([row.entry, row.allAssetsMatch, row.health?.body?.revision, row.ready?.status, report.verified]);
    if (state !== previous) { console.log(JSON.stringify({ ...row, assets: undefined })); previous = state; }
    if (report.verified) report.verifiedAt = new Date().toISOString();
    await fs.writeFile(`${out}/${name === 'verify' ? 'production' : name}.json`, JSON.stringify(report, null, 2) + '\n');
    if (report.verified) { console.log(JSON.stringify({ verified: true, release: target, entry: expectedEntry, assetCount: expected.length, productionMutations: 0 })); process.exit(0); }
    await pause();
  }
  throw Error('Production not verified within bounded watch');
}
throw Error('Expected ci/verify mode');
