import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Search, Star, Minus, Plus, X, Undo2, ChevronDown, AlertTriangle, Clock, Send } from "lucide-react";
import { Button, Input, Textarea, Alert, EmptyState, SkeletonGrid } from "../../components/ui/index.js";
import { holdOrder } from "../../api/index.js";
import { formatCurrency as money } from "../../utils/format.js";
import { addCartLine, cartAmount, cartPayload, cigaretteItem, menuRows } from "./cartModel.js";
import TicketBoard from "./TicketBoard.jsx";
import MenuPhoto from "../menu-photos/MenuPhoto.jsx";
import "./fast-ordering.css";
import { useCounterFeedback } from "../counter/feedbackContext.js";
import useOrderDraft, { usePersistedOrder } from "./useOrderDraft.js";
import { draftTarget } from "./orderRecovery.js";

export default function FastOrderComposer({ menu: liveMenu, popular = [], loading, menuError, onRefresh, target, targetControls, paymentControls, fixedTarget = false, onSent, onBusy, onOptimistic }) {
  const {play}=useCounterFeedback();
  const draft = useOrderDraft(target, fixedTarget), saved = draft.initial;
  const menu = useMemo(() => Object.keys(liveMenu || {}).length ? liveMenu : saved?.menu || {}, [liveMenu, saved?.menu]);
  const [cart, setCart] = useState(saved?.status === "done" ? [] : saved?.cart || []), [query, setQuery] = useState(""), [category, setCategory] = useState("All");
  const [recoveredTarget, setRecoveredTarget] = useState(saved?.target || null);
  const [view, setView] = useState("menu"), [held, setHeld] = useState(saved?.held || null), [busy, setBusy] = useState("");
  const [error, setError] = useState(""), [feedback, setFeedback] = useState(""), [undo, setUndo] = useState(null);
  const [mrp, setMrp] = useState(saved?.mrp || null), [revision, setRevision] = useState(0);
  const uncertain = draft.entry?.request && draft.entry.status !== "done" ? { target: draft.entry.request.target, total: draft.entry.request.metadata.expected_total } : null;
  const done = draft.entry?.status === "done";
  const automatic = ["queued", "sending", "retry"].includes(draft.entry?.status);
  const key = `hsr:menu-favorites:${localStorage.getItem("role")}:${localStorage.getItem("username")}`;
  const [favorites, setFavorites] = useState(() => { try { const value = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(value) ? value.filter(x => typeof x === "string") : []; } catch { return []; } });
  const pending = useRef(false), handled = useRef(null);
  const root = useRef(null), layout = useRef(null), cartRegion = useRef(null), priceField = useRef(null);
  useLayoutEffect(() => {
    if (root.current.closest(".ui-modal")) return undefined;
    const counterNav = document.querySelector(".navigation-five");
    const resize = () => {
      if (!root.current) return;
      const viewportBottom = window.visualViewport?.height || innerHeight;
      const navBounds = counterNav?.getBoundingClientRect();
      const bottom = navBounds?.top > 0 && getComputedStyle(counterNav).position === "fixed"
        ? Math.min(viewportBottom, navBounds.top) : viewportBottom;
      root.current.style.setProperty("--fast-height", `${Math.max(240, bottom - root.current.getBoundingClientRect().top - 16)}px`);
    };
    resize(); const observer = new ResizeObserver(resize); observer.observe(root.current);
    const topbar = document.querySelector(".topbar"); if (topbar) observer.observe(topbar);
    const trust = document.querySelector(".product-trust"); if (trust) observer.observe(trust);
    if (counterNav) observer.observe(counterNav);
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
  const effective = draftTarget(draft.entry?.target || (saved?.id === draft.orderId ? saved.target : null), uncertain?.target || recoveredTarget || held || target, fixedTarget);
  usePersistedOrder(draft, { cart, target: effective, held, mrp, menu });
  useEffect(() => {
    if (!done || handled.current === draft.entry.id) return;
    handled.current = draft.entry.id;
    const data = draft.entry.result;
    play("order", `ticket:${data.ticket?.id || draft.entry.id}`);
    setCart([]); setUndo(null); setError(""); setFeedback(draft.entry.message); setRevision(value => value + 1);
    Promise.resolve(onSent?.(data, draft.entry.target)).catch(() => setError("Order confirmed. Refresh to see the latest bill."));
  }, [done, draft.entry, onSent, play]);
  useEffect(() => { onBusy?.(busy !== "" || draft.entry?.status === "sending"); }, [busy, draft.entry?.status, onBusy]);
  const total = uncertain?.total ?? cartAmount(cart, menu), count = cart.reduce((sum, row) => sum + row.qty, 0);
  const missing = cart.some(line => !rows.find(row => row.name === line.item)?.available);
  const validTarget = effective?.target === "table" ? !!effective.table_id && !!effective.session_key : !!effective?.customer_name?.trim();
  const label = effective?.target === "table" ? effective.table_id?.toUpperCase() || "Choose table" : "Counter";
  const confirmation = !count && feedback.startsWith("Order #");
  const sendLabel = uncertain ? draft.online ? "Retry unchanged order" : "Offline · order saved" : !draft.online ? effective.target === "table" ? "Send when online" : `${effective.payment_method || "Cash"} received · queue order` : effective.target === "table" ? "Send order" : `Collect ${effective.payment_method || "Cash"} & send`;
  function edit(next, message) { setUndo(cart); setCart(next); setFeedback(message); setError(""); }
  function add(name, price = null) { edit(addCartLine(cart, name, price), `${name} added`); play("add"); }
  function favorite(name) {
    const next = favorites.includes(name) ? favorites.filter(x => x !== name) : [...favorites, name];
    setFavorites(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch { setFeedback("Favorite changed for this visit; browser storage is unavailable."); }
  }
  function showCart() { requestAnimationFrame(() => { if (layout.current && cartRegion.current) layout.current.scrollTo({ top: layout.current.scrollTop + cartRegion.current.getBoundingClientRect().top - layout.current.getBoundingClientRect().top }); priceField.current?.focus({ preventScroll: true }); }); }
  function reset() { draft.next(); setCart([]); setHeld(null); setRecoveredTarget(null); setUndo(null); setError(""); setFeedback(""); setMrp(null); root.current?.querySelector(".fast-workspace-scroll")?.scrollTo({ top: 0 }); layout.current?.scrollTo({ top: 0 }); }
  function reviewRejected() { setRecoveredTarget(draft.entry.request.target); draft.store.revise(draft.id.current); setError(""); onRefresh?.(); root.current?.querySelector(".fast-workspace-scroll")?.scrollTo({ top: 0 }); }
  const resolutionLabel = done ? "Next order" : draft.storageError ? "Retry local save" : draft.entry?.status === "rejected" ? "Review rejected order" : "";
  const resolveOrder = done ? reset : draft.storageError ? draft.retrySave : reviewRejected;
  async function submit(mode) {
    if (pending.current || !cart.length) return;
    if (mode === "send" && !uncertain && (!validTarget || missing)) { setError(missing ? "Some items are unavailable. Remove them or refresh stock before sending." : "Choose a running table or enter the counter customer name."); return; }
    if (effective?.target === "table" && !effective.session_key) { setError("Choose a running table first."); return; }
    pending.current = true; setBusy(mode); onBusy?.(true); setError("");
    const metadata = held ? { ticket_id: held.id, ticket_version: held.version } : {};
    const items = cartPayload(cart);
    let rollback;
    try {
      if (mode === "hold") {
        await holdOrder({ ...effective, ...metadata, items, draft_key: draft.id.current });
        reset(); setFeedback("Order held · not sent or billed"); setRevision(v => v + 1); setView("tickets");
      } else {
        draft.persist({ cart, target: effective, held, mrp, menu });
        draft.store.enqueue(draft.id.current, total);
        if (effective.target === "table" && draft.online) {
          const optimistic = cart.map(row => ({ ...row, price: cartAmount([row], menu), unit_price: cartAmount([row], menu) / row.qty, served: false, pending: true }));
          rollback = onOptimistic?.(effective.table_id, effective.session_key, `cart:${draft.id.current}`, rows => [...rows, ...optimistic]);
        }
        await draft.store.attempt(draft.id.current, true);
      }
    } catch (err) {
      setError(err.userMessage || err.message || "The order did not complete. Your cart is still here.");
    }
    finally { rollback?.(); pending.current = false; setBusy(""); onBusy?.(false); }
  }
  function resume(ticket) { if (uncertain || done) { setError("Resolve the saved order before opening another hold."); return; } if (cart.length) { setError("Clear or hold this saved draft before opening another hold."); return; } setHeld(ticket); setRecoveredTarget(null); setCart(ticket.items.map(row => ({ ...row, id: crypto.randomUUID() }))); setUndo(null); setError(""); setFeedback(`Resumed hold #${ticket.id.slice(0, 8)}`); setView("menu"); }
  function undoChange() { setCart(undo); setUndo(null); setFeedback("Cart change undone"); }
  return <section ref={root} className="fast-ordering" aria-label="Fast ordering" onKeyDown={event=>{
    const typing=event.target.closest("input,textarea,select,[contenteditable=true]");
    if(event.repeat||typing||busy||uncertain||done||!draft.editable)return;
    if(event.key==="/"&&!event.ctrlKey&&!event.metaKey&&!event.altKey){event.preventDefault();event.stopPropagation();root.current.querySelector('.fast-search input')?.focus();}
    if(event.key.toLowerCase()==="z"&&(event.ctrlKey||event.metaKey)&&!event.shiftKey&&undo){event.preventDefault();event.stopPropagation();undoChange();}
  }}>
    <nav className="fast-categories" aria-label="Ordering view"><Button aria-pressed={view === "menu"} disabled={!!busy} onClick={() => { setView("menu"); layout.current?.scrollTo({ top: 0 }); }}>Menu</Button><Button aria-label={`Order (${count})`} disabled={!!busy} onClick={() => { setView("menu"); showCart(); }}>Order ({count})</Button><Button aria-label="Tickets & holds" title="Tickets & held orders" aria-pressed={view === "tickets"} disabled={!!busy} onClick={() => setView("tickets")}>Tickets</Button><Button native className="fast-icon" title="Undo last cart change (Ctrl+Z / Cmd+Z)" aria-label="Undo last cart change" disabled={!undo || !!busy || !!uncertain} onClick={undoChange}><Undo2 size={18} /></Button></nav>
    <div className="fast-workspace-scroll">
    {error && <Alert tone="danger">{error}</Alert>}
    {draft.storageError && <Alert tone="danger">{draft.storageError}</Alert>}
    <div className="fast-recovery" role="status">
      <span>{draft.storageError ? "Local save failed · draft kept in this tab" : !draft.editable ? draft.editorMessage : done ? `${draft.entry.message} · ${draft.entry.target.target === "counter" ? money(draft.entry.result.total) : `${money(draft.entry.request.metadata.expected_total)} added to table bill`}` : uncertain ? `${!draft.online && automatic ? "Offline · will sync when connected" : draft.entry.message} · edits locked until resolved` : cart.length ? `${draft.online ? "Draft saved on this device" : "Offline · draft saved on this device"} · not sent or billed` : draft.online ? "" : "Offline · orders stay on this device"}</span>
    </div>
    {feedback && <div className="fast-announcement" role="status">{feedback}</div>}
    {view === "tickets" ? <TicketBoard revision={revision} target={fixedTarget ? target : null} onResume={resume} onNew={() => setView("menu")} /> : <>
      {(recoveredTarget || held || targetControls) && <fieldset className="fast-target-controls" disabled={!!busy || !!uncertain || done || !draft.editable}>{recoveredTarget ? <div className="fast-cafe-target"><strong>Recovered: {recoveredTarget.target === "table" ? `${recoveredTarget.table_id.toUpperCase()} · ${recoveredTarget.player_name || "Session tab"}` : `${recoveredTarget.customer_name || "Counter"} · ${recoveredTarget.payment_method || "Cash"}`}</strong>{!fixedTarget && <Button onClick={() => { draft.next(); setRecoveredTarget(null); }}>Change target</Button>}</div> : held ? <div className="fast-cafe-target"><strong title={held.id}>Hold #{held.id.slice(0, 8)}</strong>{held.target === "table" ? <span>{held.table_id.toUpperCase()} · {held.player_name || "Guest"}</span> : <Input aria-label="Held counter customer" placeholder="Customer name" value={held.customer_name} onChange={event => setHeld(prev => ({ ...prev, customer_name: event.target.value }))} />}</div> : targetControls}</fieldset>}
      <div ref={layout} className="fast-order-layout">
      <fieldset className="fast-menu" aria-label="Menu" disabled={!!busy || !!uncertain || done || !draft.editable}>
        <label className="fast-search"><Search size={18} /><Input type="search" aria-label="Search menu" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search menu" disabled={!!busy} /></label>
        <div className="fast-categories" aria-label="Menu category">{categories.map(cat => <Button key={cat} aria-pressed={cat === category} disabled={!!busy} onClick={() => setCategory(cat)}>{cat}</Button>)}</div>
        {menuError && <Alert tone="danger">{menuError}<Button onClick={onRefresh}>Refresh menu</Button></Alert>}
        {loading ? <SkeletonGrid count={6} label="Loading menu" /> : !visible.length ? <EmptyState secondaryAction={false} icon="ti-search" title="No matching items" action={<Button onClick={() => { setQuery(""); setCategory("All"); }}>Show all items</Button>} /> : <div className="fast-menu-grid">{visible.map(row => <div key={row.name} className="fast-menu-item">
          <Button native className="fast-product" disabled={!!busy || !row.available} aria-label={`Add ${row.name}`} onClick={() => { if (cigaretteItem(row.name)) { setMrp({ name: row.name, value: "" }); showCart(); } else add(row.name); }}>
            <MenuPhoto photoId={row.photoId} name={row.name} />
            <strong>{row.name}</strong><b>{!row.valid ? "Price unavailable" : cigaretteItem(row.name) ? "Enter MRP" : money(row.price)}</b>
            <span>{!row.available ? "Out of stock" : row.lowStock ? <><AlertTriangle size={14} />Low stock</> : counts.get(row.name) ? "Most ordered" : row.category}</span>
            {cart.some(line => line.item === row.name) && <small>{cart.filter(line => line.item === row.name).reduce((sum, line) => sum + line.qty, 0)} in order</small>}
          </Button>
          <Button native className="fast-favorite" aria-label={`${favorites.includes(row.name) ? "Unfavorite" : "Favorite"} ${row.name}`} aria-pressed={favorites.includes(row.name)} disabled={!!busy} onClick={() => favorite(row.name)}><Star size={18} fill={favorites.includes(row.name) ? "currentColor" : "none"} /></Button>
        </div>)}</div>}
      </fieldset>
      <fieldset ref={cartRegion} className="fast-cart" aria-label="Current order" disabled={!!busy || !!uncertain || done || !draft.editable}>
        <header><h3>{label} order</h3>{(cart.length > 0 || held) && <Button disabled={!!busy} onClick={() => { if (held) { reset(); setFeedback("Saved hold remains in Tickets & holds"); } else edit([], "Draft cleared"); }}>Clear draft</Button>}</header>
        {mrp && <form className="fast-mrp" onSubmit={event => { event.preventDefault(); const value = Number(mrp.value); if (!Number.isInteger(value) || value < 1 || value > 100000) { setError("Enter a whole-number MRP from 1 to 100000."); return; } add(mrp.name, value); setMrp(null); }}><strong>{mrp.name} · MRP + ₹3</strong><Input ref={priceField} aria-label="Cigarette MRP" type="number" min={1} max={100000} value={mrp.value} onChange={event => setMrp(prev => ({ ...prev, value: event.target.value }))} /><Button onClick={() => setMrp(null)}>Cancel item</Button><Button type="submit">Add item</Button></form>}
        {!cart.length ? <EmptyState secondaryAction={false} icon="ti-shopping-cart-plus" title="No items yet" action={<Button onClick={() => document.querySelector(".fast-search input")?.focus()}>Choose items</Button>} /> : <div className="fast-cart-lines">{cart.map(line => <section className="fast-cart-line" key={line.id} aria-label={`Order line ${line.item}`}>
          <div><strong>{line.item}</strong><Button native className="fast-icon" aria-label={`Remove ${line.item}`} disabled={!!busy} onClick={() => edit(cart.filter(row => row.id !== line.id), `${line.item} removed`)}><X size={18} /></Button></div>
          <div className="fast-quantity"><Button native className="fast-icon" disabled={!!busy} aria-label={`Decrease ${line.item}`} onClick={() => edit(line.qty === 1 ? cart.filter(row => row.id !== line.id) : cart.map(row => row.id === line.id ? { ...row, qty: row.qty - 1 } : row), `${line.item} quantity updated`)}><Minus size={18} /></Button><Input aria-label={`${line.item} quantity`} type="number" min={1} max={100} value={line.qty} disabled={!!busy} onChange={event => edit(cart.map(row => row.id === line.id ? { ...row, qty: Math.max(1, Math.min(100, Math.trunc(Number(event.target.value)) || 1)) } : row), "Quantity updated")} /><Button native className="fast-icon" disabled={!!busy || line.qty >= 100} aria-label={`Increase ${line.item}`} onClick={() => edit(cart.map(row => row.id === line.id ? { ...row, qty: row.qty + 1 } : row), `${line.item} quantity updated`)}><Plus size={18} /></Button><b>{money(cartAmount([line], menu))}</b></div>
          <details className="fast-notes"><summary>Item note{line.notes ? ` · ${line.notes}` : ""}<ChevronDown size={16} /></summary><Textarea aria-label={`Notes for ${line.item}`} maxLength={240} value={line.notes} disabled={!!busy} onChange={event => setCart(prev => prev.map(row => row.id === line.id ? { ...row, notes: event.target.value } : row))} /><div className="fast-categories">{["Less sugar", "Extra ice"].map(note => <Button key={note} disabled={!!busy} onClick={() => setCart(prev => prev.map(row => row.id === line.id ? { ...row, notes: row.notes ? `${row.notes}; ${note}`.slice(0, 240) : note } : row))}>{note}</Button>)}</div></details>
        </section>)}</div>}
        {missing && <Alert tone="warning">Unavailable items remain in this draft. Remove them or refresh stock before sending.</Alert>}
      </fieldset>
    </div></>}
    </div>{view === "menu" && <footer className="fast-send-bar" data-resolution={!!resolutionLabel}><div>{!confirmation && effective.target === "counter" ? <fieldset className="fast-payment" disabled={!!busy || !!uncertain || done || !draft.editable}>{recoveredTarget ? <span>{effective.payment_method || "Cash"}</span> : held ? <div className="fast-categories" aria-label="Held payment method">{["Cash", "UPI", "Card"].map(method => <Button key={method} aria-pressed={held.payment_method === method} onClick={() => setHeld(prev => ({ ...prev, payment_method: method }))}>{method}</Button>)}</div> : paymentControls}</fieldset> : <span>{confirmation ? feedback : `${label} · ${count} item${count === 1 ? "" : "s"}`}</span>}{!confirmation && <strong>{money(total)}</strong>}</div>{resolutionLabel ? <Button variant="primary" onClick={resolveOrder}>{resolutionLabel}</Button> : <><Button disabled={!cart.length || !!busy || !!uncertain || !draft.online || !draft.editable} loading={busy === "hold"} onClick={() => submit("hold")}><Clock size={16} />Hold order</Button><Button variant="primary" disabled={!cart.length || ((!validTarget || missing) && !uncertain) || !!busy || draft.entry?.status === "sending" || draft.entry?.status === "rejected" || !draft.editable || (!!uncertain && !draft.online)} loading={busy === "send" || draft.entry?.status === "sending"} onClick={() => submit("send")}><Send size={16} />{sendLabel}</Button></>}</footer>}
  </section>;
}
