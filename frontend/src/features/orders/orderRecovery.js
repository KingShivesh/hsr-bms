export const newOrderId = () => crypto.randomUUID().replaceAll("-", "");
export const frozenOrder = row => !!row?.request && row.status !== "draft";
const clone = value => JSON.parse(JSON.stringify(value));
export function draftTarget(previous, next, fixed = false) {
  if (previous?.target === "table" && next?.target === "table" && (fixed || !next.table_id || !next.session_key || previous.table_id === next.table_id && previous.session_key !== next.session_key)) {
    return { ...previous, player_name: next.player_name ?? previous.player_name };
  }
  return next;
}

export function createOrderRecovery({ storage, prefix, send, canSend, lock = async (_key, fn) => fn(), defer = fn => fn(), onConfirmed = () => {}, now = Date.now }) {
  const listeners = new Set(), pending = new Map(), volatile = new Map();
  let problem = "";
  const emit = () => listeners.forEach(fn => fn());
  const read = id => {
    if (volatile.has(id)) return volatile.get(id);
    const raw = storage.getItem(prefix + id);
    if (!raw) return null;
    const row = JSON.parse(raw);
    if (row.v !== 1 || row.id !== id || !Array.isArray(row.cart) || !row.target || !["draft", "queued", "sending", "retry", "review", "auth", "rejected", "done"].includes(row.status)) throw Error("Saved order data needs review; nothing was deleted or sent.");
    return row;
  };
  const list = () => {
    let keys;
    try { keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)); }
    catch (error) { if (volatile.size) return [...volatile.values()]; throw error; }
    const ids = [...new Set([...keys.filter(key => key?.startsWith(prefix)).map(key => key.slice(prefix.length)), ...volatile.keys()])];
    return ids.map(read).filter(Boolean).sort((a, b) => b.updated - a.updated);
  };
  const write = row => {
    const next = { ...row, v: 1, updated: now() }, bytes = JSON.stringify(next);
    if (bytes.length > 150000) throw Error("Order is too large to save safely.");
    storage.setItem(prefix + row.id, bytes);
    if (storage.getItem(prefix + row.id) !== bytes) throw Error("Browser did not save this order.");
    volatile.delete(row.id); if (!volatile.size) problem = "";
    if (row.status === "done") {
      try { for (const old of list().filter(item => item.status === "done").slice(20)) storage.removeItem(prefix + old.id); }
      catch { /* A completed receipt must not become an unconfirmed send due to housekeeping. */ }
    }
    if (row.status === "draft") defer(emit); else emit(); return next;
  };
  const saveDraft = row => {
    const next = { ...row, v: 1, status: "draft", request: null, result: null };
    try {
      const existing = read(row.id);
      if (frozenOrder(existing)) return existing;
      if (!storage.getItem(prefix + row.id) && list().filter(item => item.id !== row.id && item.status !== "done").length >= 50) throw Error("50 saved orders need review. Resolve an order before starting another draft.");
      return write(next);
    } catch (error) {
      volatile.set(row.id, next); problem = error.message; emit(); throw error;
    }
  };
  const remove = id => {
    const row = read(id);
    if (frozenOrder(row) && !["done", "rejected"].includes(row.status)) throw Error("This order may already be sent. Retry unchanged before clearing it.");
    storage.removeItem(prefix + id); volatile.delete(id); if (!volatile.size) problem = ""; emit();
  };
  const enqueue = (id, total) => {
    const row = read(id);
    if (!row?.cart.length) throw Error("No saved items to send.");
    if (frozenOrder(row)) return row;
    return write({ ...row, status: "queued", attempts: 0, nextAt: 0, message: "Waiting to send", request: {
      version: 1, key: row.id, target: clone(row.target), items: row.cart.map(({ item, qty, mrp, notes }) => ({ item, qty, mrp: mrp ?? null, ...(notes ? { notes } : {}) })),
      metadata: { ...(row.held ? { ticket_id: row.held.id, ticket_version: row.held.version } : {}), expected_total: total, submitted_at_ms: now() },
    } });
  };
  const attempt = (id, force = false) => {
    if (pending.has(id)) return pending.get(id);
    const task = lock(prefix + id, async () => {
      let row = read(id);
      if (!row?.request || ["done", "rejected"].includes(row.status) || !canSend()) return row;
      if (!force && (["review", "auth"].includes(row.status) || row.nextAt > now())) return row;
      if (!force && (now() - row.request.metadata.submitted_at_ms > 300000 || row.attempts >= 5)) return write({ ...row, status: "review", message: "Automatic retry paused. Review this saved order and retry unchanged." });
      row = write({ ...row, status: "sending", attempts: (row.attempts || 0) + 1, message: "Sending saved order" });
      try {
        const result = await send(clone(row.request));
        // Persist acknowledgement before the cart can clear or a new key can exist.
        const acknowledged = write({ ...row, status: "done", result, message: `Order #${result.ticket?.id?.slice(0, 8) || result.id || ""} confirmed` });
        try { onConfirmed(acknowledged); } catch { /* Output feedback cannot undo a saved receipt. */ }
        return acknowledged;
      } catch (error) {
        const status = error.response?.status;
        const keyConflict = status === 409 && /request ID was already used for different details/i.test(error.userMessage || error.message || "");
        const state = status === 401 ? "auth" : keyConflict ? "review" : status >= 400 && status < 500 && status !== 429 ? "rejected" : error.safeMutationBlocked || status === 429 ? "review" : "retry";
        return write({ ...row, status: state, nextAt: now() + [1000, 2000, 4000, 8000, 15000][Math.min(row.attempts - 1, 4)], message: error.userMessage || error.message || "Send unconfirmed. Retry this unchanged order." });
      }
    }).finally(() => pending.delete(id));
    pending.set(id, task); return task;
  };
  return { read, list, write, saveDraft, remove, enqueue, attempt, get problem() { return problem; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    notify: emit,
    async flush() { for (const row of list()) if (["queued", "sending", "retry"].includes(row.status)) await attempt(row.id); },
    revise(id) {
      const row = read(id);
      if (row?.status !== "rejected") throw Error("Resolve the original send before editing it.");
      return write({ ...row, status: "draft", request: null, result: null, message: "Review items and target before sending again." });
    },
  };
}
