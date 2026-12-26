import { Icon as HsrIcon, Button as HsrButton } from "../../components/ui/index.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { getLiveFloor, getRates, saveRates, pauseSession, startGuestSession } from "../../api/index.js";
import RetryNotice from "../../components/RetryNotice.jsx";
import { Modal, Drawer } from "../../components/ui/index.js";
import { useToast } from "../../components/toastContext.js";
import { useRealtimeSubscription } from "../../realtime/useRealtimeSubscription.js";
import SessionWorkspace from "../sessions/SessionWorkspace.jsx";
import TableGrid from "./TableGrid.jsx";
import StartSessionModal from "../sessions/StartSessionModal.jsx";
import ProductSelector from "../orders/ProductSelector.jsx";
import SessionOrders from "../orders/SessionOrders.jsx";
import CheckoutPanel from "../checkout/CheckoutPanel.jsx";
import BookingsPage from "../bookings/BookingsPage.jsx";
import ClubSuiteTab from "../../components/tabs/ClubSuiteTab.jsx";
import { useCachedState, hasCachedState } from "../../hooks/useCachedState.js";
import { changeFood, pauseTable } from "./optimistic.js";
import { readableFloorSnapshot } from "./floorData.js";
import { sessionDisplay } from "./displayEstimate.js";
import { formatDateTime } from "../../utils/format.js";
import "./pos-floor.css";

function rateGroupForTable(tableId) {
  const normalized = String(tableId || "").toLowerCase();
  if (normalized === "t1" || normalized === "t2") return "wr";
  if (normalized === "t3" || normalized === "t4") return "sr";
  if (normalized === "t5") return "pr";
  return "";
}

function normalizeRate(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function LiveFloorSkeleton() {
  return (
    <div className="lf-skeleton" role="status" aria-label="Loading live floor">
      <div />
      <div />
      <div />
      <div />
      <div />
    </div>
  );
}

export default function LiveFloor({ role = "admin", onNavigate, newSessionRequest = 0, panel = "live-floor" }) {
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const requestedTable = searchParams.get("table") || "";
  const requestedAction = searchParams.get("action") || "";
  const [floor, setFloor] = useCachedState("floor", null);
  const [optimistic, setOptimistic] = useState({});
  const [selectedTableId, setSelectedTableId] = useState(requestedAction ? "" : requestedTable);
  const [loading, setLoading] = useState(() => !hasCachedState("floor"));
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [verified, setVerified] = useState(false);
  const canUseFloor = useRef(false);
  const frozenTick = useRef(0);
  const [tick, setTick] = useState(0);
  const [newSessionOpen, setNewSessionOpen] = useState(requestedAction === "start");
  const [newSessionTableId, setNewSessionTableId] = useState(requestedTable);
  const [checkoutTableId, setCheckoutTableId] = useState(requestedAction === "checkout" ? requestedTable : "");
  const [foodTableId, setFoodTableId] = useState("");
  const [foodSaving, setFoodSaving] = useState(false);
  const [ordersTableId, setOrdersTableId] = useState("");
  const [busyTables, setBusyTables] = useState({});
  const pendingTablesRef = useRef(new Set());
  const floorRefreshTimerRef = useRef(null);
  const loadVersion = useRef(0);
  const tickRef = useRef(0);
  const snapshotAt = useRef(performance.now());
  useEffect(() => { tickRef.current = tick; }, [tick]);
  const clearTableRequest = useCallback(() => {
    if (!requestedTable) return;
    const next = new URLSearchParams(searchParams);
    next.delete("table"); next.delete("action");
    setSearchParams(next, { replace: true });
  }, [requestedTable, searchParams, setSearchParams]);

  const openNewSession = useCallback((tableId = "") => {
    if (!canUseFloor.current) { showToast("Refresh table status before starting a session.", "warning"); return; }
    setNewSessionTableId(tableId);
    setNewSessionOpen(true);
  }, [showToast]);

  const loadFloor = useCallback(async ({ showLoading = false } = {}) => {
    const version = ++loadVersion.current;
    if (showLoading && !hasCachedState("floor")) setLoading(true);
    setRefreshing(true);
    try {
      const res = await getLiveFloor();
      if (version !== loadVersion.current) return;
      const nextFloor = readableFloorSnapshot(res.data?.floor || {
        tables: res.data?.tables || [],
        sessions: res.data?.active_sessions || [],
        summary: {
          total_tables: res.data?.tables?.length || 0,
          active_tables: res.data?.active_tables || 0,
          idle_tables: res.data?.idle_tables || 0,
          live_value: 0,
        },
        attention: [],
      });
      setFloor({ ...nextFloor, receivedAt: Date.now() });
      canUseFloor.current = true;
      setVerified(true);
      setError("");
      snapshotAt.current = performance.now();
      setSelectedTableId((current) => {
        if (current && nextFloor.tables?.some((table) => table.id === current)) return current;
        return "";
      });
      setTick(0);
    } catch (err) {
      if (version !== loadVersion.current) return;
      if (canUseFloor.current) frozenTick.current = tickRef.current;
      canUseFloor.current = false;
      setVerified(false);
      setError(err.userMessage || "Unable to load table status.");
    } finally {
      if (version === loadVersion.current) { setLoading(false); setRefreshing(false); }
    }
  }, [setFloor]);

  const scheduleFloorRefresh = useCallback(() => {
    window.clearTimeout(floorRefreshTimerRef.current);
    floorRefreshTimerRef.current = window.setTimeout(loadFloor, 150);
  }, [loadFloor]);

  const realtimeState = useRealtimeSubscription({
    topics: ["floor"],
    onEvent: (event) => {
      if (
        event.type === "table.updated" ||
        event.type === "table.maintenance_changed" ||
        event.type === "session.orders.updated" ||
        event.type === "system.sync_required"
      ) {
        scheduleFloorRefresh();
      }
    },
    onFallbackPoll: loadFloor,
    fallbackPollMs: 15000,
  });

  useEffect(() => {
    loadFloor({ showLoading: true });
    const onDataChanged = event => { if (!event.detail?.path || /sessions|bookings|settings\/(rates|tariffs)|waitlist/.test(event.detail.path)) scheduleFloorRefresh(); };
    window.addEventListener("hsr:data-changed", onDataChanged);
    return () => {
      window.removeEventListener("hsr:data-changed", onDataChanged);
    };
  }, [loadFloor, scheduleFloorRefresh]);

  useEffect(() => {
    if (realtimeState !== "connected") return undefined;
    const safetyPoll = window.setInterval(loadFloor, 60000);
    return () => window.clearInterval(safetyPoll);
  }, [loadFloor, realtimeState]);

  useEffect(() => () => window.clearTimeout(floorRefreshTimerRef.current), []);

  useEffect(() => {
    const timer = setInterval(() => setTick(Math.floor((performance.now() - snapshotAt.current) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (newSessionRequest > 0) openNewSession();
  }, [newSessionRequest, openNewSession]);

  useEffect(() => {
    if (!requestedTable) return;
    if (requestedAction === "checkout") { setSelectedTableId(""); setCheckoutTableId(requestedTable); }
    else if (requestedAction === "start") { setNewSessionTableId(requestedTable); setNewSessionOpen(true); }
    else { setCheckoutTableId(""); setSelectedTableId(requestedTable); }
  }, [location.key, requestedTable, requestedAction]);

  useEffect(() => {
    function handleNewSessionRequest() {
      openNewSession();
    }
    window.addEventListener("live-floor:new-session", handleNewSessionRequest);
    return () => window.removeEventListener("live-floor:new-session", handleNewSessionRequest);
  }, [openNewSession]);

  const saveInlineRate = useCallback(async (table, nextRate) => {
    if (!canUseFloor.current) return { ok: false };
    const rateGroup = rateGroupForTable(table?.id);
    if (!rateGroup) {
      showToast("This table rate group is not editable.", "error");
      return { ok: false };
    }

    try {
      const current = await getRates();
      const serverRates = {
        wr: normalizeRate(current.data?.wr, 320),
        pr: normalizeRate(current.data?.pr, 170),
        sr: normalizeRate(current.data?.sr, 270),
      };
      const mergedRates = { ...serverRates, [rateGroup]: nextRate };
      await saveRates(mergedRates.wr, mergedRates.pr, mergedRates.sr);
      showToast(`${String(table.id || "").toUpperCase()} rate saved`, "success");
      await loadFloor();
      return { ok: true };
    } catch (err) {
      showToast(err.userMessage || err.response?.data?.detail || "Rate could not be saved.", "error");
      return { ok: false };
    }
  }, [loadFloor, showToast]);

  const tables = useMemo(() => (floor?.tables || []).map(table => Object.values(optimistic).reduce((current, change) => change.tableId === table.id && (!change.sessionKey || change.sessionKey === current.session?.session_key) ? change.apply(current) : current, table)), [floor, optimistic]);
  const beginChange = useCallback((key, tableId, sessionKey, apply) => {
    loadVersion.current += 1;
    setOptimistic(current => ({ ...current, [key]: { tableId, sessionKey, apply } }));
    return () => setOptimistic(current => { const next = { ...current }; delete next[key]; return next; });
  }, []);
  const beginFoodChange = useCallback((tableId, sessionKey, key, update) => beginChange(key, tableId, sessionKey, table => changeFood(table, update)), [beginChange]);
  const selectedTable = useMemo(
    () => tables.find((table) => table.id === selectedTableId) || null,
    [tables, selectedTableId],
  );
  const checkoutTable = tables.find((table) => table.id === checkoutTableId);
  const foodTable = tables.find((table) => table.id === foodTableId);
  const ordersTable = tables.find((table) => table.id === ordersTableId);

  const togglePause = useCallback(async (table) => {
    if (!canUseFloor.current) return;
    const tick = tickRef.current;
    if (pendingTablesRef.current.has(table.id)) return;
    pendingTablesRef.current.add(table.id);
    setBusyTables((current) => ({ ...current, [table.id]: true }));
    const elapsed = table.session?.paused ? table.elapsed_seconds || 0 : (table.session?.elapsed_seconds || 0) + tick;
    const display = sessionDisplay(table.session, tick);
    const undo = beginChange(`pause:${table.id}`, table.id, table.session?.session_key, row => pauseTable(row, !table.session?.paused, elapsed, tick, display));
    try {
      await pauseSession(table.id, !table.session?.paused, table.session?.session_key);
      await loadFloor();
    } catch (err) {
      showToast(err.userMessage || "Could not update session.", "error");
    } finally {
      undo();
      pendingTablesRef.current.delete(table.id);
      setBusyTables((current) => ({ ...current, [table.id]: false }));
    }
  }, [beginChange, loadFloor, showToast]);
  const quickStart = useCallback(async (tableId) => {
    if (!canUseFloor.current) return false;
    const tick = tickRef.current;
    if (pendingTablesRef.current.has(tableId)) return;
    pendingTablesRef.current.add(tableId);
    setBusyTables(current => ({ ...current, [tableId]: true }));
    const undo = beginChange(`start:${tableId}`, tableId, null, row => row.session ? row : ({ ...row, status_key: "running", status_label: "Starting…", pending_label: "Starting session…", session: { paused: false, elapsed_seconds: -tick, food_items: [], customer_name: "Guest", pending: true } }));
    try {
      await startGuestSession(tableId);
      await loadFloor();
      return true;
    } catch (err) { showToast(err.userMessage || "Could not start session.", "error"); }
    finally {
      undo();
      pendingTablesRef.current.delete(tableId);
      setBusyTables(current => ({ ...current, [tableId]: false }));
    }
  }, [beginChange, loadFloor, showToast]);
  const selectTable = useCallback(table => { if (!canUseFloor.current) return; clearTableRequest(); setCheckoutTableId(""); setSelectedTableId(table.id); }, [clearTableRequest]);
  const checkout = useCallback(table => { if (!canUseFloor.current) return; clearTableRequest(); setSelectedTableId(""); setCheckoutTableId(table.id); }, [clearTableRequest]);
  const food = useCallback(table => { if (!canUseFloor.current) return; clearTableRequest(); setSelectedTableId(""); setFoodTableId(table.id); }, [clearTableRequest]);
  const orders = useCallback(table => { if (canUseFloor.current) setOrdersTableId(table.id); }, []);
  const booking = useCallback(() => { setSelectedTableId(""); onNavigate?.("reservations"); }, [onNavigate]);
  const inspectTable = useCallback(tableId => {
    setSelectedTableId(tableId);
    setCheckoutTableId("");
  }, []);
  const invalidRate = useCallback(message => showToast(message, "error"), [showToast]);
  const closing = useCallback((tableId, pending) => {
    setBusyTables(current => ({ ...current, [tableId]: pending }));
    setOptimistic(current => {
      const next = { ...current };
      if (pending) next[`close:${tableId}`] = { tableId, apply: table => ({ ...table, pending_label: "Closing…" }) };
      else delete next[`close:${tableId}`];
      return next;
    });
  }, []);
  const panelOpen = panel === "reservations" || panel === "waitlist";
  const readOnly = !verified;
  const displayTick = readOnly ? frozenTick.current : tick;
  const readOnlyStyle = { border: 0, padding: 0, margin: 0, minWidth: 0 };

  return (
    <section className="live-floor-page pos-floor-page" data-realtime-state={realtimeState}>
      <div className="pos-floor-toolbar" aria-label="Floor controls">
        <div className="pos-floor-summary" aria-label="Live floor summary">
          <span><strong>{tables.filter(table => table.status_key === "running").length}</strong> running</span>
          <span><strong>{tables.filter(table => table.status_key === "paused").length}</strong> paused</span>
          <span><strong>{tables.filter(table => table.status_key === "available").length}</strong> available</span>
        </div>
        <div className="pos-floor-toolbar-actions">
          <HsrButton native type="button" className="lf-primary-button" disabled={readOnly} onClick={() => openNewSession()}>
            <HsrIcon className="ti ti-plus" aria-hidden="true" />
            Start Table
          </HsrButton>
        </div>
      </div>

      {loading && !floor && <LiveFloorSkeleton />}
      {error && <RetryNotice message={floor ? "Table status is out of date" : "Unable to load table status"} detail={`${error} ${floor?.receivedAt ? `Last successful update: ${formatDateTime(floor.receivedAt)}. ` : ""}${floor ? "Saved table statuses, timers and totals below are frozen and read-only until refresh succeeds." : "Refresh before starting a session."}`} retrying={refreshing} onRetry={() => loadFloor()} />}
      {readOnly && !error && floor && <p role="status">Checking table status. Saved tables are read-only until confirmed.</p>}

      {!!floor && (
        <>
          {!!floor?.attention?.length && (
            <div className="lf-attention-strip">
              {floor.attention.slice(0, 3).map((item) => (
                <HsrButton native type="button" disabled={readOnly} key={`${item.type}-${item.table_id}`} onClick={() => setSelectedTableId(item.table_id)}>
                  <HsrIcon className={`ti ${item.tone === "danger" ? "ti-alert-triangle" : "ti-alert-circle"}`} aria-hidden="true" />
                  <span>{item.title}</span>
                </HsrButton>
              ))}
            </div>
          )}

          <div className={`lf-workbench floor-operations ${panelOpen ? "has-desk" : ""}`}>
            <div className="lf-floor-panel">
              <TableGrid
                tables={tables}
                selectedTableId={selectedTable?.id}
                tick={displayTick}
                readOnly={readOnly}
                onSelectTable={selectTable}
                onStartSession={quickStart}
                onCheckout={checkout}
                onPause={togglePause}
                onFood={food}
                onOrders={orders}
                busyTables={busyTables}
                onReviewBooking={booking}
                onSaveRate={role === "admin" ? saveInlineRate : undefined}
                onInvalidRate={invalidRate}
                onReload={() => loadFloor({ showLoading: true })}
              />
            </div>
            {panelOpen && <aside className="floor-desk" aria-label={panel === "reservations" ? "Bookings panel" : "Waitlist panel"}>
              <div className="floor-desk-heading">
                <h2>{panel === "reservations" ? "Bookings" : "Waitlist"}</h2>
                <HsrButton variant="ghost" icon="ti-x" aria-label="Close floor panel" onClick={() => onNavigate?.("live-floor")} />
              </div>
              {panel === "reservations" ? <BookingsPage tables={tables} floorReadOnly={readOnly} onFloorChanged={loadFloor} onInspectTable={inspectTable} />
                : <fieldset disabled={readOnly} style={readOnlyStyle}><ClubSuiteTab view="waitlist" compact sharedTables={tables} onFloorChanged={loadFloor} onInspectTable={inspectTable} /></fieldset>}
            </aside>}
          </div>

          <Drawer open={!!selectedTable} portal title={`Session details · ${String(selectedTable?.id || "").toUpperCase()}`} onClose={() => { setSelectedTableId(""); clearTableRequest(); }} className="lf-detail-drawer">
            {readOnly && <p role="status">Refresh table status before making changes.</p>}
            <fieldset disabled={readOnly} style={readOnlyStyle}><SessionWorkspace
              key={selectedTable?.id || "none"}
              table={selectedTable}
              tables={tables}
              tick={displayTick}
              busy={!!busyTables[selectedTableId]}
              onStart={async tableId => { if (await quickStart(tableId)) { setSelectedTableId(""); clearTableRequest(); } }}
              onPause={togglePause}
              onFood={food}
              onCheckout={checkout}
              onReviewBooking={booking}
              onMoved={() => { setSelectedTableId(""); clearTableRequest(); }}
              onRefresh={() => loadFloor()}
            /></fieldset>
            <div className="navigation-context-actions"><HsrButton variant="secondary" icon="ti-adjustments" onClick={() => onNavigate?.("tables", { tableId: selectedTableId })}>More table controls</HsrButton></div>
          </Drawer>
        </>
      )}

      {newSessionOpen && <StartSessionModal
        readOnly={readOnly}
        tables={tables}
        onStart={quickStart}
        initialTableId={newSessionTableId}
        onClose={() => { setNewSessionOpen(false); clearTableRequest(); }}
        onCreated={async () => {
          await loadFloor();
          setSelectedTableId("");
        }}
      />}
      <Modal open={!!foodTable?.session} portal title={`Session food · ${String(foodTableId).toUpperCase()}`} onClose={() => setFoodTableId("")} closeDisabled={foodSaving} className="lf-food-modal" size="lg">
        {readOnly && <p role="status">Refresh table status before changing this order. Saved drafts are kept.</p>}
        <fieldset disabled={readOnly} style={readOnlyStyle}><ProductSelector tableId={foodTableId} sessionKey={foodTable?.session?.session_key} players={foodTable?.session?.players || []} onOptimistic={beginFoodChange} onSavingChange={setFoodSaving} onAdded={async () => {
          await loadFloor(); setFoodTableId("");
        }} /></fieldset>
      </Modal>
      <CheckoutPanel readOnly={readOnly} table={checkoutTable} open={!!checkoutTable} onClose={() => { setCheckoutTableId(""); clearTableRequest(); }} onComplete={loadFloor} onPendingChange={closing} onReviewHeld={() => { clearTableRequest(); setCheckoutTableId(""); setFoodTableId(checkoutTableId); }} />
      <Drawer portal open={!!ordersTable?.session} title={`Canteen orders · ${String(ordersTableId).toUpperCase()}`} onClose={() => setOrdersTableId("")}>
        <fieldset disabled={readOnly} style={readOnlyStyle}>{ordersTable?.session && <SessionOrders table={ordersTable} onOptimistic={beginFoodChange} onChanged={loadFloor} onAdd={() => { setOrdersTableId(""); setFoodTableId(ordersTableId); }} />}</fieldset>
      </Drawer>
    </section>
  );
}
