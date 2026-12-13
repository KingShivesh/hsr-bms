import test from "node:test";
import assert from "node:assert/strict";
import { sessionDisplay } from "../src/features/live-floor/displayEstimate.js";
import { pauseTable } from "../src/features/live-floor/optimistic.js";

const snapshot = () => ({ elapsed_seconds: 59, elapsed_ms_current: 59_000, running_total: 25, play_estimate: 4,
  tax_estimate: 1, food_total: 20, tariff_mode: "hourly", display_projection: { valid_for_ms: 120_000, points: [
    { after_elapsed_ms: 60_000, total: 34, play: 9, peak_surcharge: 1, gst_amt: 5 },
    { after_elapsed_ms: 120_000, total: 40, play: 14, peak_surcharge: 2, gst_amt: 6 },
    { after_elapsed_ms: 180_000, total: 46, play: 19, peak_surcharge: 3, gst_amt: 7 },
  ] } });

test("uses only server supplied rounded points after a minute boundary", () => {
  assert.equal(sessionDisplay(snapshot(), 1).total, 25);
  assert.equal(sessionDisplay(snapshot(), 2).total, 34);
  assert.equal(sessionDisplay(snapshot(), 62).total, 40);
});
test("paused, frame, package and pending sessions do not extrapolate", () => {
  for (const flags of [{ paused: true }, { tariff_mode: "frame" }, { tariff_mode: "package" }, { pending: true }]) {
    assert.equal(sessionDisplay({ ...snapshot(), ...flags }, 62).total, 25);
  }
  assert.equal(sessionDisplay({ ...snapshot(), paused: true }, 62).elapsedSeconds, 59);
});
test("expires lookahead and never selects points beyond its validity", () => {
  const display = sessionDisplay(snapshot(), 200);
  assert.equal(display.total, 40);
  assert.equal(display.stale, true);
});
test("older backend snapshots remain readable without a second billing formula", () => {
  const session = snapshot(); delete session.display_projection;
  assert.equal(sessionDisplay(session, 62).total, 25);
  assert.equal(sessionDisplay(session, 62).elapsedSeconds, 121);
});
test("new REST snapshots replace estimates and no snapshot fields are mutated", () => {
  const session = snapshot(), original = structuredClone(session);
  sessionDisplay(session, 80);
  assert.deepEqual(session, original);
  assert.equal(sessionDisplay({ ...session, running_total: 70 }, 0).total, 70);
  assert.equal(sessionDisplay(null).total, 0);
});
test("optimistic pause freezes the displayed estimate, not an older server amount", () => {
  const session = snapshot(), displayed = sessionDisplay(session, 2);
  const paused = pauseTable({ session }, true, displayed.elapsedSeconds, 2, displayed);
  assert.equal(sessionDisplay(paused.session, 3).total, 34);
  assert.equal(sessionDisplay(paused.session, 3).elapsedSeconds, 61);
  assert.equal(session.running_total, 25);
});
