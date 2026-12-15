import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useOrderRecovery } from "./orderRecoveryContext.js";
import { draftTarget, frozenOrder, newOrderId } from "./orderRecovery.js";

export default function useOrderDraft(target, fixedTarget) {
  const recovery = useOrderRecovery(), { store, tab, entries } = recovery;
  const scope = fixedTarget ? `table:${target.table_id}:${target.session_key}` : "cafe";
  const [initial] = useState(() => {
    try {
      const requested = !fixedTarget && new URLSearchParams(location.search).get("draft");
      return requested ? store.read(requested) : store.list().find(row => row.tab === tab && row.scope === scope && (row.cart.length || row.mrp || row.request));
    } catch { return null; }
  });
  const [orderId, setOrderId] = useState(() => initial?.id || newOrderId());
  const id = useRef(orderId), serialized = useRef("");
  const [storageError, setStorageError] = useState("");
  const [editable, setEditable] = useState(false);
  const [editorMessage, setEditorMessage] = useState("Waiting for draft editor");
  const entry = entries.find(row => row.id === orderId);
  // Hold a browser-wide editor lease; other tabs can inspect/retry, never overwrite.
  useEffect(() => {
    let release, retry, stopped = false;
    if (!navigator.locks) { setEditable(true); return undefined; }
    const acquire = () => navigator.locks.request(`hsr:order-editor:${orderId}`, { ifAvailable: true }, async lock => {
      if (stopped) return;
      if (!lock) { setEditable(false); setEditorMessage("Open in another tab · read-only"); retry = setTimeout(acquire, 250); return; }
      const latest = store.read(orderId), content = row => JSON.stringify([row?.cart, row?.target, row?.held, row?.mrp]);
      if (initial?.id === orderId && latest && content(initial) !== content(latest)) {
        setEditable(false); setEditorMessage("Draft changed in another tab · reload before editing"); return;
      }
      setEditable(true);
      await new Promise(resolve => { release = resolve; });
    }).catch(() => { if (!stopped) { setEditable(false); setEditorMessage("Draft editor unavailable · read-only"); } });
    acquire();
    return () => { stopped = true; clearTimeout(retry); release?.(); };
  }, [orderId, initial, store]);
  function persist(data) {
    const existing = store.read(id.current);
    if (frozenOrder(existing)) return existing;
    if (!data.cart.length && !data.mrp) { if (existing) store.remove(id.current); return null; }
    return store.saveDraft({ ...(existing || { id: id.current, tab, scope }), ...data, target: draftTarget(existing?.target, data.target, fixedTarget) });
  }
  function next() {
    store.remove(id.current); id.current = newOrderId(); setOrderId(id.current); serialized.current = "";
  }
  return { ...recovery, id, orderId, initial, entry, persist, next, storageError, setStorageError, serialized, editable, editorMessage,
    retrySave() { serialized.current = ""; setStorageError(""); },
  };
}

export function usePersistedOrder(draft, data) {
  const json = JSON.stringify(data);
  useLayoutEffect(() => {
    if (!draft.editable || draft.serialized.current === json) return;
    draft.serialized.current = json;
    try { draft.persist(JSON.parse(json)); draft.setStorageError(""); }
    catch (error) { draft.setStorageError(`Not saved on this device. Keep this page open. ${error.message}`); }
  });
  useEffect(() => {
    if (!draft.storageError || !data.cart.length) return undefined;
    const warn = event => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, [draft.storageError, data.cart.length]);
}
