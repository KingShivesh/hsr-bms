import test from "node:test";
import assert from "node:assert/strict";
import { businessDateISO, carryAnalyticsRange, resolveAnalyticsRange } from "../src/features/analytics/rangeModel.js";
import { canonicalLocation, NAVIGATION, ADMIN_ONLY_PAGES } from "../src/navigation.js";

test("business date changes at 3 AM IST, independent of device timezone", () => {
  assert.equal(businessDateISO(Date.parse("2026-12-18T21:29:59.999Z")), "2026-12-18");
  assert.equal(businessDateISO(Date.parse("2026-12-18T21:30:00.000Z")), "2026-12-19");
});
test("presets include complete business dates, not a rolling seven calendar timestamps", () => {
  const now = Date.parse("2026-12-19T12:00:00Z");
  assert.deepEqual(resolveAnalyticsRange("period=week", now).params, { from_date: "2026-12-13", to_date: "2026-12-19" });
  assert.equal(resolveAnalyticsRange("period=month", now).from, "2026-12-01");
  assert.equal(resolveAnalyticsRange("period=all", now).from, "");
});
test("custom filters reject malformed, partial, reversed and impossible dates", () => {
  for (const text of ["period=unknown", "period=custom", "period=custom&from=2026-01-01", "period=custom&from=2026-02-30&to=2026-03-01", "period=custom&from=2026-12-20&to=2026-12-19"]) assert.equal(resolveAnalyticsRange(text).valid, false, text);
  assert.equal(resolveAnalyticsRange("period=custom&from=2024-02-29&to=2024-03-01").valid, true);
});
test("section navigation carries dates, not table actions or old subviews", () => {
  assert.equal(carryAnalyticsRange("period=custom&from=2026-01-01&to=2026-01-03&table=t1&view=edits").toString(), "period=custom&from=2026-01-01&to=2026-01-03");
});
test("five report domains are direct Analytics destinations, all owner-only", () => {
  const group = NAVIGATION.find(row => row.id === "analytics");
  for (const label of ["Sales", "Food/Café", "Tables", "Members", "Shifts"]) {
    const item = group.items.find(row => row.label === label); assert.ok(item); assert.ok(ADMIN_ONLY_PAGES.has(item.page));
  }
});
test("old report deep links lead to their single retained capability", () => {
  assert.equal(canonicalLocation("/analytics/reports", "?section=tables&period=all"), "/analytics/tables?period=all");
  assert.equal(canonicalLocation("/analytics", "?section=customers"), "/analytics/members");
  assert.equal(canonicalLocation("/analytics/reports", "?section=session-edits"), "/analytics/sales?view=edits");
  assert.equal(canonicalLocation("/analytics/reports", "?section=advanced"), "/analytics/tables?view=insights");
});
