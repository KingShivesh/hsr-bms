// Loopback-only fault server. Never included in the application build.
import { createServer } from "vite";

let missing = false;
const server = await createServer({
  server: { host: "127.0.0.1", port: 5219, strictPort: true },
  plugins: [{ name: "stage1a-local-asset-fault", configureServer(server) {
    server.middlewares.use((request, response, next) => {
      if (request.method === "POST" && ["/__qa/fail-module", "/__qa/restore-module"].includes(request.url)) {
        missing = request.url === "/__qa/fail-module";
        response.end("ok");
        return;
      }
      if (missing && request.url.startsWith("/src/components/tabs/OperationsTab.jsx")) {
        response.writeHead(404, { "Content-Type": "text/html", "Cache-Control": "no-store" });
        response.end("QA missing page module");
        return;
      }
      next();
    });
  } }],
});
await server.listen();
server.printUrls();
