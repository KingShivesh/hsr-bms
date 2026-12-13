import { Card as HsrCard, Panel as HsrPanel } from "../../components/ui/index.js";
import { formatDuration as polishDuration } from "../../utils/format.js";
import { Icon as HsrIcon, Button as HsrButton, Tabs, EmptyState, Alert } from "../../components/ui/index.js";
import { useMemo, useRef, useState } from "react";
import { transferSession } from "../../api/index.js";
import { useToast } from "../../components/toastContext.js";
import TableStatusBadge from "../live-floor/TableStatusBadge.jsx";
import FrameControls from "./FrameControls.jsx";
import { tariffDescription } from "./tariffs.js";
import SessionIdentity from "./SessionIdentity.jsx";
import { sessionDisplay } from "../live-floor/displayEstimate.js";

function formatTimer(seconds = 0) { return polishDuration(seconds); }

function formatClock(ms) {
  if (!ms) return "-";
  const date = new Date(Number(ms));
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

function sessionPlayers(session) {
  const players = Array.isArray(session?.players) ? session.players : [];
  return players.filter(Boolean);
}

export default function SessionWorkspace({
  table,
  tables = [],
  tick = 0,
  busy: tableBusy = false,
  onStart,
  onPause,
  onFood,
  onCheckout,
  onReviewBooking,
  onMoved,
  onRefresh,
}) {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState("overview");
  const [busy, setBusy] = useState("");
  const [transferTarget, setTransferTarget] = useState("");
  const [actionError, setActionError] = useState("");
  const pending = useRef(false);
  const session = table?.session;
  const display = sessionDisplay(session, tick);
  const elapsed = display.elapsedSeconds;
  const players = useMemo(() => sessionPlayers(session), [session]);
  const availableTargets = tables.filter((row) => row.id !== table?.id && row.status_key === "available");
  const destination = availableTargets.find(row => row.id === transferTarget);
  const tabs = session ? ["overview", "orders", "customer", "activity"] : ["overview"];

  async function runAction(key, action, success) {
    if (pending.current || tableBusy) return;
    pending.current = true;
    setBusy(key);
    setActionError("");
    try {
      await action();
      showToast(success, "success");
      await onRefresh?.();
      onMoved?.();
    } catch (err) {
      const message = err.userMessage || "The session could not be updated. Try again.";
      setActionError(message);
      showToast(message, "error");
    } finally {
      setBusy("");
      pending.current = false;
    }
  }

  if (!table) return null;

  const transferSection = session && (
    <section className="pos-session-transfer" aria-label="Move session">
      <h3>Move table</h3>
      <div className="pos-transfer-targets" role="group" aria-label="Destination table">
        {availableTargets.map(row => (
          <HsrButton variant="secondary" key={row.id} disabled={!!busy || tableBusy} aria-pressed={transferTarget === row.id} onClick={() => setTransferTarget(row.id)}>
            <strong>{row.id.toUpperCase()} · {row.label || row.type}</strong><span>₹{row.rate}/hr</span>
          </HsrButton>
        ))}
      </div>
      {!availableTargets.length && <p>No available tables</p>}
      {destination && (session.tariff_mode || "hourly") === "hourly" && <p className="pos-transfer-rate">Hourly rate ₹{session.rate}/hr → ₹{destination.rate}/hr</p>}
      <HsrButton native type="button" disabled={!destination || !!busy || tableBusy} loading={busy === "transfer"}
        onClick={() => runAction("transfer", () => transferSession(table.id, transferTarget, session.session_key), "Session transferred")}>
        {busy === "transfer" ? "Moving..." : "Move Session"}
      </HsrButton>
    </section>
  );

  return (
    <div className="session-workspace lf-session-details" aria-label="Session details">

      <div className="session-hero">
        <div>
          <TableStatusBadge statusKey={table.status_key} label={table.status_label} />
          <strong>{session ? <SessionIdentity session={session} /> : table.booking?.customer_name || "No active customer"}</strong>
          <span className="session-billing-note">{session ? display.stale ? "Last synced total" : "Est. total" : `₹${table.rate}/hr`}</span>
        </div>
        {session && <div>
          <span>{formatTimer(elapsed)}</span>
          <b>₹{display.total.toLocaleString("en-IN")}</b>
        </div>}
      </div>

      <div className="pos-session-actions" aria-label="Table actions">
        {session ? <>
          <HsrButton variant="secondary" icon={session.paused ? "ti-player-play" : "ti-player-pause"} disabled={tableBusy || !!busy} onClick={() => onPause?.(table)}>{session.paused ? "Resume" : "Pause"}</HsrButton>
          <HsrButton variant="secondary" icon="ti-tools-kitchen-2" disabled={tableBusy || !!busy} onClick={() => onFood?.(table)}>Add items</HsrButton>
          <HsrButton variant="primary" icon="ti-receipt" disabled={tableBusy || !!busy} onClick={() => onCheckout?.(table)}>Checkout</HsrButton>
        </> : table.status_key === "reserved" ? <HsrButton variant="primary" icon="ti-calendar-event" onClick={() => onReviewBooking?.(table)}>Review Booking</HsrButton>
          : <HsrButton variant="primary" icon="ti-player-play" loading={tableBusy} disabled={table.status_key !== "available"} onClick={() => onStart?.(table.id)}>{table.status_key === "available" ? "Start Session" : "Unavailable"}</HsrButton>}
      </div>

      {actionError && <Alert tone="danger">{actionError}</Alert>}
      {transferSection}

      {!session && (
        <EmptyState icon="ti-player-play" title={table.status_key === "maintenance" ? "Table unavailable" : "No active session"} description={table.maintenance?.reason || table.booking?.customer_name || `Rate: ₹${table.rate}/hr`} />
      )}

      {session && (
        <>
          <Tabs className="session-tabs" label="Session sections" tabs={tabs.map(tab => ({ value: tab, label: tab }))} value={activeTab} onChange={setActiveTab} />

          <div className="session-workspace-content">
          {activeTab === "overview" && (
            <div className="session-panel-grid">
              <FrameControls tableId={table.id} session={session} onRefresh={onRefresh} />
              <HsrCard as="div" className="session-money-card">
                <span>Table charges</span>
                <strong>₹{display.play.toLocaleString("en-IN")}</strong>
              </HsrCard>
              <HsrCard as="div" className="session-money-card">
                <span>Food charges</span>
                <strong>₹{Number(session.food_total || 0).toLocaleString("en-IN")}</strong>
              </HsrCard>
              <HsrCard as="div" className="session-money-card">
                <span>Tax</span>
                <strong>₹{display.tax.toLocaleString("en-IN")}</strong>
              </HsrCard>
              <HsrCard as="div" className="session-money-card is-total">
                <span>{display.stale ? "Last synced total" : "Est. total"}</span>
                <strong>₹{display.total.toLocaleString("en-IN")}</strong>
              </HsrCard>
              <dl className="session-facts">
                <div><dt>Started</dt><dd>{formatClock(session.session_started_at || session.start_time)}</dd></div>
                <div><dt>Elapsed</dt><dd>{formatTimer(elapsed)}</dd></div>
                <div><dt>Tariff</dt><dd>{session.tariff_mode && session.tariff_mode !== "hourly" ? tariffDescription(session) : `₹${session.rate || table.rate}/hr`}</dd></div>
                <div><dt>Who pays</dt><dd>{String(session.billing_mode || "single").toUpperCase()}</dd></div>
              </dl>
            </div>
          )}

          {activeTab === "orders" && (
            <HsrPanel as="div" className="session-list-panel">
              <div className="session-list-head">
                <h3>Session orders</h3>
              </div>
              {(session.food_items || []).length ? (
                <div className="session-order-list">
                  {session.food_items.map((item, index) => (
                    <div key={`${item.item}-${index}`}>
                      <span>{item.item}</span>
                      <b>Qty {item.qty}</b>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="lf-muted-copy">No food attached to this session yet.</p>
              )}
            </HsrPanel>
          )}

          {activeTab === "customer" && (
            <HsrPanel as="div" className="session-list-panel">
              <h3>Customer</h3>
              <dl className="session-facts">
                <div><dt>Name</dt><dd><SessionIdentity session={session} /></dd></div>
                <div><dt>Players</dt><dd>{players.length ? players.join(", ") : "Not recorded"}</dd></div>
                <div><dt>Split</dt><dd>{session.split ? session.split_name || "Sharing" : "Single payer"}</dd></div>
              </dl>
            </HsrPanel>
          )}

          {activeTab === "activity" && (
            <HsrPanel as="div" className="session-list-panel">
              <h3>Activity</h3>
              <div className="session-activity-list">
                <div><HsrIcon className="ti ti-player-play" aria-hidden="true" /><span>Session started at {formatClock(session.start_time)}</span></div>
                {session.paused && <div><HsrIcon className="ti ti-player-pause" aria-hidden="true" /><span>Session currently paused</span></div>}
                {(session.food_items || []).map((item, index) => (
                  <div key={`${item.item}-activity-${index}`}><HsrIcon className="ti ti-tools-kitchen-2" aria-hidden="true" /><span>{item.item} added · Qty {item.qty}</span></div>
                ))}
              </div>
            </HsrPanel>
          )}

          </div>
        </>
      )}

    </div>
  );
}
