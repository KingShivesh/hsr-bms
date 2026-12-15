import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { PNG } from "pngjs";

const root = "../docs/pos-fast-checkout-phase-3";
async function tile(paths, columns, output) {
  const originals = await Promise.all(paths.map(async path => PNG.sync.read(await fs.readFile(path))));
  const { width, height } = originals[0];
  assert.ok(originals.every(png => png.width === width && png.height === height));
  const sheet = new PNG({ width: width * columns, height: height * Math.ceil(paths.length / columns) });
  originals.forEach((png, index) => PNG.bitblt(png, sheet, 0, 0, width, height, index % columns * width, Math.floor(index / columns) * height));
  await fs.writeFile(output, PNG.sync.write(sheet));
}
for (const width of [1440, 375, 414]) {
  await tile(["light", "dark"].flatMap(theme => ["before", "after"].map(stage => `${root}/comparison/${stage}-checkout-${theme}-${width}.png`)), 2, `${root}/comparison/before-after-${width}.png`);
}
await tile(["light", "dark"].flatMap(theme => ["cash", "upi", "credit", "split"].map(mode => `${root}/browser/checkout-${mode}-${theme}-375.png`)), 4, `${root}/comparison/all-modes-375.png`);
const sources = ["src/design-tokens.css", "src/table-states.css", "src/presentation.css", "src/index.css", "src/main.jsx"];
const preservation = { baseline: "f6b6d813a921f628abab43cfc54e94313da2e60d", sources: [], fonts: [] };
const sha = value => createHash("sha256").update(value).digest("hex");
for (const path of sources) {
  const current = await fs.readFile(path), baseline = execFileSync("git", ["show", `${preservation.baseline}:frontend/${path}`]);
  assert.ok(current.equals(baseline), `Approved source changed: ${path}`);
  preservation.sources.push({ path, sha256: sha(current), unchanged: true });
}
const previous = JSON.parse(await fs.readFile("../docs/pos-fast-ordering-phase-2/comparison/measurements.json"));
for (const font of previous.fonts) {
  const current = sha(await fs.readFile(`/private/tmp/hsr-pos3-dist${font.path}`));
  assert.equal(current, font.sha256, `Approved font changed: ${font.path}`);
  preservation.fonts.push({ path: font.path, sha256: current, unchanged: true });
}
await fs.writeFile(`${root}/comparison/preservation.json`, JSON.stringify(preservation, null, 2) + "\n");
console.log(JSON.stringify({ untouchedScreenshots: true, sources: preservation.sources.length, fonts: preservation.fonts.length }));
