import { useEffect, useState } from "react";
import { Button, Input, Select, Table, EmptyState, SkeletonBlock } from "../../components/ui/index.js";
import RetryNotice from "../../components/RetryNotice.jsx";
import { getSessionEdits } from "../../api/index.js";
import { formatCurrency, formatDateTime } from "../../utils/format.js";
import Pagination from "../../components/ui/Pagination.jsx";
import { useAnalyticsRange } from "../analytics/rangeContext.js";

const EMPTY_FILTERS = { from_date: "", to_date: "", staff: "", reason: "", category: "" };

function numberOrZero(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function editDate(row) {
  const ts = Number(row.ts);
  return Number.isFinite(ts) && ts > 0 ? formatDateTime(ts) : row.date || "-";
}

export default function SessionEditsReport() {
  const range = useAnalyticsRange();
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [page, setPage] = useState(1);
  useEffect(() => {
    let active = true;
    setLoading(true); setError("");
    getSessionEdits({ ...filters, ...range?.params }).then(({ data }) => { if (active) setRows(Array.isArray(data) ? data.filter(Boolean) : []); })
      .catch(err => { if (active) setError(err.userMessage || "Session edits could not load."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [filters, retry, range?.params]);
  async function exportRows() {
    setExporting(true);
    try {
      const { data } = await getSessionEdits({ ...filters, ...range?.params, export: true });
      const url = URL.createObjectURL(new Blob([data], { type: "text/csv" }));
      const link = document.createElement("a"); link.href = url; link.download = "session-edits.csv"; link.click(); URL.revokeObjectURL(url);
    } catch (err) { setError(err.userMessage || "Export failed."); }
    finally { setExporting(false); }
  }
  function update(key, value) { setFilters(current => ({ ...current, [key]: value })); setPage(1); }
  const pageSize = 25;
  const safePage = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const visibleRows = rows.slice((safePage - 1) * pageSize, safePage * pageSize);
  return <section className="session-edits-report">
    <div className="section-header"><h3>Session Edits</h3><Button variant="secondary" icon="ti-download" loading={exporting} disabled={loading || !!error} onClick={exportRows}>Export CSV</Button></div>
    <div className="session-edit-filters">
      {!range && <><label>From<Input type="date" value={filters.from_date} onChange={event => update("from_date", event.target.value)} /></label>
      <label>To<Input type="date" value={filters.to_date} onChange={event => update("to_date", event.target.value)} /></label></>}
      <label>Staff<Input value={filters.staff} onChange={event => update("staff", event.target.value)} /></label>
      <label>Category<Select value={filters.category} onChange={event => update("category", event.target.value)}><option value="">All</option><option value="correction">Correction</option><option value="adjustment">Adjustment</option></Select></label>
      <label>Reason<Select value={filters.reason} onChange={event => update("reason", event.target.value)}><option value="">All</option>{[["staff_forgot_to_start", "Forgot to start"], ["staff_started_too_early", "Started too early"], ["pause_not_logged", "Pause not logged"], ["customer_dispute", "Customer dispute"], ["promotional", "Promotional / VIP"], ["other", "Other"]].map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Select></label>
    </div>
    {loading ? <SkeletonBlock rows={5} label="Loading session edits" /> : error ? <RetryNotice message={error} onRetry={() => setRetry(value => value + 1)} /> : rows.length ? <>
      <div className="ui-table-wrap"><Table>
        <thead><tr>{["Date", "Table", "Staff", "Original", "Edited", "Reason", "Category", "Notes", "Δ Amount"].map(label => <th key={label} data-type={["Original", "Edited", "Δ Amount"].includes(label) ? "number" : undefined}>{label}</th>)}</tr></thead>
        <tbody>{visibleRows.map(row => <tr key={row.id}>
          <td>{editDate(row)}{row.late_edit ? " · Late Edit" : ""}</td>
          <td>{row.table || "—"}</td><td>{row.staff || "—"}</td>
          <td data-type="number">{numberOrZero(row.original_duration)}m</td>
          <td data-type="number">{numberOrZero(row.new_duration)}m</td>
          <td>{row.reason_label || "—"}</td><td>{row.category || "—"}</td>
          <td>{row.notes || "—"}</td><td data-type="number">{formatCurrency(row.delta)}</td>
        </tr>)}</tbody>
      </Table></div>
      <Pagination total={rows.length} page={safePage} pageSize={pageSize} onPageChange={setPage} label="Session edits" />
    </> : <EmptyState title="No session edits" description="No recorded corrections or adjustments match these filters." icon="ti-clock" secondaryAction={false} action={Object.values(filters).some(Boolean) ? <Button variant="secondary" icon="ti-filter-off" onClick={() => { setFilters(EMPTY_FILTERS); setPage(1); }}>Clear filters</Button> : <Button variant="secondary" icon="ti-refresh" onClick={() => setRetry(value => value + 1)}>Refresh</Button>} />}
  </section>;
}
