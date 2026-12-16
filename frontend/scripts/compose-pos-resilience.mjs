import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { PNG } from "pngjs";
const out = "../docs/pos-resilience-phase-5";
await fs.mkdir(`${out}/comparison`, { recursive: true });
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
for (const width of [1440, 375, 414]) {
  const inputs = [];
  for (const theme of ["light", "dark"]) for (const [stage, name] of [["before", "returned"], ["after", "offline-restored"]]) inputs.push(PNG.sync.read(await fs.readFile(`${out}/${stage}/${name}-${theme}-${width}.png`)));
  const height = inputs[0].height, result = new PNG({ width: width * 2, height: height * 2 });
  inputs.forEach((image, i) => { if (image.width !== width || image.height !== height) throw Error("Mismatched viewport"); PNG.bitblt(image, result, 0, 0, width, height, i % 2 * width, Math.floor(i / 2) * height); });
  await fs.writeFile(`${out}/comparison/recovery-${width}.png`, PNG.sync.write(result));
}
const files = ["src/design-tokens.css", "src/style.css", "src/presentation.css", "src/legacy-presentation.css", "src/index.css", "src/perceived-speed.css"];
const sources = [];
for (const file of files) {
  const before = execFileSync("git", ["show", `80ad21f:frontend/${file}`]), after = await fs.readFile(file);
  sources.push({ file, before: sha(before), after: sha(after), unchanged: sha(before) === sha(after) });
}
const fonts = [];
for (const name of (await fs.readdir("/private/tmp/hsr-pos5-dist/assets")).filter(name => /\.woff2?$/.test(name))) {
  const before = await fs.readFile(`/private/tmp/hsr-pos5-before-dist/assets/${name}`), after = await fs.readFile(`/private/tmp/hsr-pos5-dist/assets/${name}`);
  fonts.push({ name, before: sha(before), after: sha(after), unchanged: sha(before) === sha(after) });
}
if (![...sources, ...fonts].every(row => row.unchanged)) throw Error("Approved palette or fonts changed");
await fs.writeFile(`${out}/comparison/preservation.json`, JSON.stringify({ baseline: "80ad21f", sources, fonts }, null, 2) + "\n");
console.log(JSON.stringify({ comparisons: 3, unchangedSources: sources.length, unchangedFonts: fonts.length }));
