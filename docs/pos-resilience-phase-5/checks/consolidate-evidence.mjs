import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
const out = '/private/tmp/hsr-pos-flow-audit/docs/pos-resilience-phase-5';
const main = JSON.parse(await fs.readFile(`${out}/after-main-results.json`, 'utf8'));
const rerun = JSON.parse(await fs.readFile(`${out}/after-rerun-results.json`, 'utf8'));
assert.ok(main.error?.startsWith('page.screenshot: Timeout'), 'Only the known capture-observer failure may be superseded');
assert.equal(rerun.error, undefined); assert.deepEqual(main.errors, []); assert.deepEqual(rerun.errors, []);
const checks = [...main.checks, ...rerun.checks];
const matrix = [];
for (const width of [1440, 375, 414]) for (const theme of ['light', 'dark']) {
  const counter = checks.find(row => row.width === width && row.theme === theme && row.passed);
  const table = checks.find(row => row.width === width && row.theme === theme && row.tableRecovery);
  assert.ok(counter && table, `Both domains required: ${width}/${theme}`);
  matrix.push({ width, theme, counterPostCount: counter.posts, counterLedger: counter.ledger, counter: 'passed', table: 'passed', tableFoodTotal: table.tableBill, totalPostsBothDomains: table.posts });
}
const captures = new Map();
for (const row of [...main.captures, ...rerun.captures]) captures.set(`${row.name}-${row.theme}-${row.width}`, row);
assert.equal(captures.size, 45);
for (const [key, row] of captures) { await fs.access(`${out}/after/${key}.png`); assert.equal(row.overflow, 0); assert.deepEqual(row.contrast, []); }
const feedback = [...main.feedback, ...rerun.feedback];
const range = field => [Math.min(...feedback.map(row => row[field])), Math.max(...feedback.map(row => row[field]))];
const report = { runtimeCommit: '83d863ad08c042d534d2941425671fad1e7be03e', reviewedCommit: '4b922d352b479e53acca4c015e921cc271e3e384', sourceFiles: ['after-main-results.json', 'after-rerun-results.json'],
  scope: 'Disposable local fixtures only; public production readiness samples separate', matrix, captures: [...captures.values()], feedback,
  timing: { method: 'First rAF with changed computed pressed filter; next frame corroborates it; cart/pending commit measured after click. Pointer-down total also includes the deliberate held press.', samples: feedback.length, firstFeedbackFrameMs: range('firstVisibleFeedbackMs'), commitAfterClickMs: range('commitAfterClickMs'), heldProbeTotalMs: range('fromPointerDownMs'), violations: feedback.filter(row => row.firstVisibleFeedbackMs >= 100 || row.commitAfterClickMs >= 200) },
  captureObserverFailure: { original: main.error, retry: '414px dark plus all five failure checks rerun successfully; earlier failure retained, not presented as an application failure' },
  edgeChecks: rerun.checks.filter(row => typeof row === 'string' || !row.width), productionBusinessMutations: 0,
  cleanup: { localFlowDatabaseRows: rerun.cleanup.totalRows, localLatencyDatabaseRows: JSON.parse(await fs.readFile(`${out}/checks/local-latency.json`, 'utf8')).cleanup.totalRows, disposablePostgresContainer: 'stopped and removed after 184 passing tests and one passing soak' },
};
assert.equal(report.cleanup.localFlowDatabaseRows, 0); assert.equal(report.cleanup.localLatencyDatabaseRows, 0);
const recording = path.isAbsolute(rerun.recording) ? rerun.recording : path.join(out, rerun.recording);
const destination = `${out}/recordings/phase-5-walkthrough.webm`;
if (recording !== destination) await fs.rename(recording, destination);
rerun.recording = 'recordings/phase-5-walkthrough.webm';
await fs.writeFile(`${out}/after-rerun-results.json`, JSON.stringify(rerun, null, 2) + '\n');
for (const name of await fs.readdir(`${out}/recordings`)) if (name.endsWith('.webm') && name !== 'phase-5-walkthrough.webm') await fs.rm(`${out}/recordings/${name}`);
await fs.rm(`${out}/after/failure.png`, { force: true });
await fs.writeFile(`${out}/verification.json`, JSON.stringify(report, null, 2) + '\n');
await fs.writeFile(`${out}/cleanup.json`, JSON.stringify(report.cleanup, null, 2) + '\n');
console.log(JSON.stringify({ matrixCases: matrix.length, captures: captures.size, timing: report.timing, edges: report.edgeChecks, cleanup: report.cleanup }));
