import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { RotateCw } from "lucide-react";
import { Button, Modal } from "../../components/ui/index.js";
import { getBackendHealth, addSessionFoodOrder, placeFoodOrder } from "../../api/index.js";
import { createOrderRecovery, newOrderId } from "./orderRecovery.js";
import { OrderRecoveryContext } from "./orderRecoveryContext.js";
import "./order-recovery.css";
const stores = new Map();

export default function OrderRecoveryProvider({ username, role, children }) {
  const location = useLocation(), navigate = useNavigate();
  const [entries, setEntries] = useState([]), [problem, setProblem] = useState(""), [online, setOnline] = useState(navigator.onLine), [open, setOpen] = useState(false);
  const store = useMemo(() => {
    const prefix = `hsr:order-recovery:v1:${encodeURIComponent(import.meta.env.VITE_API_URL || "http://localhost:8000")}:${encodeURIComponent(role)}:${encodeURIComponent(username)}:`;
    if (stores.has(prefix)) return stores.get(prefix);
    const canSend = () => !!localStorage.getItem("token") && localStorage.getItem("username") === username && localStorage.getItem("role") === role && navigator.onLine && !document.hidden;
    const storage = { get length() { return localStorage.length; }, key: index => localStorage.key(index), getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value), removeItem: key => localStorage.removeItem(key) };
    let frame;
    const recovery = createOrderRecovery({ storage, prefix, canSend,
      onConfirmed: row => window.dispatchEvent(new CustomEvent("hsr:mutation-saved", { detail: { path: row.target.target === "table" ? `/sessions/${row.target.table_id}/send-saved-food` : "/food/send-saved", at: Date.now() } })),
      defer: fn => { if (frame !== undefined) return; frame = requestAnimationFrame(() => setTimeout(() => { frame = undefined; fn(); }, 0)); },
      lock: async (key, fn) => navigator.locks ? navigator.locks.request(key, { ifAvailable: true }, lock => lock ? fn() : undefined) : fn(),
      send: async request => {
        const readiness = await getBackendHealth();
        if (readiness.data.order_recovery_version !== 1 || request.version !== 1) {
          const error = Error("Saved-order safety is not ready on the server. Your order is kept here; retry later."); error.safeMutationBlocked = true; throw error;
        }
        if (!canSend()) { const error = Error("Sign in as the same account and reconnect before retrying."); error.safeMutationBlocked = true; throw error; }
        const { target, items, metadata, key } = request, config = { orderRecoveryKey: key };
        const response = target.target === "table" ? await addSessionFoodOrder(target.table_id, items, target.player_name || "", target.session_key, metadata, config)
          : await placeFoodOrder(target.customer_name.trim(), items, target.payment_method || "Cash", metadata, config);
        const data = response.data;
        if (data?.ok !== true || !data.ticket?.id || !Array.isArray(data.items) || data.ticket.target !== target.target || (target.target === "table" && (data.ticket.session_key !== target.session_key || data.ticket.table_id !== target.table_id))) {
          throw Error("Send unconfirmed: the server did not return a valid order receipt. Retry unchanged.");
        }
        return response.data;
      },
    });
    stores.set(prefix, recovery); return recovery;
  }, [username, role]);
  const tab = useMemo(() => {
    try { let id = sessionStorage.getItem("hsr:order-tab"); if (!id) { id = newOrderId(); sessionStorage.setItem("hsr:order-tab", id); } return id; }
    catch { return newOrderId(); }
  }, []);
  useEffect(() => {
    const refresh = () => { try { setEntries(store.list()); setProblem(store.problem); } catch (error) { setProblem(error.message || "Saved orders could not be read."); } };
    const flush = () => { setOnline(navigator.onLine); store.flush().catch(error => setProblem(error.message)); };
    const changed = () => { refresh(); };
    const external = () => { store.notify(); flush(); };
    const visible = () => { if (!document.hidden) external(); };
    const unsubscribe = store.subscribe(changed); refresh(); flush();
    const timer = setInterval(flush, 1000);
    window.addEventListener("online", external); window.addEventListener("offline", flush); window.addEventListener("storage", external); document.addEventListener("visibilitychange", visible);
    return () => { unsubscribe(); clearInterval(timer); window.removeEventListener("online", external); window.removeEventListener("offline", flush); window.removeEventListener("storage", external); document.removeEventListener("visibilitychange", visible); };
  }, [store]);
  useEffect(() => { setOpen(false); }, [location.pathname, location.search]);
  useEffect(() => {
    if (!problem) return undefined;
    const warn = event => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, [problem]);
  const value = { store, entries, tab, online, problem, reportProblem: setProblem, openSaved: () => setOpen(true) };
  return <OrderRecoveryContext.Provider value={value}>
    {children}
    <Modal open={open} portal title="Saved orders on this device" onClose={() => setOpen(false)} size="md">
      <div className="order-recovery-list">{entries.filter(row => row.cart.length || row.status === "done").map(row => <section key={row.id}>
        <strong>{row.target.target === "table" ? row.target.table_id?.toUpperCase() : row.target.customer_name || "Counter draft"} · {row.cart.reduce((n, item) => n + item.qty, 0)} items</strong>
        <p>{row.message || "Draft saved · not sent or billed"}</p><div>
          <Button onClick={() => { setOpen(false); navigate(`/cafe-pos?draft=${row.id}`); }}>Review order</Button>
          {row.status === "done" && <Button onClick={() => { try { store.remove(row.id); } catch (error) { setProblem(error.message); } }}>Dismiss confirmation</Button>}
          {row.request && !["done", "rejected", "sending"].includes(row.status) && <Button disabled={!online} onClick={() => store.attempt(row.id, true).catch(error => setProblem(error.message))}><RotateCw size={16} />Retry unchanged</Button>}
        </div>
      </section>)}{!entries.length && <p>No saved orders.</p>}</div>
    </Modal>
  </OrderRecoveryContext.Provider>;
}
