import { useEffect, useState } from "react";
import { Button, Drawer, EmptyState, MetricCard, SkeletonBlock, Table } from "../../components/ui/index.js";
import { getShiftHistory } from "../../api/index.js";
import RetryNotice from "../../components/RetryNotice.jsx";
import Pagination from "../../components/ui/Pagination.jsx";
import { formatCurrency } from "../../utils/format.js";
import { useAnalyticsRange } from "./rangeContext.js";

export default function ShiftsReport({ onNavigate }) {
  const range = useAnalyticsRange();
  const [rows, setRows] = useState([]), [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const safePage = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const visibleRows = rows.slice((safePage - 1) * pageSize, safePage * pageSize);
  useEffect(() => {
    let active = true;
    setLoading(true); setError("");
    getShiftHistory(range?.params).then(({ data }) => { if (active) setRows(Array.isArray(data) ? data : []); })
      .catch(e => { if (active) setError(e.userMessage || "Closed shifts could not load."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [range?.params, retry]);
  if (loading) return <SkeletonBlock rows={6} label="Loading closed shifts" />;
  if (error) return <RetryNotice message={error} onRetry={() => setRetry(value => value + 1)} />;
  return <section aria-label="Shift reports">
    <div className="section-header"><h2>Closed shifts</h2><Button icon="ti-clipboard-check" onClick={() => onNavigate("closing")}>Open shift close</Button></div>
    {rows.length ? <><div className="op2-metric-grid"><MetricCard label="Closed shifts" value={rows.length} /><MetricCard label="Recorded variance" value={formatCurrency(rows.reduce((sum, row) => sum + row.variance, 0))} /></div>
      <div className="ui-table-wrap"><Table><thead><tr>{["Business date", "Closed by", "Expected cash", "Counted cash", "Variance", "Report"].map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{visibleRows.map(row => <tr key={row.id}><td>{row.business_date}</td><td>{row.closed_by}</td><td>{formatCurrency(row.expected_cash)}</td><td>{formatCurrency(row.counted_cash)}</td><td>{formatCurrency(row.variance)}</td><td><Button icon="ti-receipt" onClick={() => setSelected(row)} aria-label={`View shift ${row.business_date}`}>View report</Button></td></tr>)}</tbody></Table></div>
      <Pagination total={rows.length} page={safePage} pageSize={pageSize} onPageChange={setPage} label="Closed shifts" />
    </> : <EmptyState icon="ti-clipboard-check" title="No closed shifts in this period" description="Completed closing snapshots appear here after shift close." secondaryAction={false} action={<Button icon="ti-clipboard-check" onClick={() => onNavigate("closing")}>Open shift close</Button>} />}
    <Drawer portal open={!!selected} onClose={() => setSelected(null)} title={selected ? `Shift ${selected.business_date}` : "Shift report"}>
      {selected && <><p>{selected.closed_at} · {selected.closed_by}</p><div className="op2-metric-grid"><MetricCard label="Recorded table revenue" value={selected.snapshot.total_revenue == null ? "—" : formatCurrency(selected.snapshot.total_revenue)} /><MetricCard label="Sessions" value={selected.snapshot.total_sessions ?? "—"} /><MetricCard label="Opening float" value={formatCurrency(selected.opened_float)} /><MetricCard label="Variance" value={formatCurrency(selected.variance)} /></div><Table><thead><tr><th>Payment</th><th>Recorded amount</th></tr></thead><tbody>{Object.entries(selected.payment_breakdown).map(([method, amount]) => <tr key={method}><td>{method}</td><td>{formatCurrency(amount)}</td></tr>)}</tbody></Table>{selected.notes && <p>{selected.notes}</p>}<Button icon="ti-printer" onClick={() => window.print()}>Print report</Button></>}
    </Drawer>
  </section>;
}
