import { Button as HsrButton, Icon as HsrIcon, SkeletonBlock } from "./ui/index.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getAuditLogs, getBookings, getTableState, getWaitlist } from "../api/index.js";
import { useTheme } from "../hooks/useTheme.js";
import { useSessionAlerts } from "../features/sessions/alertsContext.js";
import { useLocation } from "react-router-dom";
import { HelpMenu, UserMenu } from "../product/ProductMenus.jsx";
import { useProduct } from "../product/context.js";
import { Volume2, VolumeX } from "lucide-react";
import { useCounterFeedback } from "../features/counter/feedbackContext.js";

const PAGE_DESCRIPTIONS = {
  "Executive Overview": "For owners: see today's revenue, floor pressure and what needs attention first.",
  "Live Floor": "For counter staff: start tables, manage running sessions and move guests through checkout.",
  "Advanced Table Controls": "For managers: handle table exceptions, queue pressure and detailed operating controls.",
  "Smart Waitlist": "For the front desk: manage walk-ins, seating pressure and booking conflicts.",
  "Bookings": "For reservations: create table commitments, check guests in and catch no-shows early.",
  "Food & Cafe POS": "For cafe staff: build orders, attach food to tables and collect counter payments.",
  "Sales": "For cashiers: settle bills and review today's completed transactions.",
  "Customers": "For relationship tracking: manage profiles, visits, spend and duplicate customer records.",
  "Tournament Hub": "For events: build knockouts, manage entries and track prize flow.",
  "Daily Closing": "For shift leads: verify cash, exceptions and table closure before locking the day.",
  "Analytics & Reports": "For owners: analyze performance trends and export reporting data.",
  "Pricing & Rules": "For admins: adjust peak rates, GST rules and operating guardrails.",
  "Inventory & Stocks": "For stock control: update menu availability, bulk stock state and table maintenance.",
  "Audit Log": "For accountability: review staff and system activity from the audit trail.",
  "Club Settings": "For admins: maintain rates, credentials and protected system configuration.",
};

const PAGE_PRIMARY_ACTIONS = {
  "Executive Overview": { label: "Open Live Floor", icon: "ti-layout-grid", page: "live-floor" },
  "Live Floor": { label: "Start Table", icon: "ti-player-play", event: "live-floor:new-session" },
  "Smart Waitlist": { label: "Open Bookings", icon: "ti-calendar-plus", page: "reservations" },
  "Bookings": { label: "New Booking", icon: "ti-calendar-plus", page: "reservations", options: { tableAction: "new" } },
  "Sales": { label: "Print Register", icon: "ti-printer", action: "print" },
  "Customers": { label: "Add Customer", icon: "ti-user-plus", event: "customers:add-focus" },
};

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value.items)) return value.items;
  if (Array.isArray(value.data)) return value.data;
  return Object.entries(value).map(([id, item]) => ({ id, ...(item || {}) }));
}

function asMaintenanceRows(value) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).map(([table_id, item]) => ({ table_id, ...(item || {}) }));
}

function shortDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function buildNotificationRows({ auditLogs = [], waitlist = [], bookings = [], maintenance = [] }) {
  return [
    ...maintenance.map((row) => ({
      id: `maint-${row.table_id}`,
      icon: "ti-tool",
      title: `${String(row.table_id || "Table").toUpperCase()} in maintenance`,
      detail: row.reason || "Needs owner review",
      tone: "warning",
      page: "inventory",
    })),
    ...waitlist.map((entry) => ({
      id: `wait-${entry.id}`,
      icon: "ti-user-clock",
      title: `${entry.customer_name || "Guest"} waiting`,
      detail: `${entry.wait_mins || 0} min in queue`,
      tone: "info",
      page: "waitlist",
    })),
    ...bookings.filter((booking) => booking.status === "missed").map((booking) => ({
      id: `missed-${booking.id}`,
      icon: "ti-alert-triangle",
      title: `Missed booking: ${booking.customer_name || "Guest"}`,
      detail: shortDate(booking.booking_time),
      tone: "danger",
      page: "reservations",
    })),
    ...auditLogs.slice(0, 8).map((log) => ({
      id: `audit-${log.id}`,
      icon: log.severity === "danger" || log.severity === "critical" ? "ti-alert-triangle" : "ti-activity",
      title: log.action?.replaceAll("_", " ") || "System activity",
      detail: log.detail || log.date || "",
      tone: log.severity === "danger" || log.severity === "critical" ? "danger" : "info",
      page: "staff",
    })),
  ];
}

export default function Topbar({
  title,
  role = "admin",
  onNavigate,
}) {
  const product = useProduct();
  const feedback = useCounterFeedback();
  const location = useLocation();
  const { alerts, acknowledge, ownerSummaries, acknowledgeSummary } = useSessionAlerts();
  const reminders = alerts.filter(row => row.intensity !== "subtle");
  const notificationRef = useRef(null);
  const [dt, setDt] = useState("");
  const [clock, setClock] = useState("");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState("");
  const [notificationData, setNotificationData] = useState({
    auditLogs: [],
    waitlist: [],
    bookings: [],
    maintenance: [],
  });
  const { dark, toggleTheme } = useTheme();

  useEffect(() => {
    function tick() {
      const d = new Date();
      setDt(
        d.toLocaleDateString("en-IN", {
          weekday: "short",
          month: "short",
          day: "numeric",
        }),
      );
      setClock(
        d.toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: true,
        }),
      );
    }
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, []);

  const notificationRows = useMemo(() => buildNotificationRows(notificationData), [notificationData]);
  const primaryAction = title === "Club Settings" ? null : PAGE_PRIMARY_ACTIONS[title];
  const requestedSection = location.pathname.endsWith("/settings") ? new URLSearchParams(location.search).get("section") : "";
  const section = ["operations", "club", "team", "activity", "account", "billing"].includes(requestedSection) ? requestedSection : "";

  function runPrimaryAction() {
    if (!primaryAction) return;
    if (primaryAction.action === "print") {
      window.print();
      return;
    }
    if (primaryAction.event) {
      window.dispatchEvent(new Event(primaryAction.event));
      return;
    }
    if (primaryAction.page) {
      onNavigate?.(primaryAction.page, primaryAction.options);
    }
  }

  const loadNotifications = useCallback(async () => {
    setNotificationsLoading(true);
    setNotificationsError("");
    try {
      const [auditRes, waitlistRes, bookingRes, tableRes] = await Promise.all([
        role === "admin" ? getAuditLogs(50) : Promise.resolve({ data: [] }),
        getWaitlist(),
        getBookings(),
        getTableState(),
      ]);
      const tablePayload = tableRes.data || {};
      setNotificationData({
        auditLogs: asArray(auditRes.data),
        waitlist: asArray(waitlistRes.data),
        bookings: asArray(bookingRes.data),
        maintenance: asMaintenanceRows(tablePayload.maintenance),
      });
    } catch (error) {
      setNotificationsError(error.userMessage || "Notifications could not load.");
    } finally {
      setNotificationsLoading(false);
    }
  }, [role]);

  useEffect(() => {
    if (!notificationsOpen) return undefined;
    loadNotifications();
    function handleOutsideInteraction(event) {
      if (!notificationRef.current?.contains(event.target)) {
        setNotificationsOpen(false);
      }
    }
    function handleKeyDown(event) {
      if (event.key === "Escape") {
        setNotificationsOpen(false);
      }
    }
    function handleDataChanged() {
      loadNotifications();
    }
    document.addEventListener("pointerdown", handleOutsideInteraction);
    document.addEventListener("click", handleOutsideInteraction);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("hsr:data-changed", handleDataChanged);
    return () => {
      document.removeEventListener("pointerdown", handleOutsideInteraction);
      document.removeEventListener("click", handleOutsideInteraction);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("hsr:data-changed", handleDataChanged);
    };
  }, [notificationsOpen, loadNotifications]);

  return (
    <header className="topbar cf-topbar">
      <div className="cf-title-block">
        <div className="topbar-breadcrumb">
          <HsrButton native type="button" title={product?.profile?.name || "HSR Snooker Cafe"} onClick={() => onNavigate?.(role === "admin" ? "dashboard" : "live-floor")}>
            {product?.profile?.name || "HSR Snooker Cafe"}
          </HsrButton>
          <HsrIcon className="ti ti-chevron-right" aria-hidden="true" />
          {section ? <><HsrButton native onClick={() => onNavigate?.("settings")}>Settings</HsrButton><HsrIcon className="ti ti-chevron-right" /><span title={section}>{section.charAt(0).toUpperCase() + section.slice(1)}</span></> : <span aria-current="page" title={title}>{title}</span>}
        </div>
        <div className="topbar-title">{title}</div>
        <p title={PAGE_DESCRIPTIONS[title] || "HSR Snooker Cafe management console"}>{PAGE_DESCRIPTIONS[title] || "HSR Snooker Cafe management console"}</p>
      </div>
      <div className="topbar-right">
        {primaryAction && (
          <HsrButton native
            type="button"
            className="cf-page-primary-action"
            aria-label={primaryAction.label}
            onClick={runPrimaryAction}
          >
            <HsrIcon className={`ti ${primaryAction.icon}`} aria-hidden="true" />
            <span>{primaryAction.label}</span>
          </HsrButton>
        )}
        <HsrButton native
          type="button"
          className="cf-command-pill"
          onClick={() => window.dispatchEvent(new Event("command:open"))}
        >
          <HsrIcon className="ti ti-command" aria-hidden="true" />
          <span>Search Actions</span>
          <kbd>⌘K</kbd>
        </HsrButton>
        <div className="cf-notification-wrap" ref={notificationRef}>
          <HsrButton native
            type="button"
            className="topbar-icon-btn cf-notification-btn"
            onClick={() => setNotificationsOpen((open) => !open)}
            title="Open notifications"
            aria-label="Open notifications"
            aria-expanded={notificationsOpen}
            aria-haspopup="dialog"
          >
            <HsrIcon className="ti ti-bell" aria-hidden="true" />
            {notificationRows.length + reminders.length + ownerSummaries.length > 0 && <span className="cf-notification-dot">{notificationRows.length + reminders.length + ownerSummaries.length}</span>}
          </HsrButton>
          {notificationsOpen && (
            <div className="cf-notification-popover" role="dialog" aria-label="Notifications">
              <div className="cf-notification-head">
                <div>
                  <strong>Notifications</strong>
                  <span>Maintenance, waitlist, missed bookings and audit activity</span>
                </div>
                <HsrButton native type="button" onClick={() => setNotificationsOpen(false)} aria-label="Close notifications">
                  <HsrIcon className="ti ti-x" aria-hidden="true" />
                </HsrButton>
              </div>
              {reminders.map(row => <HsrButton native key={`session-${row.id}`} type="button" className={`cf-notification-row ${row.intensity === "urgent" ? "danger" : "warning"}`} onClick={() => { acknowledge(row.id); setNotificationsOpen(false); onNavigate?.("live-floor", { tableId: row.table_id }); }}><HsrIcon className="ti ti-clock" aria-hidden="true" /><div><strong>{row.table_id.toUpperCase()} · {row.threshold_minutes}m played</strong><span>{row.intensity === "urgent" ? "Overtime — check table" : "Session check-in"}</span></div></HsrButton>)}
              {ownerSummaries.map(row => <HsrButton native key={row.week_start} type="button" className="cf-notification-row" onClick={() => { acknowledgeSummary(row.week_start); setNotificationsOpen(false); onNavigate?.("reports"); }}><HsrIcon className="ti ti-clipboard-list" aria-hidden="true" /><div><strong>Last week: {row.count} sessions edited ({row.percentage}%)</strong><span>Amount change ₹{row.delta.toLocaleString("en-IN")} · Top reason: {row.top_reason}</span></div></HsrButton>)}
              <div className="cf-notification-stats">
                <div><span>Alerts</span><strong>{notificationRows.length}</strong></div>
                <div><span>Audit</span><strong>{notificationData.auditLogs.length}</strong></div>
                <div><span>Maint.</span><strong>{notificationData.maintenance.length}</strong></div>
              </div>
              {notificationsLoading && (
                <div className="cf-notification-state">
                  <SkeletonBlock rows={3} label="Loading notifications" />
                </div>
              )}
              {notificationsError && (
                <div className="cf-notification-state error">
                  <HsrIcon className="ti ti-alert-triangle" aria-hidden="true" />
                  <span>{notificationsError}</span>
                  <HsrButton icon="ti-refresh" onClick={loadNotifications}>Retry notifications</HsrButton>
                </div>
              )}
              {!notificationsLoading && !notificationsError && (
                <div className="cf-notification-list">
                  {notificationRows.length ? notificationRows.map((item) => (
                    <HsrButton native
                      type="button"
                      className={`cf-notification-row ${item.tone}`}
                      key={item.id}
                      onClick={() => {
                        setNotificationsOpen(false);
                        onNavigate?.(item.page);
                      }}
                    >
                      <HsrIcon className={`ti ${item.icon}`} aria-hidden="true" />
                      <div>
                        <strong>{item.title}</strong>
                        <span>{item.detail || "No detail"}</span>
                      </div>
                    </HsrButton>
                  )) : (
                    <div className="cf-notification-empty">
                      <HsrIcon className="ti ti-shield-check" aria-hidden="true" />
                      <strong>No live notifications</strong>
                      <span>Waitlist, booking, maintenance and audit alerts will appear here.</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        <HsrButton className="counter-icon counter-feedback-toggle" aria-pressed={feedback.enabled} disabled={!feedback.available} title={feedback.enabled ? "Mute counter sounds and haptics" : "Enable counter sounds and haptics"} aria-label={feedback.enabled ? "Mute counter sounds and haptics" : "Enable counter sounds and haptics"} onClick={feedback.toggle}>{feedback.enabled ? <Volume2 size={18}/> : <VolumeX size={18}/>}</HsrButton>
        <HelpMenu />
        <UserMenu />
        <div className="topbar-date">
          <HsrIcon className="ti ti-clock" aria-hidden="true" />
          <span>{dt} · {clock}</span>
        </div>
        <HsrButton native
          className="topbar-icon-btn"
          onClick={toggleTheme}
          title={dark ? "Switch to light mode" : "Switch to dark mode"}
          aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
        >
          <HsrIcon className={`ti ${dark ? "ti-sun" : "ti-moon"}`} aria-hidden="true" />
        </HsrButton>
      </div>
    </header>
  );
}
