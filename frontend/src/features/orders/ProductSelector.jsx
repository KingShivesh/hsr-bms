import { useCallback, useEffect, useState } from "react";
import { Select } from "../../components/ui/index.js";
import { getMenu, getFoodStats } from "../../api/index.js";
import FastOrderComposer from "./FastOrderComposer.jsx";

export default function ProductSelector({ tableId, sessionKey, players = [], onAdded, onOptimistic, onSavingChange }) {
  const [menu, setMenu] = useState({}), [popular, setPopular] = useState([]), [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [player, setPlayer] = useState("");
  const load = useCallback(async () => {
    try {
      const response = await getMenu();
      if (!response.data || typeof response.data !== "object" || Array.isArray(response.data)) throw Error("Menu unavailable");
      setMenu(response.data); setError("");
    } catch (err) { setError(err.userMessage || "Menu could not load. Refresh before ordering."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    load(); getFoodStats().then(response => setPopular(Array.isArray(response.data) ? response.data : [])).catch(() => {});
    const timer = setInterval(() => { if (!document.hidden) load(); }, 15000);
    return () => clearInterval(timer);
  }, [load]);
  return <FastOrderComposer menu={menu} popular={popular} loading={loading} menuError={error} onRefresh={load}
    target={{ target: "table", table_id: tableId, session_key: sessionKey, player_name: player }} fixedTarget
    targetControls={players.length > 0 ? <label className="lf-field"><span>Player</span><Select aria-label="Order player" value={player} onChange={event => setPlayer(event.target.value)}><option value="">Session tab</option>{players.map(name => <option key={name}>{name}</option>)}</Select></label> : null}
    onSent={onAdded} onOptimistic={onOptimistic} onBusy={onSavingChange} />;
}
