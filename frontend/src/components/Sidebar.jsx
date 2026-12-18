import { Button as HsrButton, Icon as HsrIcon } from "./ui/index.js";
import { useState } from "react";
import { ClubMenu, ProductFooter } from "../product/ProductMenus.jsx";
import { prefetchPage } from "../routes.js";
import { groupForPage, visibleGroups } from "../navigation.js";

export default function Sidebar({ page, setPage, onLogout, activeTables, role = "admin" }) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("sidebarCollapsed") === "true");
  const [mobileOpen, setMobileOpen] = useState(false);

  function setCollapsedPersisted(next) {
    setCollapsed(next);
    localStorage.setItem("sidebarCollapsed", String(next));
  }

  function navigate(nextPage, options) {
    setPage(nextPage, options);
    setMobileOpen(false);
  }

  const compact = collapsed && !mobileOpen;
  const activeGroup = groupForPage(page)?.id;
  const groups = visibleGroups(role);

  return (
    <aside
      className={`sidebar cf-sidebar navigation-five ${compact ? "collapsed" : ""} ${mobileOpen ? "mobile-open" : ""}`}
    >
      <div className="cf-sidebar-head">
        <ClubMenu onNavigate={navigate} />
        <HsrButton native
          type="button"
          className="cf-collapse-btn"
          onClick={() => setCollapsedPersisted(!collapsed)}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <HsrIcon className={`ti ${collapsed ? "ti-chevron-right" : "ti-chevron-left"}`} aria-hidden="true" />
        </HsrButton>
        <HsrButton native
          type="button"
          className="sb-mobile-toggle"
          onClick={() => setMobileOpen((open) => !open)}
          aria-label={mobileOpen ? "Collapse navigation" : "Expand navigation"}
        >
          <HsrIcon className={`ti ${mobileOpen ? "ti-x" : "ti-menu-2"}`} aria-hidden="true" />
        </HsrButton>
      </div>

      <div className="cf-quick-shell cf-quick-shell-compact">
        <div className="cf-role-scope">
          <HsrIcon className={`ti ${role === "admin" ? "ti-shield-check" : "ti-user-check"}`} aria-hidden="true" />
          <span>{role === "admin" ? "Owner access" : "Staff access"}</span>
        </div>
      </div>

      <nav className="cf-nav" aria-label="Main navigation">
        {groups.map((group) => (
              <HsrButton native
                type="button"
                key={group.id}
                className={`sb-item ${activeGroup === group.id ? "active" : ""}`}
                onClick={() => navigate(group.page)}
                onPointerEnter={() => prefetchPage(group.page)}
                onFocus={() => prefetchPage(group.page)}
                aria-label={group.label}
                aria-current={activeGroup === group.id ? "page" : undefined}
              >
                <HsrIcon className={`ti ${group.icon}`} aria-hidden="true" />
                <span className="sb-label">{group.label}</span>
                {group.id === "floor" && activeTables > 0 && <span className="sb-badge" data-tone="success">{activeTables}</span>}
              </HsrButton>
        ))}
      </nav>

      <div className="sb-bottom">
        <ProductFooter onNavigate={navigate} />
        <div className="cf-user-mini">
          <div>{role === "staff" ? "ST" : "AD"}</div>
          <span>
            <b>{role === "staff" ? "Staff" : "Owner"}</b>
            <small>Signed in</small>
          </span>
        </div>
        <HsrButton native
          type="button"
          className="sb-item"
          onClick={onLogout}
          aria-label="Logout"
        >
          <HsrIcon className="ti ti-logout" aria-hidden="true" />
          <span className="sb-label">Logout</span>
        </HsrButton>
      </div>
    </aside>
  );
}
