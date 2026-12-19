import { useEffect, useRef } from "react";
import { Button } from "./ui/index.js";
import { groupForPage, visibleItems } from "../navigation.js";

export default function WorkspaceNav({ page, role, onNavigate }) {
  const group = groupForPage(page);
  const root = useRef(null);
  useEffect(() => {
    root.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [page]);
  if (!group) return null;
  return <nav className="workspace-nav" aria-label={`${group.label} sections`} ref={root}>
    {visibleItems(group, role).map(item => <Button native key={item.page}
      aria-current={(page === item.page || page === "food-history" && item.page === "food-stats") ? "page" : undefined}
      className={`workspace-nav-item ${(page === item.page || page === "food-history" && item.page === "food-stats") ? "active" : ""}`}
      onClick={() => onNavigate(item.page)}>{item.label}</Button>)}
    {page === "tables" && <Button native className="workspace-nav-item active" aria-current="page" onClick={() => onNavigate("tables")}>Table controls</Button>}
  </nav>;
}
