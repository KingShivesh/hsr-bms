export function bookingTimestamp(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}[T ]/.test(value)) return NaN;
  const iso = value.replace(" ", "T");
  return Date.parse(/[zZ]$|[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${iso}+05:30`);
}
export function attentionRows(data, config, now = Date.now()) {
  if (!data) return [];
  const age = Math.min(90000, Math.max(0, now - data.receivedAt));
  const serverNow = (Number(data.tables?.generated_at) || data.receivedAt) + age;
  const rows = [];
  for (const session of data.tables?.active_sessions || []) {
    if (!session.session_key || !session.table_id) continue;
    const table = session.table_id.toUpperCase(), options = { tableId: session.table_id };
    const paused = session.paused && Number(session.paused_at) > 0 ? Math.floor((serverNow - session.paused_at) / 60000) : 0;
    if (paused >= 15) rows.push({ id: `pause:${session.session_key}:${session.paused_at}`, kind: "pause", priority: 0,
      title: `${table} paused ${paused}m`, detail: "Review the open bill", page: "live-floor", options });
    const elapsed = Number(session.elapsed_seconds || 0) / 60 + (session.paused ? 0 : age / 60000);
    const threshold = Number(config?.overtimeThresholdMinutes);
    const remaining = threshold - elapsed;
    if (!session.paused && threshold > 0 && remaining > 0 && remaining <= 5) rows.push({ id: `limit:${session.session_key}:${threshold}`, kind: "limit", priority: 1,
      title: `${table} check-in in ${Math.ceil(remaining)}m`, detail: `${threshold}m overtime threshold`, page: "live-floor", options });
  }
  for (const booking of data.bookings || []) {
    const when = bookingTimestamp(booking.booking_time), remaining = (when - serverNow) / 60000;
    if (booking.id == null || booking.status !== "booked" || !Number.isFinite(when) || remaining < 0 || remaining > 15) continue;
    rows.push({ id: `booking:${booking.id}:${booking.booking_time}`, kind: "booking", priority: 2,
      title: `${booking.table_id?.toUpperCase() || "ANY"} booking in ${Math.ceil(remaining)}m`, detail: booking.customer_name || "Guest arriving", page: "reservations" });
  }
  for (const [name, item] of Object.entries(data.menu || {})) if (item?.available === true && item.low_stock === true) {
    rows.push({ id: `stock:${name}`, kind: "stock", priority: 3, title: `${name} low stock`, detail: "Check availability at the counter", page: "food" });
  }
  return rows.sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
}
