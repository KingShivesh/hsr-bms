import CafeOrderPanel from "../../features/orders/CafeOrderPanel.jsx";

import { Icon as HsrIcon, Button as HsrButton, Table as HsrTable, EmptyState, SkeletonBlock, Button } from "../ui/index.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCachedState, hasCachedState } from "../../hooks/useCachedState.js";
import { getMenu, getLiveFloor, getFoodOrders, cancelFoodOrder, restoreFoodOrder, getFoodStats } from "../../api/index.js";
import { useToast } from "../toastContext.js";

import { useRealtimeSubscription } from "../../realtime/useRealtimeSubscription.js";
import { formatCurrency, formatDateTime } from "../../utils/format.js";
import Pagination from "../ui/Pagination.jsx";

const tableKey = (tableId) => String(tableId || "").trim().toLowerCase();

export default function FoodTab({ onNavigate, role = "admin", orderContext, onOrderContextHandled }) {
  const { showToast } = useToast();
  const [menu, setMenu] = useCachedState("cafe-menu", {});
  const [stats, setStats] = useCachedState("cafe-stats", []);
  const [orders, setOrders] = useCachedState("cafe-orders", []);
  const [activeSessions, setActiveSessions] = useCachedState("cafe-sessions", []);
  const [loading, setLoading] = useState(() => !hasCachedState("cafe-menu"));
  const [statsLoading, setStatsLoading] = useState(() => !hasCachedState("cafe-stats"));
  const [ordersLoading, setOrdersLoading] = useState(() => !hasCachedState("cafe-orders"));
  const [failedSections, setFailedSections] = useState([]);
  const [loadError, setLoadError] = useState("");

  const [activeTab, setActiveTab] = useState("order");
  const [statsPage, setStatsPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);

  const [busyAction, setBusyAction] = useState("");
  const busyActionRef = useRef("");
  const menuRefreshTimerRef = useRef(null);
  const orderRefreshTimerRef = useRef(null);

  const fetchAll = useCallback(async ({ showLoading = false } = {}) => {
    if (showLoading && !hasCachedState("cafe-menu")) setLoading(true);
    if (showLoading && !hasCachedState("cafe-stats")) setStatsLoading(true);
    if (showLoading && !hasCachedState("cafe-orders")) setOrdersLoading(true);
    setLoadError("");
    setFailedSections([]);
    try {
      const labels = ["menu items", "food stats", "order history", "active tables"];
      const requests = [
        getMenu().then(response => { setMenu(response.data || {}); return response; }),
        getFoodStats().then(response => { setStats(Array.isArray(response.data) ? response.data.filter(row => row && typeof row === "object") : []); return response; }).finally(() => setStatsLoading(false)),
        getFoodOrders().then(response => { setOrders(Array.isArray(response.data) ? response.data.filter(row => row && typeof row === "object") : []); return response; }).finally(() => setOrdersLoading(false)),
        getLiveFloor().then(response => {
          const sessions = response.data?.floor?.sessions || response.data?.active_sessions || [];
          setActiveSessions((Array.isArray(sessions) ? sessions : []).filter(session => session?.table_id).map(session => ({ ...session, table_id: tableKey(session.table_id) })));
          return response;
        }),
      ].map((request, index) => request.catch(error => {
        const label = labels[index];
        setFailedSections(current => current.includes(label) ? current : [...current, label]);
        setLoadError(`Could not load ${label}. Retry once the backend responds.`);
        throw error;
      }));
      // Counter readiness must not wait for the history and performance reads.
      Promise.allSettled([requests[0], requests[3]]).then(() => setLoading(false));
      const [menuRes, statsRes, ordersRes, activeRes] = await Promise.allSettled(requests);
      const failed = [menuRes, statsRes, ordersRes, activeRes]
        .map((result, index) => (result.status === "rejected" ? labels[index] : ""))
        .filter(Boolean);

      setFailedSections(failed);
      if (failed.length) {
        const message = `Could not load ${failed.join(", ")}. Retry once the backend responds.`;
        setLoadError(message);
        if (!showLoading) showToast(message, "error");
      }
    } catch (e) {
      console.error(e);
      setLoadError(e.userMessage || "Food POS could not load. Check the backend connection and retry.");
    } finally {
      if (showLoading) setLoading(false);
    }
  }, [showToast, setActiveSessions, setMenu, setOrders, setStats]);

  useEffect(() => {
    fetchAll({ showLoading: true });
  }, [fetchAll]);

  const refreshMenu = useCallback(async () => {
    try {
      const response = await getMenu();
      setMenu(response.data || {});
    } catch {
      // The realtime hook keeps polling while disconnected; the global API banner handles failures.
    }
  }, [setMenu]);

  const refreshOrders = useCallback(async () => {
    try {
      const [ordersRes, statsRes] = await Promise.all([getFoodOrders(), getFoodStats()]);
      setOrders(Array.isArray(ordersRes.data) ? ordersRes.data.filter(row => row && typeof row === "object") : []);
      setStats(Array.isArray(statsRes.data) ? statsRes.data.filter(row => row && typeof row === "object") : []);
    } catch {
      // The realtime hook keeps polling while disconnected; the global API banner handles failures.
    }
  }, [setOrders, setStats]);

  const scheduleMenuRefresh = useCallback(() => {
    window.clearTimeout(menuRefreshTimerRef.current);
    menuRefreshTimerRef.current = window.setTimeout(refreshMenu, 100);
  }, [refreshMenu]);

  const scheduleOrderRefresh = useCallback(() => {
    window.clearTimeout(orderRefreshTimerRef.current);
    orderRefreshTimerRef.current = window.setTimeout(refreshOrders, 150);
  }, [refreshOrders]);

  const refreshRealtimeData = useCallback(() => {
    refreshMenu();
    refreshOrders();
  }, [refreshMenu, refreshOrders]);

  const realtimeState = useRealtimeSubscription({
    topics: ["inventory", "orders"],
    onEvent: (event) => {
      if (event.type === "system.sync_required") {
        scheduleMenuRefresh();
        scheduleOrderRefresh();
      } else if (event.type === "inventory.updated") {
        scheduleMenuRefresh();
      } else if (
        event.type === "order.placed" ||
        event.type === "order.cancelled" ||
        event.type === "order.restored"
      ) {
        scheduleOrderRefresh();
      }
    },
    onFallbackPoll: refreshRealtimeData,
    fallbackPollMs: 15000,
  });

  useEffect(() => {
    if (realtimeState !== "connected") return undefined;
    const safetyPoll = window.setInterval(refreshRealtimeData, 60000);
    return () => window.clearInterval(safetyPoll);
  }, [realtimeState, refreshRealtimeData]);

  useEffect(() => () => {
    window.clearTimeout(menuRefreshTimerRef.current);
    window.clearTimeout(orderRefreshTimerRef.current);
  }, []);

  async function handleCancelFoodOrder(order) {
    const orderId = order?.id;
    if (!orderId) return;
    if (busyActionRef.current) return;
    busyActionRef.current = `order-cancel-${orderId}`;
    setBusyAction(`order-cancel-${orderId}`);
    const restorePayload = {
      date: order.date || "",
      ts: order.ts || null,
      customer_name: order.customer_name || "",
      items: Array.isArray(order.items) ? order.items : [],
      total: Number(order.total || 0),
      payment_method: order.payment_method || "Cash",
    };
    setOrders(current => current.filter(row => row.id !== orderId));
    try {
      await cancelFoodOrder(orderId);
      fetchAll();
      showToast(`${order.customer_name || "Food"} order cancelled`, "success", {
        actionLabel: "Undo",
        duration: 5000,
        onAction: async () => {
          setBusyAction(`order-restore-${orderId}`);
          try {
            await restoreFoodOrder(orderId, restorePayload);
            await fetchAll();
            showToast("Food order restored", "success");
          } catch (e) {
            showToast(e.response?.data?.detail || "Failed to restore food order", "error");
          } finally {
            setBusyAction("");
          }
        },
      });
    } catch (e) {
      setOrders(current => current.some(row => row.id === orderId) ? current : [...current, order]);
      showToast(e.response?.data?.detail || "Failed to cancel food order", "error");
    } finally {
      busyActionRef.current = "";
      setBusyAction("");
    }
  }

  const pageSize = 25;
  const safeStatsPage = Math.min(statsPage, Math.max(1, Math.ceil(stats.length / pageSize)));
  const safeHistoryPage = Math.min(historyPage, Math.max(1, Math.ceil(orders.length / pageSize)));
  const visibleStats = stats.slice((safeStatsPage - 1) * pageSize, safeStatsPage * pageSize);
  const visibleOrders = orders.slice((safeHistoryPage - 1) * pageSize, safeHistoryPage * pageSize);

  return (
    <div className="cafe-pos-page" data-realtime-state={realtimeState}>

      {loadError && (
        <div className="load-error-banner" role="alert">
          <HsrIcon className="ti ti-alert-circle" aria-hidden="true" />
          <span>{loadError}</span>
          <HsrButton native type="button" onClick={() => fetchAll({ showLoading: true })}>
            Retry
          </HsrButton>
        </div>
      )}

      {/* Tab switcher */}
      <div className="segmented-control page-tabs cafe-pos-tabs">
        {[
          ["order", "New Order"],
          ["stats", "Food Stats"],
          ["history", "Order History"],
        ].map(([id, label]) => (
          <HsrButton native
            key={id}
            onClick={() => setActiveTab(id)}
            className={activeTab === id ? "active" : ""}
          >
            {label}
          </HsrButton>
        ))}
        {role === "admin" && (
          <HsrButton native type="button" onClick={() => onNavigate?.("inventory")}>
            Manage Menu
          </HsrButton>
        )}
      </div>

      {/* ── New Order ── */}
      {activeTab === "order" && <CafeOrderPanel menu={menu} popular={stats} loading={loading}
        error={failedSections.includes("menu items") ? loadError : ""} onRefresh={() => fetchAll({ showLoading: true })}
        sessions={activeSessions} orderContext={orderContext} onOrderContextHandled={onOrderContextHandled}
        onSent={async () => { await fetchAll(); }} />}

      {/* ── Food Stats ── */}
      {activeTab === "stats" && (
        <div>
          <div
              className="section-heading"
            >
            Food Item Performance
          </div>
          {statsLoading ? <SkeletonBlock rows={5} label="Loading food performance" /> : failedSections.includes("food stats") ? (
            <EmptyState icon="ti-alert-circle" title="Food performance could not load" description="Retry to see the latest item performance." secondaryAction={false} action={<Button icon="ti-refresh" onClick={() => fetchAll({ showLoading: true })}>Retry stats</Button>} />
          ) : stats.length === 0 ? (
            <EmptyState
              icon="ti-chart-bar"
              title="No food orders yet"
              description="Food performance will appear after the first order."
              action={<HsrButton onClick={() => setActiveTab("order")}>New Order</HsrButton>}
            />
          ) : (
            <div className="history-section">
              <HsrTable className="data-table">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Item</th>
                    <th data-type="number">Units Sold</th>
                    <th data-type="number">Revenue</th>
                    <th>Performance</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleStats.map((s, i) => {
                    const rankIndex = (safeStatsPage - 1) * pageSize + i;
                    const maxQty = stats[0]?.qty || 1;
                    const pct = Math.max(0, Math.min(100, Math.round(((Number(s.qty) || 0) / maxQty) * 100)));
                    return (
                      <tr key={i}>
                        <td className="type-sm polish-color-text-muted" >
                          #{rankIndex + 1}
                        </td>
                        <td className="polish-font-weight-weight-medium" >{s.name || "-"}</td>
                        <td data-type="number" className="polish-color-accent polish-font-weight-weight-semibold" >
                          {Number(s.qty) || 0}
                        </td>
                        <td data-type="number" className="polish-color-success polish-font-weight-weight-semibold" >
                          {formatCurrency(s.revenue)}
                        </td>
                        <td>
                          <div
                            className="polish-display-flex polish-align-items-center polish-gap-8px"
                          >
                            <div
                              className="polish-flex-1 polish-height-6px polish-background-border polish-border-radius-radius-sm"
                            >
                              <div
                                className="polish-height-6px polish-border-radius-radius-sm" style={{ width: `${pct}%`, background:
                                    rankIndex === 0
                                      ? "var(--success)"
                                      : rankIndex === stats.length - 1
                                        ? "var(--danger)"
                                        : "var(--accent)" }}
                              />
                            </div>
                            <span className="type-xs polish-color-text-muted polish-width-32px"

                            >
                              {pct}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </HsrTable>
              <Pagination total={stats.length} page={safeStatsPage} pageSize={pageSize} onPageChange={setStatsPage} label="Food performance" />
            </div>
          )}
        </div>
      )}

      {/* ── Order History ── */}
      {activeTab === "history" && (
        <div>
          <div
              className="section-heading"
            >
            Food-Only Orders
          </div>
          {ordersLoading ? <SkeletonBlock rows={5} label="Loading order history" /> : failedSections.includes("order history") ? (
            <EmptyState icon="ti-alert-circle" title="Order history could not load" description="Retry to see the latest counter orders." secondaryAction={false} action={<Button icon="ti-refresh" onClick={() => fetchAll({ showLoading: true })}>Retry history</Button>} />
          ) : orders.length === 0 ? (
            <EmptyState
              icon="ti-receipt"
              title="No standalone food orders yet"
              description="Orders placed without a table session will show here."
              action={<HsrButton onClick={() => setActiveTab("order")}>New Order</HsrButton>}
            />
          ) : (
            <div className="history-section">
              <HsrTable className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Customer</th>
                    <th>Items</th>
                    <th>Payment</th>
                    <th data-type="number">Total</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleOrders.map((o, i) => (
                    <tr key={o.id || i}>
                      <td className="type-sm polish-color-text-muted" >
                        {o.ts ? formatDateTime(o.ts) : o.date || "-"}
                      </td>
                      <td className="polish-font-weight-weight-medium" >{o.customer_name || "Guest"}</td>
                      <td className="type-sm polish-color-text-secondary" >
                        {Array.isArray(o.items) && o.items.length ? o.items.filter(Boolean).map((x) => `${x.item || "Item"} x${Number(x.qty) || 0}`).join(", ") : "No item details"}
                      </td>
                      <td className="polish-font-weight-weight-bold" style={{ color: !o.payment_method ? "var(--text-muted)" : o.payment_method === "UPI" ? "var(--accent)" : "var(--success)" }}>
                        {o.payment_method || "-"}
                      </td>
                      <td data-type="number" className="polish-font-weight-weight-semibold polish-color-success" >
                        {formatCurrency(o.total)}
                      </td>
                      <td>
                        <HsrButton native
                          type="button"
                          className="btn btn-danger-sm food-order-cancel"
	                          onClick={() => handleCancelFoodOrder(o)}
	                          disabled={!o.id || busyAction === `order-cancel-${o.id}`}
	                        >
	                          {busyAction === `order-cancel-${o.id}`
                              ? "Cancelling..."
                              : "Cancel Food Order"}
	                        </HsrButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </HsrTable>
              <Pagination total={orders.length} page={safeHistoryPage} pageSize={pageSize} onPageChange={setHistoryPage} label="Order history" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
