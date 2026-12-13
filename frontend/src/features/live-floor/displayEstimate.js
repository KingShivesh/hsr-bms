export function sessionDisplay(session, tick = 0) {
  if (!session) return { elapsedSeconds: 0, total: 0, play: 0, peak: 0, tax: 0, stale: false };
  const advance = session.paused ? 0 : Math.max(0, Number(tick) || 0);
  const elapsedSeconds = Math.max(0, Number(session.elapsed_seconds || 0) + advance);
  const elapsedMs = Number(session.elapsed_ms_current ?? Number(session.elapsed_seconds || 0) * 1000) + advance * 1000;
  const projection = session.display_projection;
  const stale = !!projection && advance * 1000 > projection.valid_for_ms;
  let values = { total: Number(session.running_total || 0), play: Number(session.play_estimate || 0),
    peak_surcharge: Number(session.peak_estimate || 0), gst_amt: Number(session.tax_estimate || 0) };
  if (!session.paused && !session.pending && session.tariff_mode !== "frame" && session.tariff_mode !== "package") {
    const limit = Math.min(elapsedMs, Number(session.elapsed_ms_current ?? Number(session.elapsed_seconds || 0) * 1000) + Number(projection?.valid_for_ms || 0));
    for (const point of projection?.points || []) {
      if (Number.isFinite(point.after_elapsed_ms) && limit > point.after_elapsed_ms) values = point;
    }
  }
  return { elapsedSeconds, total: values.total, play: values.play, peak: values.peak_surcharge, tax: values.gst_amt, stale };
}
