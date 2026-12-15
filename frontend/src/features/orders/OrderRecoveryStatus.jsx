import { WifiOff, ArchiveRestore } from "lucide-react";
import { Button } from "../../components/ui/index.js";
import { useOrderRecovery } from "./orderRecoveryContext.js";
import { useLocation } from "react-router-dom";

export default function OrderRecoveryStatus() {
  const { entries, online, problem, openSaved, tab } = useOrderRecovery();
  const location = useLocation();
  const active = entries.filter(row => row.cart.length && row.status !== "done"), completed = entries.some(row => row.status === "done");
  const pending = active.filter(row => row.request).length;
  const review = active.filter(row => ["review", "rejected", "auth"].includes(row.status)).length;
  if (online && !active.length && !completed && !problem) return null;
  // The composer already owns its recovery status; do not move the menu on add.
  if (location.pathname === "/cafe-pos" && online && entries.length > 0 && entries.every(row => row.tab === tab && row.scope === "cafe")) return null;
  return <aside className="order-recovery-strip" aria-label="Saved order recovery" role="status">
    {!online ? <WifiOff size={18} /> : <ArchiveRestore size={18} />}<span>{problem ? `Local save needs attention: ${problem}` : review ? `${review} saved order${review === 1 ? " needs" : "s need"} review${!online ? " · offline" : ""}` : !online ? pending ? `Offline · ${pending} submitted order${pending === 1 ? "" : "s"} will sync when connected` : "Offline · orders stay on this device" : pending ? `${pending} saved order${pending === 1 ? "" : "s"} awaiting confirmation` : active.length ? `${active.length} draft${active.length === 1 ? "" : "s"} saved on this device` : "Saved order confirmed"}</span>
    <Button onClick={openSaved}>Saved orders</Button>
  </aside>;
}
