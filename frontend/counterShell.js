import { createHash } from "node:crypto";
import { PAGE_TO_ROUTE, LEGACY_ROUTES } from "./src/navigation.js";

// Only immutable build assets and the public HTML shell enter this cache.
export default function counterShell() {
  return { name: "hsr-counter-shell", apply: "build", enforce: "post",
    generateBundle(_options, bundle) {
      const files = ["/index.html", ...Object.keys(bundle).filter(name => /^assets\/.*\.(js|css|woff2?|png|webp|svg)$/.test(name)).map(name => `/${name}`)];
      const version = createHash("sha256").update(JSON.stringify(files)).digest("hex").slice(0, 16);
      const routes = [...new Set(["/", "/login", ...Object.values(PAGE_TO_ROUTE), ...Object.keys(LEGACY_ROUTES)])];
      this.emitFile({ type: "asset", fileName: "counter-sw.js", source: `
const CACHE = "hsr-counter-shell-${version}";
const FILES = ${JSON.stringify(files)};
const PATHS = new Set(FILES);
const ROUTES = new Set(${JSON.stringify(routes)});
self.addEventListener("install", event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES))));
self.addEventListener("activate", event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith("hsr-counter-shell-") && name !== CACHE) await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener("fetch", event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    if (!ROUTES.has(url.pathname)) return;
    event.respondWith((async () => {
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 3000);
      try { return await fetch(request, { signal: controller.signal }); }
      catch { return await caches.match("/index.html", { cacheName: CACHE }) || Response.error(); }
      finally { clearTimeout(timer); }
    })());
  } else if (PATHS.has(url.pathname)) {
    event.respondWith(caches.match(url.pathname, { cacheName: CACHE }).then(cached => cached || fetch(request)));
  }
});
` });
    },
  };
}
