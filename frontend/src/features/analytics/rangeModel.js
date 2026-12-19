export const ANALYTICS_RANGE_KEYS = ["period", "from", "to"];
export const RANGE_OPTIONS = [["today", "Today"], ["week", "Last 7 business days"], ["month", "This month"], ["all", "All time"], ["custom", "Custom dates"]];
export function businessDateISO(now = Date.now()) {
  const shifted = new Date(now - 3 * 60 * 60 * 1000);
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(shifted).map(p => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
function validISO(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
  const at = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === value;
}
export function resolveAnalyticsRange(search, now = Date.now()) {
  const query = new URLSearchParams(search);
  const kind = query.get("period") || "today";
  let from = "", to = "";
  const today = businessDateISO(now);
  if (kind === "today") from = to = today;
  else if (kind === "week") {
    to = today;
    from = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10);
  } else if (kind === "month") { from = today.slice(0, 8) + "01"; to = today; }
  else if (kind === "custom") { from = query.get("from") || ""; to = query.get("to") || ""; }
  const valid = RANGE_OPTIONS.some(([id]) => id === kind) && (kind === "all" || (validISO(from) && validISO(to) && from <= to));
  return { kind, from, to, valid, key: `${kind}:${from}:${to}`, params: { from_date: from, to_date: to }, label: kind === "custom" ? `${from} to ${to}` : RANGE_OPTIONS.find(([id]) => id === kind)?.[1] || "Invalid range" };
}
export function carryAnalyticsRange(search) {
  const current = new URLSearchParams(search), next = new URLSearchParams();
  for (const key of ANALYTICS_RANGE_KEYS) if (current.has(key)) next.set(key, current.get(key));
  return next;
}
