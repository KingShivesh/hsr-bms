export const NAVIGATION = [
  { id: "floor", label: "Floor", icon: "ti-layout-grid", page: "live-floor", items: [
    { page: "live-floor", label: "Live tables", path: "/floor" },
    { page: "reservations", label: "Bookings", path: "/floor/bookings" },
    { page: "waitlist", label: "Waitlist", path: "/floor/waitlist" },
    { page: "tables", label: "Table controls", path: "/floor/controls", contextual: true },
  ] },
  { id: "menu", label: "Menu", icon: "ti-tools-kitchen-2", page: "food", items: [
    { page: "food", label: "Order", path: "/menu" },
    { page: "inventory", label: "Catalog & stock", path: "/menu/catalog", adminOnly: true },
  ] },
  { id: "people", label: "People", icon: "ti-users", page: "members", adminOnly: true, items: [
    { page: "members", label: "Customers", path: "/people" },
    { page: "tournaments", label: "Tournaments", path: "/people/tournaments" },
  ] },
  { id: "analytics", label: "Analytics", icon: "ti-chart-bar", page: "dashboard", adminOnly: true, items: [
    { page: "dashboard", label: "Overview", path: "/analytics/overview" },
    { page: "billing", label: "Sales", path: "/analytics/sales" },
    { page: "food-stats", label: "Food/Café", path: "/analytics/food" },
    { page: "analytics-tables", label: "Tables", path: "/analytics/tables" },
    { page: "analytics-members", label: "Members", path: "/analytics/members" },
    { page: "analytics-shifts", label: "Shifts", path: "/analytics/shifts" },
    { page: "staff", label: "Audit", path: "/analytics/audit" },
    { page: "food-history", label: "Counter orders", path: "/analytics/orders", contextual: true },
    { page: "reports", label: "Report archive", path: "/analytics/reports", contextual: true },
  ] },
  { id: "club", label: "Club", icon: "ti-settings", page: "closing", items: [
    { page: "closing", label: "Shift close", path: "/club" },
    { page: "operations", label: "Pricing & rules", path: "/club/pricing", adminOnly: true },
    { page: "settings", label: "Settings", path: "/club/settings", adminOnly: true },
  ] },
];

export const PAGE_TO_ROUTE = Object.fromEntries([
  ...NAVIGATION.flatMap(group => group.items.map(item => [item.page, item.path])),
  ...["help", "status", "changelog", "demo"].map(page => [page, `/${page}`]),
]);
export const ROUTE_TO_PAGE = Object.fromEntries(Object.entries(PAGE_TO_ROUTE).map(([page, path]) => [path, page]));
export const LEGACY_ROUTES = {
  "/dashboard": "dashboard", "/live-floor": "live-floor", "/inventory": "inventory",
  "/bookings": "reservations", "/customers": "members", "/sales": "billing",
  "/analytics": "reports", "/cafe-pos": "food", "/waitlist": "waitlist",
  "/legacy-table-controls": "tables", "/tournaments": "tournaments", "/daily-closing": "closing",
  "/pricing-rules": "operations", "/audit-log": "staff", "/settings": "settings",
};
export const ADMIN_ONLY_PAGES = new Set(NAVIGATION.flatMap(group => group.items
  .filter(item => group.adminOnly || item.adminOnly).map(item => item.page)));
export function groupForPage(page) { return NAVIGATION.find(group => group.items.some(item => item.page === page)); }
export function visibleGroups(role) { return NAVIGATION.filter(group => role === "admin" || !group.adminOnly); }
export function visibleItems(group, role) { return group.items.filter(item => !item.contextual && (role === "admin" || !item.adminOnly)); }
export function canonicalLocation(pathname, search = "", hash = "") {
  let page = LEGACY_ROUTES[pathname] || ROUTE_TO_PAGE[pathname];
  if (!page) return null;
  const params = new URLSearchParams(search);
  if (page === "reports") {
    const section = params.get("section");
    page = section === "tables" || section === "advanced" ? "analytics-tables" : section === "customers" ? "analytics-members" : section === "closing" || section === "insights" ? "analytics-shifts" : section === "audit" ? "staff" : "billing";
    if (section === "advanced") params.set("view", "insights");
    if (section === "session-edits") params.set("view", "edits");
    if (["tables", "advanced", "customers", "closing", "insights", "audit", "session-edits", "history"].includes(section)) params.delete("section");
  }
  if (page === "settings" && params.get("section") === "activity") {
    page = "staff";
    params.delete("section");
  }
  const query = params.toString();
  return `${PAGE_TO_ROUTE[page]}${query ? `?${query}` : ""}${hash}`;
}
export const FLOOR_PAGES = new Set(["live-floor", "reservations", "waitlist"]);
