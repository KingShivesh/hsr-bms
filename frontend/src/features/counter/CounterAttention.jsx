import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pause, ClockAlert, CalendarClock, Package, ChevronDown, ArrowUpRight, X } from "lucide-react";
import { Button } from "../../components/ui/index.js";
import { getTableState, getBookings, getMenu } from "../../api/index.js";
import { useSessionAlerts } from "../sessions/alertsContext.js";
import { attentionRows } from "./attentionModel.js";

const icons = { pause: Pause, limit: ClockAlert, booking: CalendarClock, stock: Package };
export default function CounterAttention({ onNavigate }) {
  const { config } = useSessionAlerts();
  const [data, setData] = useState(null), [error, setError] = useState(false), [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(false), [now, setNow] = useState(Date.now);
  const storageKey = `hsr:attention-dismissed:${localStorage.getItem("role")}:${localStorage.getItem("username")}`;
  const [dismissed, setDismissed] = useState(() => { try { const ids = JSON.parse(sessionStorage.getItem(storageKey) || "[]"); return new Set(Array.isArray(ids) ? ids.filter(id => typeof id === "string").slice(-200) : []); } catch { return new Set(); } });
  const inFlight = useRef(false), mounted = useRef(false), refreshTimer = useRef(null), rerun = useRef(false);
  const refresh = useCallback(async () => {
    if (document.hidden) return;
    if (inFlight.current) { rerun.current = true; return; }
    inFlight.current = true; setLoading(true);
    try {
      const [tables, bookings, menu] = await Promise.all([getTableState(), getBookings(), getMenu()]);
      if (!Array.isArray(tables.data?.active_sessions) || !Array.isArray(bookings.data) || !menu.data || Array.isArray(menu.data) || typeof menu.data !== "object") throw Error("Invalid attention data");
      if (mounted.current) { setData({ tables: tables.data, bookings: bookings.data, menu: menu.data, receivedAt: Date.now() }); setNow(Date.now()); setError(false); }
    } catch { if (mounted.current) setError(true); }
    finally { inFlight.current = false; if (mounted.current) { setLoading(false); if (rerun.current) { rerun.current = false; refreshTimer.current = setTimeout(refresh, 250); } } }
  }, []);
  useEffect(() => {
    mounted.current = true; refresh();
    const interval = setInterval(() => { if (!document.hidden) { setNow(Date.now()); refresh(); } }, 30000);
    const changed = event => { if (event.detail?.path && !/sessions|bookings|settings\/menu/.test(event.detail.path)) return; clearTimeout(refreshTimer.current); refreshTimer.current = setTimeout(refresh, 250); };
    const visible = () => { if (!document.hidden) refresh(); };
    window.addEventListener("hsr:data-changed", changed); window.addEventListener("online", visible); document.addEventListener("visibilitychange", visible);
    return () => { mounted.current = false; clearInterval(interval); clearTimeout(refreshTimer.current); window.removeEventListener("hsr:data-changed", changed); window.removeEventListener("online", visible); document.removeEventListener("visibilitychange", visible); };
  }, [refresh]);
  const rows = useMemo(() => attentionRows(data, config, now), [data, config, now]);
  useEffect(() => {
    if (!data || !config || error) return;
    const active = new Set(rows.map(row => row.id));
    setDismissed(current => { const next = new Set([...current].filter(id => active.has(id))); if (next.size === current.size) return current; try { sessionStorage.setItem(storageKey, JSON.stringify([...next])); } catch { /* Visit-only fallback. */ } return next; });
  }, [data, rows, storageKey, config, error]);
  const visible = rows.filter(row => !dismissed.has(row.id));
  const hiddenCount = rows.length - visible.length;
  const dismiss = id => setDismissed(current => { const next = new Set([...current, id].slice(-200)); try { sessionStorage.setItem(storageKey, JSON.stringify([...next])); } catch { /* Visit-only fallback. */ } return next; });
  if (!rows.length && !error) return null;
  return <section className={`counter-attention ${!visible.length ? "is-muted" : ""}`} aria-label="Counter attention">
    {error && <div className="counter-attention-error" role="status"><span>Attention checks need retry{data ? " · showing last check" : ""}</span><Button loading={loading} onClick={refresh}>Retry attention</Button></div>}
    {(expanded ? visible : visible.slice(0, 1)).map((row, index) => {
      const Glyph = icons[row.kind];
      return <div className="counter-attention-row" key={row.id} data-kind={row.kind}><Button className="counter-attention-open" aria-label={`Review ${row.title}`} onClick={() => onNavigate?.(row.page, row.options)}><Glyph size={18} aria-hidden="true"/><span><strong>{row.title}</strong><small>{row.detail}</small></span><ArrowUpRight size={16} aria-hidden="true"/></Button>
        {index === 0 && visible.length > 1 && <Button className="counter-icon counter-attention-expand" title={expanded ? "Show fewer alerts" : `Show ${visible.length - 1} more alerts`} aria-label={expanded ? "Show fewer alerts" : `Show ${visible.length - 1} more alerts`} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}><ChevronDown size={16}/><span>{visible.length - 1}</span></Button>}
        <Button className="counter-icon" title={`Dismiss ${row.title}`} aria-label={`Dismiss ${row.title}`} onClick={() => dismiss(row.id)}><X size={18}/></Button></div>;
    })}
    {hiddenCount > 0 && <Button className="counter-attention-restore" onClick={() => { setDismissed(new Set()); try { sessionStorage.removeItem(storageKey); } catch { /* Visit-only fallback. */ } }}>{`Restore dismissed alerts (${hiddenCount})`}</Button>}
  </section>;
}
