import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "bootstrap/dist/css/bootstrap.min.css";
import "@fontsource-variable/syne";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";
import "./style.css";
import "./design-tokens.css";
import "./table-states.css";
import "./presentation.css";
import "./perceived-speed.css";
import "./product/product-shell.css";
import "./legacy-presentation.css";
import "./interaction-polish.css";
import "./navigation.css";
import App from "./App.jsx";
import TooltipHost from "./components/ui/TooltipHost.jsx";
import RouteErrorBoundary from "./components/RouteErrorBoundary.jsx";

window.HSRTheme.sync();
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/counter-sw.js", { updateViaCache: "none" }).catch(() => {
    // Draft persistence still works; an uncached offline reload needs connectivity.
  }), { once: true });
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <RouteErrorBoundary>
      <App />
      <TooltipHost />
    </RouteErrorBoundary>
  </StrictMode>,
);
