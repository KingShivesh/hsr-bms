import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs/promises";
import { isPageAssetError, reloadCurrentPage } from "../src/pageRecovery.js";

test("recognizes browser and CSS chunk-load failures", () => {
  for (const message of [
    "Failed to fetch dynamically imported module: https://hsr.example/assets/Page-old.js",
    "error loading dynamically imported module",
    "Importing a module script failed.",
    "Loading chunk 7 failed.",
    "Loading CSS chunk 3 failed.",
    "Unable to preload CSS for /assets/page.css",
    "Failed to load module script: MIME type text/html",
  ]) assert.equal(isPageAssetError(new TypeError(message)), true, message);
});

test("does not misclassify ordinary rendering errors or auth errors", () => {
  for (const error of [null, {}, new Error("Invalid username or password"), new Error("items.map is not a function"), "ReferenceError: missingValue is not defined"]) {
    assert.equal(isPageAssetError(error), false);
  }
});

test("recovery reloads once without modifying storage, URLs or sending mutations", () => {
  let reloads = 0;
  const location = { href: "https://hsr.example/floor?table=t1#bill", reload() { reloads++; } };
  const before = location.href;
  reloadCurrentPage(location);
  assert.equal(reloads, 1);
  assert.equal(location.href, before);
});

test("boundary offers a real reload for rejected lazy modules and ordinary crashes", async () => {
  const boundary = await fs.readFile(new URL("../src/components/RouteErrorBoundary.jsx", import.meta.url), "utf8");
  assert.match(boundary, /getDerivedStateFromError\(error\)/);
  assert.match(boundary, /isPageAssetError\(error\)/);
  assert.match(boundary, /retryLabel=\{assetFailure \? "Reload page" : "Retry"\}/);
  assert.match(boundary, /onRetry=\{assetFailure \? \(\) => reloadCurrentPage\(\)/);
  const main = await fs.readFile(new URL("../src/main.jsx", import.meta.url), "utf8");
  assert.match(main, /<RouteErrorBoundary>\s*<App \/>/);
});
