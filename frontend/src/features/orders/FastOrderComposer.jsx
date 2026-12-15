import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Search, Star, Minus, Plus, X, Undo2, ChevronDown, AlertTriangle, Clock, Send } from "lucide-react";
import { Button, Input, Textarea, Alert, EmptyState, SkeletonGrid } from "../../components/ui/index.js";
import { addSessionFoodOrder, placeFoodOrder, holdOrder } from "../../api/index.js";
import { formatCurrency as money } from "../../utils/format.js";
import { addCartLine, cartAmount, cartPayload, cigaretteItem, menuRows } from "./cartModel.js";
import TicketBoard from "./TicketBoard.jsx";
import "./fast-ordering.css";
import { useCounterFeedback } from "../counter/feedbackContext.js";

export default function FastOrderComposer({ menu, popular = [], loading, menuError, onRefresh, target, targetControls, paymentControls, fixedTarget = false, onSent, onBusy, onOptimistic }) {
  const {play}=useCounterFeedback();
  const [cart, setCart] = useState([]), [query, setQuery] = useState(""), [category, setCategory] = useState("All");
  const [view, setView] = useState("menu"), [held, setHeld] = useState(null), [busy, setBusy] = useState("");
  const [error, setError] = useState(""), [feedback, setFeedback] = useState(""), [undo, setUndo] = useState(null);
  const [mrp, setMrp] = useState(null), [revision, setRevision] = useState(0);
  const [uncertain, setUncertain] = useState(null);
  const key = `hsr:menu-favorites:${localStorage.getItem("role")}:${localStorage.getItem("username")}`;
  const [favorites, setFavorites] = useState(() => { try { const value = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(value) ? value.filter(x => typeof x === "string") : []; } catch { return []; } });
  const pending = useRef(false), draftKey = useRef(crypto.randomUUID().replaceAll("-", ""));
  const root = useRef(null), layout = useRef(null), cartRegion = useRef(null), priceField = useRef(null);
  useLayoutEffect(() => {
    if (root.current.closest(".ui-modal")) return undefined;
    const resize = () => root.current?.style.setProperty("--fast-height", `${Math.max(240, (window.visualViewport?.height || innerHeight) - root.current.getBoundingClientRect().top - 16)}px`);
    resize(); const observer = new ResizeObserver(resize); observer.observe(root.current);
    const topbar = document.querySelector(".topbar"); if (topbar) observer.observe(topbar);
    const trust = document.querySelector(".product-trust"); if (trust) observer.observe(trust);
    const main = root.current.closest(".main-content");
    const chrome = new MutationObserver(() => { resize(); const banner = document.querySelector(".backend-status-banner"); if (banner) observer.observe(banner); });
    if (main) chrome.observe(main, { childList: true });
    window.addEventListener("resize", resize); window.visualViewport?.addEventListener("resize", resize);
    return () => { observer.disconnect(); chrome.disconnect(); window.removeEventListener("resize", resize); window.visualViewport?.removeEventListener("resize", resize); };
  }, []);
  const rows = useMemo(() => menuRows(menu), [menu]);
  const categories = [...new Set(["All", "Favorites", ...rows.map(row => row.category)])];
  const counts = new Map(popular.map(row => [row.name, Number(row.qty) || 0]));
  const visible = rows.filter(row => (category === "All" || category === "Favorites" && favorites.includes(row.name) || row.category === category) && `${row.name} ${row.category}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(favorites.includes(b.name)) - Number(favorites.includes(a.name)) || (counts.get(b.name) || 0) - (counts.get(a.name) || 0) || a.name.localeCompare(b.name));
  const effective = uncertain?.target || held || target;
  const total = uncertain?.total ?? cartAmount(cart, menu), count = cart.reduce((sum, row) => sum + row.qty, 0);
  const missing = cart.some(line => !rows.find(row => row.name === line.item)?.available);
  const validTarget = effective?.target === "table" ? !!effective.table_id && !!effective.session_key : !!effective?.customer_name?.trim();
  const label = effective?.target === "table" ? effective.table_id?.toUpperCase() || "Choose table" : "Counter";
  const confirmation = !count && feedback.startsWith("Order #");
  function edit(next, message) { setUndo(cart); setCart(next); setFeedback(message); setError(""); }
  function add(name, price = null) { edit(addCartLine(cart, name, price), `${name} added`); play("add"); }
  function favorite(name) {
    const next = favorites.includes(name) ? favorites.filter(x => x !== name) : [...favorites, name];
    setFavorites(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch { setFeedback("Favorite changed for this visit; browser storage is unavailable."); }
  }
  function showCart() { requestAnimationFrame(() => { if (layout.current && cartRegion.current) layout.current.scrollTo({ top: layout.current.scrollTop + cartRegion.current.getBoundingClientRect().top - layout.current.getBoundingClientRect().top }); priceField.current?.focus({ preventScroll: true }); }); }
  function reset() { setCart([]); setHeld(null); setUndo(null); setError(""); setFeedback(""); setUncertain(null); draftKey.current = crypto.randomUUID().replaceAll("-", ""); }
  async function submit(mode) {
    if (pending.current || !cart.length) return;
    if (mode === "send" && !uncertain && (!validTarget || missing)) { setError(missing ? "Some items are unavailable. Remove them or refresh stock before sending." : "Choose a running table or enter the counter customer name."); return; }
    if (effective?.target === "table" && !effective.session_key) { setError("Choose a running table first."); return; }
    pending.current = true; setBusy(mode); onBusy?.(true); setError("");
    const metadata = uncertain?.metadata || (held ? { ticket_id: held.id, ticket_version: held.version } : {});
    const items = uncertain?.items || cartPayload(cart);
    let rollback;
    try {
      if (mode === "hold") {
        await holdOrder({ ...effective, ...metadata, items, draft_key: draftKey.current });
        reset(); setFeedback("Order held · not sent or billed"); setRevision(v => v + 1); setView("tickets");
      } else {
        if (effective.target === "table") {
          const optimistic = cart.map(row => ({ ...row, price: cartAmount([row], menu), unit_price: cartAmount([row], menu) / row.qty, served: false, pending: true }));
          rollback = onOptimistic?.(effective.table_id, effective.session_key, `cart:${draftKey.current}`, rows => [...rows, ...optimistic]);
        }
        const response = effective.target === "table" ? await addSessionFoodOrder(effective.table_id, items, effective.player_name || "", effective.session_key, metadata)
          : await placeFoodOrder(effective.customer_name.trim(), items, effective.payment_method || "Cash", metadata);
        play("order", `ticket:${response.data.ticket?.id || draftKey.current}`);
        reset(); setFeedback(`Order #${response.data.ticket?.id.slice(0, 8) || ""} · ${money(response.data.items.reduce((sum, row) => sum + row.price, 0))} · ${effective.target === "table" ? `added to ${effective.table_id.toUpperCase()} bill` : `${effective.payment_method || "Cash"} collected`}`); setRevision(v => v + 1);
        try { await onSent?.(response.data, effective); } catch { setFeedback("Order sent. Refresh the table to see its latest bill."); }
      }
    } catch (err) {
      if (mode === "send" && !err.safeMutationBlocked && (!err.response || err.response.status >= 500)) {
        setUncertain({ target: { ...effective }, metadata, items, total });
        setUndo(null); setFeedback(""); setError("Send unconfirmed. Retry this unchanged order; edits are locked to prevent duplicate charges.");
      } else { setUncertain(null); setError(err.response?.status === 404 && err.response?.data?.detail === "Not Found" ? "The ordering update is not ready on the server. Nothing was sent; your cart is still here." : err.userMessage || "The order did not complete. Your cart is still here."); }
    }
    finally { rollback?.(); pending.current = false; setBusy(""); onBusy?.(false); }
  }
  function resume(ticket) { if (uncertain) { setError("Retry the unchanged order before opening another hold."); return; } setHeld(ticket); setCart(ticket.items.map(row => ({ ...row, id: crypto.randomUUID() }))); setUndo(null); setError(""); setFeedback(`Resumed hold #${ticket.id.slice(0, 8)}`); setView("menu"); }
  function undoChange() { setCart(undo); setUndo(null); setFeedback("Cart change undone"); }
  return <section ref={root} className="fast-ordering" aria-label="Fast ordering" onKeyDown={event=>{
    const typing=event.target.closest("input,textarea,select,[contenteditable=true]");
    if(event.repeat||typing||busy||uncertain)return;
    if(event.key==="/"&&!event.ctrlKey&&!event.metaKey&&!event.altKey){event.preventDefault();event.stopPropagation();root.current.querySelector('.fast-search input')?.focus();}
    if(event.key.toLowerCase()==="z"&&(event.ctrlKey||event.metaKey)&&!event.shiftKey&&undo){event.preventDefault();event.stopPropagation();undoChange();}
  }}>
    <nav className="fast-categories" aria-label="Ordering view"><Button aria-pressed={view === "menu"} disabled={!!busy} onClick={() => { setView("menu"); layout.current?.scrollTo({ top: 0 }); }}>Menu</Button><Button aria-label={`Order (${count})`} disabled={!!busy} onClick={() => { setView("menu"); showCart(); }}>Order ({count})</Button><Button aria-label="Tickets & holds" title="Tickets & held orders" aria-pressed={view === "tickets"} disabled={!!busy} onClick={() => setView("tickets")}>Tickets</Button><Button native className="fast-icon" title="Undo last cart change (Ctrl+Z / Cmd+Z)" aria-label="Undo last cart change" disabled={!undo || !!busy || !!uncertain} onClick={undoChange}><Undo2 size={18} /></Button></nav>
    {error && <Alert tone="danger">{error}</Alert>}
    {feedback && <div className="fast-announcement" role="status">{feedback}</div>}
    {view === "tickets" ? <TicketBoard revision={revision} target={fixedTarget ? target : null} onResume={resume} onNew={() => setView("menu")} /> : <>
      {(held || targetControls) && <fieldset className="fast-target-controls" disabled={!!busy || !!uncertain}>{held ? <div className="fast-cafe-target"><strong title={held.id}>Hold #{held.id.slice(0, 8)}</strong>{held.target === "table" ? <span>{held.table_id.toUpperCase()} · {held.player_name || "Guest"}</span> : <Input aria-label="Held counter customer" placeholder="Customer name" value={held.customer_name} onChange={event => setHeld(prev => ({ ...prev, customer_name: event.target.value }))} />}</div> : targetControls}</fieldset>}
      <div ref={layout} className="fast-order-layout">
      <fieldset className="fast-menu" aria-label="Menu" disabled={!!busy || !!uncertain}>
        <label className="fast-search"><Search size={18} /><Input type="search" aria-label="Search menu" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search menu" disabled={!!busy} /></label>
        <div className="fast-categories" aria-label="Menu category">{categories.map(cat => <Button key={cat} aria-pressed={cat === category} disabled={!!busy} onClick={() => setCategory(cat)}>{cat}</Button>)}</div>
        {menuError && <Alert tone="danger">{menuError}<Button onClick={onRefresh}>Refresh menu</Button></Alert>}
        {loading ? <SkeletonGrid count={6} label="Loading menu" /> : !visible.length ? <EmptyState secondaryAction={false} icon="ti-search" title="No matching items" action={<Button onClick={() => { setQuery(""); setCategory("All"); }}>Show all items</Button>} /> : <div className="fast-menu-grid">{visible.map(row => <div key={row.name} className="fast-menu-item">
          <Button native className="fast-product" disabled={!!busy || !row.available} aria-label={`Add ${row.name}`} onClick={() => { if (cigaretteItem(row.name)) { setMrp({ name: row.name, value: "" }); showCart(); } else add(row.name); }}>
            <strong>{row.name}</strong><b>{!row.valid ? "Price unavailable" : cigaretteItem(row.name) ? "Enter MRP" : money(row.price)}</b>
            <span>{!row.available ? "Out of stock" : row.lowStock ? <><AlertTriangle size={14} />Low stock</> : counts.get(row.name) ? "Most ordered" : row.category}</span>
            {cart.some(line => line.item === row.name) && <small>{cart.filter(line => line.item === row.name).reduce((sum, line) => sum + line.qty, 0)} in order</small>}
          </Button>
          <Button native className="fast-favorite" aria-label={`${favorites.includes(row.name) ? "Unfavorite" : "Favorite"} ${row.name}`} aria-pressed={favorites.includes(row.name)} disabled={!!busy} onClick={() => favorite(row.name)}><Star size={18} fill={favorites.includes(row.name) ? "currentColor" : "none"} /></Button>
        </div>)}</div>}
      </fieldset>
      <fieldset ref={cartRegion} className="fast-cart" aria-label="Current order" disabled={!!busy || !!uncertain}>
        <header><h3>{label} order</h3>{(cart.length > 0 || held) && <Button disabled={!!busy} onClick={() => { if (held) { reset(); setFeedback("Saved hold remains in Tickets & holds"); } else edit([], "Draft cleared"); }}>Clear draft</Button>}</header>
        {mrp && <form className="fast-mrp" onSubmit={event => { event.preventDefault(); const value = Number(mrp.value); if (!Number.isInteger(value) || value < 1 || value > 100000) { setError("Enter a whole-number MRP from 1 to 100000."); return; } add(mrp.name, value); setMrp(null); }}><strong>{mrp.name} · MRP + ₹3</strong><Input ref={priceField} aria-label="Cigarette MRP" type="number" min={1} max={100000} value={mrp.value} onChange={event => setMrp(prev => ({ ...prev, value: event.target.value }))} /><Button onClick={() => setMrp(null)}>Cancel item</Button><Button type="submit">Add item</Button></form>}
        {!cart.length ? <EmptyState secondaryAction={false} icon="ti-shopping-cart-plus" title="No items yet" action={<Button onClick={() => document.querySelector(".fast-search input")?.focus()}>Choose items</Button>} /> : <div className="fast-cart-lines">{cart.map(line => <section className="fast-cart-line" key={line.id} aria-label={`Order line ${line.item}`}>
          <div><strong>{line.item}</strong><Button native className="fast-icon" aria-label={`Remove ${line.item}`} disabled={!!busy} onClick={() => edit(cart.filter(row => row.id !== line.id), `${line.item} removed`)}><X size={18} /></Button></div>
          <div className="fast-quantity"><Button native className="fast-icon" disabled={!!busy} aria-label={`Decrease ${line.item}`} onClick={() => edit(line.qty === 1 ? cart.filter(row => row.id !== line.id) : cart.map(row => row.id === line.id ? { ...row, qty: row.qty - 1 } : row), `${line.item} quantity updated`)}><Minus size={18} /></Button><Input aria-label={`${line.item} quantity`} type="number" min={1} max={100} value={line.qty} disabled={!!busy} onChange={event => edit(cart.map(row => row.id === line.id ? { ...row, qty: Math.max(1, Math.min(100, Math.trunc(Number(event.target.value)) || 1)) } : row), "Quantity updated")} /><Button native className="fast-icon" disabled={!!busy || line.qty >= 100} aria-label={`Increase ${line.item}`} onClick={() => edit(cart.map(row => row.id === line.id ? { ...row, qty: row.qty + 1 } : row), `${line.item} quantity updated`)}><Plus size={18} /></Button><b>{money(cartAmount([line], menu))}</b></div>
          <details className="fast-notes"><summary>Item note{line.notes ? ` · ${line.notes}` : ""}<ChevronDown size={16} /></summary><Textarea aria-label={`Notes for ${line.item}`} maxLength={240} value={line.notes} disabled={!!busy} onChange={event => setCart(prev => prev.map(row => row.id === line.id ? { ...row, notes: event.target.value } : row))} /><div className="fast-categories">{["Less sugar", "Extra ice"].map(note => <Button key={note} disabled={!!busy} onClick={() => setCart(prev => prev.map(row => row.id === line.id ? { ...row, notes: row.notes ? `${row.notes}; ${note}`.slice(0, 240) : note } : row))}>{note}</Button>)}</div></details>
        </section>)}</div>}
        {missing && <Alert tone="warning">Unavailable items remain in this draft. Remove them or refresh stock before sending.</Alert>}
      </fieldset>
    </div><footer className="fast-send-bar"><div>{!confirmation && effective.target === "counter" ? <fieldset className="fast-payment" disabled={!!busy || !!uncertain}>{held ? <div className="fast-categories" aria-label="Held payment method">{["Cash", "UPI", "Card"].map(method => <Button key={method} aria-pressed={held.payment_method === method} onClick={() => setHeld(prev => ({ ...prev, payment_method: method }))}>{method}</Button>)}</div> : paymentControls}</fieldset> : <span>{confirmation ? feedback : `${label} · ${count} item${count === 1 ? "" : "s"}`}</span>}{!confirmation && <strong>{money(total)}</strong>}</div><Button disabled={!cart.length || !!busy || !!uncertain} loading={busy === "hold"} onClick={() => submit("hold")}><Clock size={16} />Hold order</Button><Button variant="primary" disabled={!cart.length || ((!validTarget || missing) && !uncertain) || !!busy} loading={busy === "send"} onClick={() => submit("send")}><Send size={16} />{uncertain ? "Retry unchanged order" : effective?.target === "table" ? "Send order" : `Collect ${effective?.payment_method || "Cash"} & send`}</Button></footer></>}
  </section>;
}
