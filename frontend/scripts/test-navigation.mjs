import assert from "node:assert/strict";
import test from "node:test";
import { NAVIGATION, PAGE_TO_ROUTE, ROUTE_TO_PAGE, LEGACY_ROUTES, ADMIN_ONLY_PAGES, canonicalLocation, groupForPage, visibleGroups, visibleItems } from "../src/navigation.js";

test("five Owner destinations, three permitted Staff destinations", () => {
  assert.deepEqual(visibleGroups("admin").map(group => group.label), ["Floor", "Menu", "People", "Analytics", "Club"]);
  assert.deepEqual(visibleGroups("staff").map(group => group.label), ["Floor", "Menu", "Club"]);
  for (const group of visibleGroups("staff")) for (const item of visibleItems(group, "staff")) assert.equal(ADMIN_ONLY_PAGES.has(item.page), false);
});
test("every workspace has exactly one group and one canonical route", () => {
  const pages = NAVIGATION.flatMap(group => group.items.map(item => item.page));
  assert.equal(new Set(pages).size, pages.length);
  assert.equal(new Set(Object.values(PAGE_TO_ROUTE)).size, Object.keys(PAGE_TO_ROUTE).length);
  for (const page of pages) { assert.ok(groupForPage(page)); assert.equal(ROUTE_TO_PAGE[PAGE_TO_ROUTE[page]], page); }
});
for (const [oldPath, page] of Object.entries(LEGACY_ROUTES)) {
  test(`old link ${oldPath} preserves table, action, section and anchor`, () => {
    assert.equal(canonicalLocation(oldPath, "?table=t2&action=checkout&section=team", "#details"), `${PAGE_TO_ROUTE[page]}?table=t2&action=checkout&section=team#details`);
  });
}
test("old Settings activity has one audit destination", () => {
  for (const path of ["/settings", "/club/settings"]) assert.equal(canonicalLocation(path, "?section=activity&actor=staff"), "/analytics/audit?actor=staff");
});
test("canonical routes are stable; unknown links remain not-found", () => {
  for (const path of Object.values(PAGE_TO_ROUTE)) assert.equal(canonicalLocation(path, "?table=t1"), `${path}?table=t1`);
  assert.equal(canonicalLocation("/not-a-page"), null);
});
test("contextual controls stay accessible without another primary destination", () => {
  assert.equal(PAGE_TO_ROUTE.tables, "/floor/controls");
  assert.equal(visibleItems(groupForPage("tables"), "admin").some(item => item.page === "tables"), false);
  for (const page of ["dashboard", "reports", "billing", "food-stats", "food-history", "inventory", "staff", "settings", "operations", "members", "tournaments"]) assert.ok(ADMIN_ONLY_PAGES.has(page));
});
