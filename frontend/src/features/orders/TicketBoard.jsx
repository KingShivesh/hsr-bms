import { useCallback, useEffect, useRef, useState } from "react";
import { Clock, ChefHat, Check, Send, X } from "lucide-react";
import { Button, Alert, EmptyState, SkeletonBlock } from "../../components/ui/index.js";
import { getOrderTickets, updateOrderTicket, discardHeldOrder } from "../../api/index.js";

const states = { held: [Clock, "Held"], new: [Send, "New"], preparing: [ChefHat, "Preparing"], ready: [Check, "Ready"], served: [Check, "Served"], cancelled: [X, "Cancelled"] };
const next = { new: ["preparing", "Start preparing"], preparing: ["ready", "Mark ready"], ready: ["served", "Mark served"] };
export function TicketStatus({ status }) {
  const [Glyph, label] = states[status] || states.new;
  return <span className="fast-ticket-status"><Glyph size={16} aria-hidden="true" />{label}</span>;
}
export default function TicketBoard({ target, onResume, onNew, revision = 0 }) {
  const [tickets, setTickets] = useState([]), [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [filter, setFilter] = useState("active"), [busy, setBusy] = useState(""), [discard, setDiscard] = useState("");
  const [offset, setOffset] = useState(0), [hasMore, setHasMore] = useState(false);
  const pending = useRef(false), mounted = useRef(true), loadVersion = useRef(0);
  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    try { const { data } = await getOrderTickets({ status: filter, session_key: target?.session_key || undefined, offset }); if (!Array.isArray(data?.tickets)) throw Error("Tickets unavailable"); if (mounted.current && version === loadVersion.current) { setTickets(data.tickets); setHasMore(data.has_more); setError(""); } }
    catch (err) { if (mounted.current && version === loadVersion.current) setError(err.userMessage || "Tickets could not load. Retry to see the current queue."); }
    finally { if (mounted.current && version === loadVersion.current) setLoading(false); }
  }, [filter, target?.session_key, offset]);
  useEffect(() => { mounted.current = true; load(); const timer = setInterval(() => { if (!document.hidden) load(); }, 15000); return () => { mounted.current = false; clearInterval(timer); }; }, [load, revision]);
  async function change(ticket, remove = false) {
    if (pending.current) return;
    pending.current = true; setBusy(ticket.id); setError("");
    try {
      if (remove) await discardHeldOrder(ticket.id, ticket.version);
      else await updateOrderTicket(ticket.id, next[ticket.status][0], ticket.version);
      setDiscard(""); await load();
    } catch (err) { await load(); setError(err.userMessage || "The ticket could not update. Reload before retrying."); }
    finally { pending.current = false; setBusy(""); }
  }
  const visible = tickets;
  return <section className="fast-tickets" aria-label="Order tickets">
    <div className="fast-categories" aria-label="Ticket status">
      {["active", "held", "new", "preparing", "ready", "served", "cancelled"].map(status => <Button key={status} disabled={!!busy} aria-pressed={filter === status} onClick={() => { if (filter !== status || offset !== 0) setLoading(true); setOffset(0); setFilter(status); }}>{status === "active" ? "Active" : states[status][1]}</Button>)}
    </div>
    {error && <Alert tone="danger">{error}<Button onClick={load}>Retry tickets</Button></Alert>}
    {loading ? <SkeletonBlock rows={4} label="Loading tickets" /> : !visible.length ? <EmptyState secondaryAction={false} icon="ti-receipt" title="No tickets here" action={<Button onClick={onNew}>New order</Button>} /> : <div className="fast-ticket-grid">{visible.map(ticket => <article key={ticket.id} className="fast-ticket" aria-label={`Ticket ${ticket.id.slice(0, 8)}`} aria-busy={busy === ticket.id}>
      <header><strong>{ticket.target === "table" ? ticket.table_id.toUpperCase() : "Counter"} · #{ticket.id.slice(0, 8)}</strong><TicketStatus status={ticket.status} /></header>
      <p>{ticket.player_name || ticket.customer_name || "Guest"} · {new Date(ticket.created_at).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}</p>
      <ul>{ticket.items.map((row, index) => <li key={row.id || index} data-cancelled={!!row.cancelled_at}><strong>{row.qty} × {row.item}</strong>{row.notes && <span>{row.notes}</span>}{row.cancelled_at && <span>Cancelled</span>}</li>)}</ul>
      {ticket.status === "held" && <small>Not sent · not billed</small>}
      <footer>{ticket.status === "held" ? <>
        <Button variant="primary" disabled={!!busy} onClick={() => onResume(ticket)}>Resume order</Button>
        {discard === ticket.id ? <><Button disabled={!!busy} onClick={() => setDiscard("")}>Keep hold</Button><Button variant="danger" loading={busy === ticket.id} onClick={() => change(ticket, true)}>Discard held order</Button></> : <Button disabled={!!busy} onClick={() => setDiscard(ticket.id)}>Discard hold</Button>}
      </> : next[ticket.status] && <Button variant="primary" loading={busy === ticket.id} disabled={!!busy} onClick={() => change(ticket)}>{next[ticket.status][1]}</Button>}</footer>
    </article>)}</div>}
    {(offset > 0 || hasMore) && <footer className="fast-categories"><Button disabled={offset === 0 || !!busy} onClick={() => { setLoading(true); setOffset(value => Math.max(0, value - 50)); }}>Previous tickets</Button><Button disabled={!hasMore || !!busy} onClick={() => { setLoading(true); setOffset(value => value + 50); }}>Next tickets</Button></footer>}
  </section>;
}
