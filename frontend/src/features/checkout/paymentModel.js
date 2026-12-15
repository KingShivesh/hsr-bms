export function rupees(value) {
  if (!/^\d+$/.test(String(value))) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number <= 10000000 ? number : null;
}
export function paymentPlan(total, method, cashInput = "", splitInput = "") {
  if (!["Cash", "UPI", "Credit", "Split"].includes(method)) return { error: "Choose a payment method." };
  if (!Number.isSafeInteger(total) || total < 0) return { error: "Refresh the bill before payment." };
  const cash = method === "Cash" ? total : method === "Split" ? (splitInput === "" ? Math.floor(total / 2) : rupees(splitInput)) : 0;
  if (cash === null || (method === "Split" && (cash <= 0 || cash >= total))) return { error: "Cash must be more than zero and less than the bill." };
  const tendered = cashInput === "" ? cash : rupees(cashInput);
  if (["Cash", "Split"].includes(method) && tendered === null) return { error: "Enter whole rupees for cash tendered." };
  if (["Cash", "Split"].includes(method) && tendered < cash) return { error: "Cash tendered is below the cash amount." };
  return { cash, upi: method === "UPI" ? total : method === "Split" ? total - cash : 0, tendered: tendered ?? 0, change: ["Cash", "Split"].includes(method) ? tendered - cash : 0,
    ...(method === "Split" ? { parts: [{ method: "Cash", amount: cash }, { method: "UPI", amount: total - cash }] } : {}) };
}
export function receiptText(receipt) {
  const money = value => `Rs ${Number(value || 0)}`;
  const duration=receipt.tariff_mode==="frame"?`${receipt.frame_count||0} frames`:receipt.tariff_mode==="package"?receipt.tariff_label||"Package":`${receipt.dur||0} min`;
  const rows = ["HSR BMS receipt", `#${receipt.id || receipt.session_key || ""} · ${receipt.tbl || ""}`, receipt.nm || "Guest", receipt.date || "", `Table (${duration}): ${money(receipt.ply)}`];
  for (const item of receipt.food_items || []) rows.push(`${item.qty} x ${item.item}: ${money(item.price)}${item.notes ? ` (${item.notes})` : ""}`);
  if (receipt.gst_amt) rows.push(`Tax: ${money(receipt.gst_amt)}`);
  if (receipt.discount_amount) rows.push(`Discount: -${money(receipt.discount_amount)}`);
  rows.push(`Total: ${money(receipt.tot)}`, `Method: ${receipt.payment_method}`);
  for (const row of receipt.payment_details?.length ? receipt.payment_details : receipt.payment_split || []) {
    rows.push(`${row.method}: ${money(row.amount)}`);
    if (row.tendered != null) rows.push(`Tendered: ${money(row.tendered)}; change: ${money(row.change)}`);
    if (row.reference) rows.push(`UPI reference: ${row.reference}`);
  }
  if (receipt.payment_status === "credit") rows.push(`Outstanding member credit: ${money(receipt.tot)} (not collected)`);
  if (receipt.time_edit?.receipt_warning) rows.push("Session time adjusted.");
  if (receipt.player_breakdown?.length>1) for(const player of receipt.player_breakdown) rows.push(`${player.name}: ${money(player.total)}`);
  return rows.filter(Boolean).join("\n");
}
