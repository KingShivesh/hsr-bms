import { useEffect, useState } from "react";
import { Button, Input, Select } from "../../components/ui/index.js";
import FastOrderComposer from "./FastOrderComposer.jsx";
import { useLocation } from "react-router-dom";

export default function CafeOrderPanel({ menu, popular, loading, error, onRefresh, sessions, orderContext, onOrderContextHandled, onSent }) {
  const location = useLocation();
  const [mode, setMode] = useState("counter"), [tableId, setTableId] = useState(""), [player, setPlayer] = useState("");
  const [customer, setCustomer] = useState(""), [payment, setPayment] = useState("Cash");
  useEffect(() => {
    if (!orderContext?.tableId || loading) return;
    setMode("table"); setTableId(orderContext.tableId.toLowerCase()); setPlayer(orderContext.playerName || "");
    onOrderContextHandled?.();
  }, [orderContext, loading, onOrderContextHandled]);
  const session = sessions.find(row => row.table_id === tableId);
  const players = session?.players || [];
  const target = mode === "counter" ? { target: "counter", customer_name: customer, payment_method: payment }
    : { target: "table", table_id: tableId, session_key: session?.session_key || "", player_name: player };
  return <FastOrderComposer key={new URLSearchParams(location.search).get("draft") || "cafe"} menu={menu} popular={popular} loading={loading} menuError={error} onRefresh={onRefresh} target={target}
    targetControls={<div className="fast-cafe-target">
      <Select aria-label="Order target" value={mode === "counter" ? "counter" : tableId} onChange={event => { setMode(event.target.value === "counter" ? "counter" : "table"); setTableId(event.target.value === "counter" ? "" : event.target.value); setPlayer(""); }}><option value="counter">Counter</option>{sessions.map(row => <option key={row.table_id} value={row.table_id}>{row.table_id.toUpperCase()} · {row.customer_name || "Guest"}</option>)}</Select>
      {mode === "counter" ? <>
        <Input aria-label="Counter customer name" placeholder="Customer name" maxLength={80} value={customer} onChange={event => setCustomer(event.target.value)} />
      </> : <>
        {players.length > 0 && <label><span>Player</span><Select aria-label="Order player" value={player} onChange={event => setPlayer(event.target.value)}><option value="">Session tab</option>{players.map(name => <option key={name}>{name}</option>)}</Select></label>}
        {!sessions.length && <span>No running tables</span>}
      </>}
    </div>}
    paymentControls={mode === "counter" && <div className="fast-categories" aria-label="Counter payment method">{["Cash", "UPI", "Card"].map(method => <Button key={method} aria-pressed={payment === method} onClick={() => setPayment(method)}>{method}</Button>)}</div>}
    onSent={async (data, sentTarget) => { if (sentTarget.target === "counter") setCustomer(""); await onSent(data, sentTarget); }} />;
}
