import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
const root = '/private/tmp/hsr-pos-flow-audit/backend', out = '/private/tmp/hsr-pos6-checks';
const python = '/private/tmp/hsr-pos6-parity-venv/bin/python';
const database = 'postgresql+psycopg://postgres:postgres@127.0.0.1:55436/hsr_pos6';
const env = { ...process.env, APP_ENV: 'production', DATABASE_URL: database, HSR_TEST_DATABASE_URL: database, SECRET_KEY: 'phase6-local-parity-secret-at-least-32-characters', ALLOWED_ORIGINS: 'http://127.0.0.1:5206', PYTHONDONTWRITEBYTECODE: '1' };
const cases = ['test_database_reliability.py', 'test_session_engine.py', 'test_full_stack.py', 'test_session_controls.py', 'test_session_food_credit.py', 'test_identity_migrations.py', 'test_product_shell.py', 'test_money_integrity.py', 'test_floor_display.py', 'test_fast_ordering.py', 'test_fast_checkout.py', 'test_order_recovery.py'];
const report = { database: 'Disposable PostgreSQL 16 on localhost:55436', tests: [], soak: null };
function run(name, args) {
  const start = performance.now();
  const result = spawnSync(python, ['-B', ...args], { cwd: root, env, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  const log = (result.stdout + result.stderr).replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED_JWT]').split('\n').map(s => s.trimEnd()).join('\n').trimEnd() + '\n';
  fs.writeFileSync(`${out}/${name}.log`, log);
  const row = { name, exitCode: result.status, durationMs: Math.round(performance.now() - start), tests: [...log.matchAll(/Ran (\d+) tests?/g)].reduce((n, m) => n + Number(m[1]), 0) };
  if (name === 'postgres-soak') Object.assign(row, { result: log.match(/SOAK_TEST_RESULT=(\w+)/)?.[1], requests: Number(log.match(/requests=(\d+)/)?.[1]) });
  console.log(JSON.stringify(row));
  return row;
}
report.import = run('fresh-postgres-import', ['-c', 'from main import app; print(app.title)']);
if (report.import.exitCode === 0) for (const file of cases) {
  const row = run(file, [file]); report.tests.push(row);
  fs.writeFileSync(`${out}/postgres-parity.json`, JSON.stringify(report, null, 2) + '\n');
  if (row.exitCode !== 0) break;
}
if (report.import.exitCode === 0 && report.tests.length === cases.length && report.tests.every(t => t.exitCode === 0)) report.soak = run('postgres-soak', ['soak_test.py', '--database-url', database, '--duration-seconds', '1', '--interval-seconds', '0']);
report.totalTests = report.tests.reduce((n, t) => n + t.tests, 0);
report.passed = report.import.exitCode === 0 && report.totalTests === 184 && report.tests.every(t => t.exitCode === 0) && report.soak?.exitCode === 0;
fs.writeFileSync(`${out}/postgres-parity.json`, JSON.stringify(report, null, 2) + '\n');
process.exitCode = report.passed ? 0 : 1;
