import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button, Input, Select } from "../../components/ui/index.js";
import { AnalyticsRangeContext } from "./rangeContext.js";
import { businessDateISO, RANGE_OPTIONS, resolveAnalyticsRange } from "./rangeModel.js";
import "./analytics.css";

export default function AnalyticsFrame({ enabled, children }) {
  return enabled ? <AnalyticsDates>{children}</AnalyticsDates> : children;
}

function AnalyticsDates({ children }) {
  const [search, setSearch] = useSearchParams();
  const searchText = search.toString();
  const [businessDay, setBusinessDay] = useState(() => businessDateISO());
  useEffect(() => { const timer = setInterval(() => setBusinessDay(businessDateISO()), 30000); return () => clearInterval(timer); }, []);
  const range = useMemo(() => resolveAnalyticsRange(searchText, Date.parse(`${businessDay}T12:00:00+05:30`)), [searchText, businessDay]);
  const [draft, setDraft] = useState(null);
  const form = draft || range;
  const proposed = resolveAnalyticsRange(new URLSearchParams({ period: form.kind, from: form.from, to: form.to }));
  function changeDate(key, value) {
    setDraft(current => ({ ...(current || range), kind: "custom", [key]: value }));
  }
  function commit(kind, from = "", to = "") {
    setSearch(current => {
      const next = new URLSearchParams(current);
      next.set("period", kind); next.delete("from"); next.delete("to");
      if (kind === "custom") { next.set("from", from); next.set("to", to); }
      return next;
    });
    setDraft(null);
  }
  return <AnalyticsRangeContext.Provider value={range}>
    <form className="analytics-range" aria-label="Shared Analytics dates" onSubmit={event => { event.preventDefault(); if (proposed.valid) commit(form.kind, form.from, form.to); }}>
      <label>Period<Select aria-label="Analytics period" value={form.kind} onChange={event => event.target.value === "custom" ? setDraft({ ...range, kind: "custom" }) : commit(event.target.value)}>{RANGE_OPTIONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</Select></label>
      {form.kind === "custom" && <><label>From<Input type="date" aria-label="Analytics from date" value={form.from} onInput={event => changeDate("from", event.currentTarget.value)} onChange={event => changeDate("from", event.target.value)} /></label><label>To<Input type="date" aria-label="Analytics to date" value={form.to} onInput={event => changeDate("to", event.currentTarget.value)} onChange={event => changeDate("to", event.target.value)} /></label><Button type="submit" icon="ti-check" disabled={!proposed.valid}>Apply dates</Button></>}
      <span className="analytics-date-context">{range.valid ? range.label : "Choose a valid range"} · 3 AM IST cutoff</span>
      {(!proposed.valid || !range.valid) && <span role="alert">Choose both dates, with From no later than To.</span>}
    </form>
    {range.valid && <div key={range.key} className="analytics-content">{children}</div>}
  </AnalyticsRangeContext.Provider>;
}
