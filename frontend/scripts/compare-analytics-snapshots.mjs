import assert from "node:assert/strict";
import fs from "node:fs/promises";

const [beforePath, afterPath] = process.argv.slice(2);
if (!beforePath || !afterPath) throw new Error("Pass before.json and after.json");
const before = JSON.parse(await fs.readFile(beforePath, "utf8"));
const after = JSON.parse(await fs.readFile(afterPath, "utf8"));
// Running-floor estimates advance with wall time, unlike completed sales.
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "live_floor_value").map(([key, item]) => [key, stable(item)]));
  return value;
}
assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort());
const results = Object.keys(before).map(endpoint => {
  assert.deepEqual(stable(after[endpoint]), stable(before[endpoint]), endpoint);
  return { endpoint, equal: true };
});
console.log(JSON.stringify({ method: "Same disposable QA database, legacy endpoints before and after; excludes only wall-clock live_floor_value", passed: results.length, failed: 0, results }, null, 2));
