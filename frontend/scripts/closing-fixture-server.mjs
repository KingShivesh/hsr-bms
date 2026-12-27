// Local-only browser fixtures. Never proxies requests or uses a real database/token.
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const beforeRoot = path.resolve(process.env.CLOSING_BEFORE_DIST || "/private/tmp/hsr-closing-before/frontend/dist");
const afterRoot = path.join(root, "frontend/dist");
const ports = { before: 5188, after: 5189, api: 8831 };
const defaults = { reportDelayMs: 100, insightsDelayMs: 3000, reportStatus: 200,
  insightsStatus: 200, holdReport: false, holdInsights: false, insightsDate: "26/12/2026",
  insightsTitle: "QA insight", invalidReport: false, incompleteReport: false };
let config = { ...defaults };
let sequence = 0;
const requests = [];
const pending = [];
const servers = [];
const tables = Array.from({ length: 5 }, (_, i) => ({ id: `t${i + 1}`, num: i + 1,
  label: i < 2 ? "Wiraka" : i < 4 ? "English" : "Pool", type: i === 4 ? "POOL" : "SNOOKER",
  rate: i < 2 ? 320 : i < 4 ? 270 : 170, session: null, booking: null, maintenance: null,
  status_key: "available", status_label: "Available", elapsed_seconds: 0, running_total: 0 }));
const floor = { tables, active_sessions: [], maintenance: [], rates: { wr: 320, sr: 270, pr: 170 },
  active_tables: 0, idle_tables: 5, summary: { active_tables: 0, idle_tables: 5, live_value: 0 }, attention: [] };
const closing = { date: "26/12/2026", total_revenue: 1000, play_revenue: 900, food_revenue: 100,
  food_only_revenue: 234, total_sessions: 2, cash_total: 1000, upi_total: 234, card_total: 0,
  food_only_payment_breakdown: { Cash: 0, UPI: 234, Card: 0 },
  active_tables: 0, can_close_day: true, open_tables: [], idle_tables: ["T1", "T2", "T3", "T4", "T5"],
  table_breakdown: { T1: { sessions: 2, revenue: 1000 } }, food_breakdown: { Tea: 2 }, corrections_today: [],
  reconciliation: { ok: true, errors: [], warnings: [], legacy_review_required: false,
    receipt_total: 1234, collected_total: 1234, credit_total: 0, delta: 0,
    transactions_checked: 2, counter_orders_checked: 1 },
  day_close: { closed: false, opened_float: 0, counted_cash: 0, notes: "" } };

function json(res, status, body) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}
function stats() {
  return { config, requests, pending: pending.map(({ id, kind, payload }) => ({ id, kind, date: payload.date })),
    businessWrites: requests.filter(r => !["GET", "OPTIONS"].includes(r.method) && r.path !== "/auth/login") };
}
async function body(req) {
  let value = "";
  for await (const chunk of req) {
    value += chunk;
    if (value.length > 16384) throw new Error("Fixture control body too large");
  }
  return value ? JSON.parse(value) : {};
}
const control = `<!doctype html><html><head><title>Closing QA controls</title></head><body>
<h1>Local Closing fixtures</h1><p>No production forwarding or database.</p>
<label>Configuration<textarea id="config" rows="14" cols="90"></textarea></label>
<button id="apply">Apply configuration</button><button id="refresh">Refresh counts</button>
<button id="report">Release next report</button><button id="insights">Release next insights</button>
<button id="reset">Reset fixture</button><pre id="stats"></pre>
<script>
async function refresh(){const d=await(await fetch('/__qa/stats')).json();document.querySelector('#stats').textContent=JSON.stringify(d,null,2);return d;}
document.querySelector('#refresh').onclick=refresh;
document.querySelector('#apply').onclick=async()=>{await fetch('/__qa/config',{method:'POST',body:document.querySelector('#config').value});await refresh();};
for(const kind of ['report','insights'])document.querySelector('#'+kind).onclick=async()=>{await fetch('/__qa/release',{method:'POST',body:JSON.stringify({kind})});await refresh();};
document.querySelector('#reset').onclick=async()=>{await fetch('/__qa/reset',{method:'POST'});const d=await refresh();document.querySelector('#config').value=JSON.stringify(d.config,null,2);};
refresh().then(d=>document.querySelector('#config').value=JSON.stringify(d.config,null,2));
</script></body></html>`;

const api = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1:8831");
  const origin = req.headers.origin;
  if (origin && !Object.values(ports).some(port => origin === `http://127.0.0.1:${port}`)) return json(res, 403, { detail: "Local fixtures only" });
  if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Client-Request-Id, Idempotency-Key");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
  try {
    if (url.pathname === "/__qa") { res.writeHead(200, { "Content-Type": "text/html" }); res.end(control); return; }
    if (url.pathname === "/__qa/stats") return json(res, 200, stats());
    if (url.pathname === "/__qa/config" && req.method === "POST") {
      const next = await body(req);
      for (const key of Object.keys(next)) if (!(key in defaults)) throw new Error("Unknown fixture option");
      config = { ...config, ...next };
      return json(res, 200, stats());
    }
    if (url.pathname === "/__qa/release" && req.method === "POST") {
      const { kind } = await body(req);
      const index = pending.findIndex(row => row.kind === kind);
      if (index < 0) return json(res, 404, { detail: "No pending fixture" });
      const [row] = pending.splice(index, 1);
      json(row.res, row.status, row.payload);
      return json(res, 200, stats());
    }
    if (url.pathname === "/__qa/reset" && req.method === "POST") {
      for (const row of pending.splice(0)) json(row.res, 503, { detail: "QA fixture reset" });
      config = { ...defaults };
      requests.length = 0;
      return json(res, 200, stats());
    }
    const id = ++sequence;
    requests.push({ id, method: req.method, path: url.pathname, day: url.searchParams.get("day"), at: Date.now() });
    if (req.method === "POST" && url.pathname === "/auth/login") return json(res, 200, { token: "qa-closing-browser-fixture-not-a-real-token", role: "admin", username: "qa-owner" });
    if (req.method !== "GET") return json(res, 405, { detail: "Business writes disabled in fixture" });
    if (url.pathname === "/reports/closing-report" || url.pathname === "/reports/closing-insights") {
      const kind = url.pathname.endsWith("closing-report") ? "report" : "insights";
      const state = { ...config };
      const status = state[`${kind}Status`];
      const payload = status !== 200 ? { detail: `QA ${kind} failure` } : kind === "report"
        ? state.invalidReport ? { date: null } : { ...closing, date: url.searchParams.get("day") || closing.date,
          ...(state.incompleteReport ? { reconciliation: null } : {}) }
        : { date: state.insightsDate, insights: [{ type: "critical", title: state.insightsTitle, detail: "Disposable browser fixture" }] };
      if (state[kind === "report" ? "holdReport" : "holdInsights"]) {
        pending.push({ id, kind, res, status, payload });
      } else setTimeout(() => json(res, status, payload), state[`${kind}DelayMs`]);
      return;
    }
    const fixtures = {
      "/health": { status: "ok" }, "/ready": { status: "ok", database: "ok", financial_integrity_version: 2, order_recovery_version: 1 },
      "/auth/me": { username: "qa-owner", role: "admin" },
      "/product/context": { profile: { name: "HSR QA", logo: "", address: "", phone: "", gst: "", upiId: "" }, version: 1, deployment: "single_club" },
      "/product/setup": { setup: { dismissed: true, collapsed: true }, steps: [] },
      "/reports/summary": { sale: 0, cust: 0, food: 0, active_tables: 0, sessions: 0, avg_time: 0, top_table: "-" },
      "/sessions/alerts": { alerts: [], owner_summaries: [], config: {} },
      "/sessions/tables": floor, "/sessions/live-floor": floor, "/sessions/active": [],
      "/members/recent": [], "/bookings": [], "/waitlist": [], "/settings/menu": {},
      "/settings/rates": floor.rates, "/operations/peak-hours": [],
      "/operations/current-rate": { is_peak: false, label: "Standard", multiplier: 1 },
    };
    if (url.pathname === "/events/stream") return json(res, 503, { detail: "SSE disabled in local fixture" });
    if (Object.hasOwn(fixtures, url.pathname)) return json(res, 200, fixtures[url.pathname]);
    return json(res, 404, { detail: `Unconfigured QA read: ${url.pathname}` });
  } catch (error) { json(res, 400, { detail: error.message }); }
});

const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ico": "image/x-icon" };
for (const [name, directory] of [["before", beforeRoot], ["after", afterRoot]]) {
  await fs.access(path.join(directory, "index.html"));
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
      let file = path.resolve(directory, `.${pathname}`);
      if (!file.startsWith(directory + path.sep) && file !== directory) throw new Error("Invalid path");
      if (!path.extname(pathname)) file = path.join(directory, "index.html");
      const data = await fs.readFile(file);
      res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream",
        "Cache-Control": "no-store", "Content-Security-Policy": "connect-src 'self' http://127.0.0.1:8831" });
      res.end(data);
    } catch { res.writeHead(404); res.end("Not found"); }
  });
  server.listen(ports[name], "127.0.0.1");
  servers.push(server);
}
api.listen(ports.api, "127.0.0.1");
servers.push(api);
console.log(JSON.stringify({ before: "http://127.0.0.1:5188/club", after: "http://127.0.0.1:5189/club", controls: "http://127.0.0.1:8831/__qa", productionForwarding: false }));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => {
  for (const row of pending.splice(0)) row.res.destroy();
  for (const server of servers) server.closeAllConnections();
  for (const server of servers) server.close();
});
