import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { FLOOR_PAGES, canonicalLocation } from "../src/navigation.js";
import { seatingTargets, completeSeatingSnapshot } from "../src/features/live-floor/seating.js";
import { HSR_TABLES } from "../src/config/hsrTables.js";

const snapshot = () => HSR_TABLES.map(table => ({ id: table.id, status_key: "available" }));
test("Floor, Bookings and Waitlist share one route workspace", () => {
  assert.deepEqual([...FLOOR_PAGES], ["live-floor", "reservations", "waitlist"]);
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  assert.equal((app.match(/<LiveFloor\b/g) || []).length, 1);
  assert.equal(app.includes('<BookingsPage'), false);
  assert.match(app, /key=\{FLOOR_PAGES.has\(page\) \? "floor-workspace"/);
  for (const [old, current] of [["/bookings", "/floor/bookings"], ["/waitlist", "/floor/waitlist"]]) {
    assert.equal(canonicalLocation(old, "?table=t4&action=checkout", "#details"), `${current}?table=t4&action=checkout#details`);
  }
});
test("only complete canonical snapshots allow seating", () => {
  assert.equal(completeSeatingSnapshot(snapshot()), true);
  for (const rows of [null, [], snapshot().slice(1), snapshot().map(row => ({ ...row, status_key: "unknown" }))]) {
    assert.equal(completeSeatingSnapshot(rows), false);
    assert.deepEqual(seatingTargets(rows), []);
  }
});
test("running, paused and maintenance never become queue targets", () => {
  const rows = snapshot();
  rows[0] = { ...rows[0], status_key: "running", session: {} };
  rows[1] = { ...rows[1], status_key: "paused", session: { paused: true } };
  rows[2] = { ...rows[2], status_key: "maintenance", maintenance: {} };
  assert.deepEqual(seatingTargets(rows).map(row => row.table.id), ["t4", "t5"]);
});
test("snapshot contradictions fail closed", () => {
  const rows = snapshot();
  rows[0].session = {};
  rows[1].maintenance = {};
  assert.deepEqual(seatingTargets(rows).map(row => row.table.id), ["t3", "t4", "t5"]);
});
test("queue targets respect type; specific bookings respect table and type", () => {
  assert.deepEqual(seatingTargets(snapshot(), { table_type: "POOL" }).map(row => row.table.id), ["t5"]);
  assert.deepEqual(seatingTargets(snapshot(), { table_id: "T4", table_type: "SNOOKER" }).map(row => row.table.id), ["t4"]);
  assert.deepEqual(seatingTargets(snapshot(), { table_id: "T4", table_type: "POOL" }), []);
});
test("only the owning booking can check in to a reserved card", () => {
  const rows = snapshot();
  rows[3] = { ...rows[3], status_key: "reserved", booking: { id: 42 } };
  assert.equal(seatingTargets(rows).some(row => row.table.id === "t4"), false);
  assert.deepEqual(seatingTargets(rows, { table_id: "T4", booking_id: "42" }).map(row => row.table.id), ["t4"]);
  assert.deepEqual(seatingTargets(rows, { table_id: "T4", booking_id: 43 }), []);
  delete rows[3].booking;
  assert.deepEqual(seatingTargets(rows, { table_id: "T4", booking_id: 42 }), []);
});
test("panels consume the Floor snapshot, not a second table-state request", () => {
  const bookings = readFileSync(new URL("../src/features/bookings/BookingsPage.jsx", import.meta.url), "utf8");
  assert.equal(bookings.includes("getTableState"), false);
  assert.match(bookings, /seatingTargets\(tables/);
  const queue = readFileSync(new URL("../src/components/tabs/ClubSuiteTab.jsx", import.meta.url), "utf8");
  assert.match(queue, /compact && view === "waitlist" \? WORKSPACE_LOADERS.waitlist.slice\(0, 1\)/);
  assert.match(queue, /tableState: loadError \? \[\] : sharedTables/);
});
