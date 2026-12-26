import { Button as HsrButton, Input as HsrInput, Select as HsrSelect, Textarea as HsrTextarea, EmptyState, Button, Modal } from "../../components/ui/index.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCachedState, hasCachedState } from "../../hooks/useCachedState.js";
import {
  cancelBooking,
  createBooking,
  getBookings,
  restoreBooking,
  startSession,
} from "../../api/index.js";
import RetryNotice from "../../components/RetryNotice.jsx";
import { useToast } from "../../components/toastContext.js";
import { HSR_TABLES, getTableRate } from "../../config/hsrTables.js";
import { seatingTargets } from "../live-floor/seating.js";
import { useRealtimeSubscription } from "../../realtime/useRealtimeSubscription.js";
import { useSearchParams } from "react-router-dom";
import { formatDateTime } from "../../utils/format.js";

function isoLocalNowPlus(minutes = 30) {
  const date = new Date(Date.now() + minutes * 60 * 1000);
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function shortDate(value) {
  return formatDateTime(value);
}

function asArray(value) {
  const rows = [value, value?.items, value?.data, value?.bookings].find(Array.isArray) || [];
  return rows.filter(row => row && typeof row === "object");
}

function defaultForm() {
  return {
    customer_name: "",
    phone: "",
    table_id: "ANY",
    table_type: "ANY",
    booking_time: isoLocalNowPlus(30),
    duration_mins: 60,
    notes: "",
  };
}

function BookingSkeleton() {
  return (
    <div className="page-skeleton compact" role="status" aria-live="polite" aria-label="Loading bookings">
      <div className="page-skeleton-status">
        <span>Loading bookings...</span>
      </div>
      <div className="skeleton-grid">
        <div className="skeleton-card" />
        <div className="skeleton-card" />
        <div className="skeleton-card" />
      </div>
      <div className="skeleton-panel" />
    </div>
  );
}

function BookingModal({ form, setForm, saving, onClose, onSubmit, error, readOnly }) {
  return (
    <Modal open portal title="Reserve a table" onClose={onClose} closeDisabled={saving}
      dismissOnBackdrop={!form.customer_name.trim() && !form.phone.trim() && !form.notes.trim()}
      footer={<>
        <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button variant="primary" type="submit" form="create-booking-form" icon="ti-calendar-plus" loading={saving} disabled={readOnly}>Create booking</Button>
      </>}
    >
      <form id="create-booking-form" className="op2-modal-body" onSubmit={onSubmit} aria-busy={saving || undefined}>
        {readOnly && <p role="status">Refresh bookings before saving. Your form entries are kept.</p>}
        <label className="lf-field">
          <span>Customer name</span>
          <HsrInput
            required
            disabled={saving}
            value={form.customer_name}
            onChange={(event) => setForm((prev) => ({ ...prev, customer_name: event.target.value }))}
            placeholder="Walk-in or regular customer"
          />
        </label>

        <label className="lf-field">
          <span>Phone</span>
          <HsrInput
            disabled={saving}
            value={form.phone}
            onChange={(event) => setForm((prev) => ({ ...prev, phone: event.target.value }))}
            placeholder="Optional"
          />
        </label>

        <div className="op2-form-grid">
          <label className="lf-field">
            <span>Table</span>
            <HsrSelect
              disabled={saving}
              value={form.table_id}
              onChange={(event) => {
                const table = HSR_TABLES.find((row) => row.id.toUpperCase() === event.target.value);
                setForm((prev) => ({
                  ...prev,
                  table_id: event.target.value,
                  table_type: table?.type || prev.table_type,
                }));
              }}
            >
              <option value="ANY">Any table</option>
              {HSR_TABLES.map((table) => (
                <option value={table.id.toUpperCase()} key={table.id}>
                  T{table.num} · {table.label}
                </option>
              ))}
            </HsrSelect>
          </label>
          <label className="lf-field">
            <span>Table type</span>
            <HsrSelect
              disabled={saving}
              value={form.table_type}
              onChange={(event) => setForm((prev) => ({ ...prev, table_type: event.target.value }))}
            >
              <option value="ANY">Any</option>
              <option value="SNOOKER">Snooker</option>
              <option value="POOL">Pool</option>
            </HsrSelect>
          </label>
        </div>

        <div className="op2-form-grid">
          <label className="lf-field">
            <span>Date and time</span>
            <HsrInput
              required
              disabled={saving}
              type="datetime-local"
              value={form.booking_time}
              onChange={(event) => setForm((prev) => ({ ...prev, booking_time: event.target.value }))}
            />
          </label>
          <label className="lf-field">
            <span>Duration</span>
            <HsrInput
              type="number"
              disabled={saving}
              min="30"
              step="15"
              value={form.duration_mins}
              onChange={(event) => setForm((prev) => ({ ...prev, duration_mins: Number(event.target.value) || 60 }))}
            />
          </label>
        </div>

        <label className="lf-field">
          <span>Notes</span>
          <HsrTextarea
            disabled={saving}
            value={form.notes}
            onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))}
            placeholder="Advance paid, preferred table, reminder note"
          />
        </label>

        {error && <p role="alert" className="ui-field-error">{error}</p>}
      </form>
    </Modal>
  );
}

export default function BookingsPage({ tables = [], onFloorChanged, onInspectTable, floorReadOnly = false }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { showToast } = useToast();
  const [bookings, setBookings] = useCachedState("bookings", []);
  const [loading, setLoading] = useState(() => !hasCachedState("bookings"));
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [verified, setVerified] = useState(false);
  const [lastSuccessAt, setLastSuccessAt] = useCachedState("bookings:lastSuccessAt", null);
  const readVersion = useRef(0);
  const [filter, setFilter] = useState("booked");
  const [query, setQuery] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(defaultForm);
  const [busy, setBusy] = useState("");
  const [formError, setFormError] = useState("");
  const bookingRefreshTimerRef = useRef(null);

  const loadBookings = useCallback(async ({ showLoading = false } = {}) => {
    const version = ++readVersion.current;
    if (showLoading && !hasCachedState("bookings")) setLoading(true);
    setRefreshing(true);
    try {
      const bookingRes = await getBookings();
      if (version !== readVersion.current) return;
      setBookings(asArray(bookingRes.data));
      setLastSuccessAt(Date.now());
      setError("");
      setVerified(true);
    } catch (err) {
      if (version !== readVersion.current) return;
      setError(err.userMessage || "Bookings could not load.");
      setVerified(false);
    } finally {
      if (version === readVersion.current) { setLoading(false); setRefreshing(false); }
    }
  }, [setBookings, setLastSuccessAt]);

  useEffect(() => {
    loadBookings({ showLoading: true });
  }, [loadBookings]);

  const scheduleBookingRefresh = useCallback(() => {
    window.clearTimeout(bookingRefreshTimerRef.current);
    bookingRefreshTimerRef.current = window.setTimeout(loadBookings, 150);
  }, [loadBookings]);

  const realtimeState = useRealtimeSubscription({
    topics: ["reservations"],
    onEvent: (event) => {
      if (event.type === "reservation.changed" || event.type === "system.sync_required") {
        scheduleBookingRefresh();
      }
    },
    onFallbackPoll: loadBookings,
    fallbackPollMs: 15000,
  });

  useEffect(() => {
    if (realtimeState !== "connected") return undefined;
    const safetyPoll = window.setInterval(loadBookings, 60000);
    return () => window.clearInterval(safetyPoll);
  }, [loadBookings, realtimeState]);

  useEffect(() => () => { window.clearTimeout(bookingRefreshTimerRef.current); readVersion.current++; }, []);

  useEffect(() => {
    if (searchParams.get("action") !== "new") return;
    setShowModal(true);
    setSearchParams(current => { const next = new URLSearchParams(current); next.delete("action"); return next; }, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    function handleNewBookingRequest() {
      setShowModal(true);
    }
    window.addEventListener("bookings:new", handleNewBookingRequest);
    return () => window.removeEventListener("bookings:new", handleNewBookingRequest);
  }, []);

  const visibleBookings = useMemo(() => {
    const cleanQuery = query.trim().toLowerCase();
    return bookings
      .filter((booking) => filter === "all" || booking.status === filter)
      .filter((booking) => {
        if (!cleanQuery) return true;
        return [booking.customer_name, booking.phone, booking.table_id, booking.table_type]
          .some((value) => String(value || "").toLowerCase().includes(cleanQuery));
      })
      .sort((a, b) => new Date(a.booking_time).getTime() - new Date(b.booking_time).getTime());
  }, [bookings, filter, query]);

  function targetForBooking(booking) {
    if (!verified || floorReadOnly || booking.status !== "booked" || booking.pending) return null;
    return seatingTargets(tables, { ...booking, booking_id: booking.id })[0] || null;
  }

  async function submitBooking(event) {
    event.preventDefault();
    if (!verified) { setFormError("Refresh bookings before creating a booking."); return; }
    setBusy("create");
    setFormError("");
    const pendingId = `pending-${crypto.randomUUID()}`;
    setBookings(current => [...current, { ...form, id: pendingId, status: "booked", pending: true }]);
    try {
      await createBooking(form);
      showToast("Booking created", "success");
      setForm(defaultForm());
      setShowModal(false);
      await loadBookings();
      await onFloorChanged?.();
    } catch (err) {
      setBookings(current => current.filter(row => row.id !== pendingId));
      setFormError(err.userMessage || "Could not create booking");
      showToast(err.userMessage || "Could not create booking", "error");
    } finally {
      setBusy("");
    }
  }

  async function cancelExistingBooking(booking) {
    if (!verified) return;
    setBusy(`cancel-${booking.id}`);
    setBookings(current => current.map(row => row.id === booking.id ? { ...row, status: "cancelled", pending: true } : row));
    try {
      await cancelBooking(booking.id);
      showToast(`${booking.customer_name} booking cancelled`, "success", {
        actionLabel: "Undo",
        duration: 5000,
        onAction: async () => {
          // Undo restores the known cancellation; it does not infer new availability.
          try {
            setBusy(`undo-cancel-${booking.id}`);
            await restoreBooking(booking.id);
            showToast("Booking restored", "success");
            await loadBookings();
            await onFloorChanged?.();
          } catch (err) {
            showToast(err.response?.data?.detail || err.userMessage || "Could not restore booking", "error");
          } finally {
            setBusy("");
          }
        },
      });
      await loadBookings();
      await onFloorChanged?.();
    } catch (err) {
      setBookings(current => current.map(row => row.id === booking.id ? booking : row));
      showToast(err.response?.data?.detail || "Could not cancel booking", "error");
    } finally {
      setBusy("");
    }
  }

  async function checkInBooking(booking) {
    const target = targetForBooking(booking);
    if (!target) {
      showToast("No available matching table for this booking.", "error");
      return;
    }
    setBusy(`checkin-${booking.id}`);
    try {
      await startSession(
        target.table.id,
        booking.customer_name,
        target.state?.rate || getTableRate(target.table),
        false,
        "",
        "single",
        [booking.customer_name],
        { player_type: "booking", booking_id: booking.id },
      );
      showToast(`${booking.customer_name} checked in to T${target.table.num}`, "success");
      await loadBookings();
      await onFloorChanged?.();
      onInspectTable?.(target.table.id);
    } catch (err) {
      showToast(err.response?.data?.detail || err.userMessage || "Could not check in booking", "error");
    } finally {
      setBusy("");
    }
  }

  if (loading && !error && !bookings.length) return <div data-realtime-state={realtimeState}><BookingSkeleton /></div>;

  return (
    <section className="op2-page floor-bookings" data-realtime-state={realtimeState} aria-label="Booking desk">
      {error && <RetryNotice message="Bookings unavailable" detail={`${error} ${lastSuccessAt ? `Last successful update: ${formatDateTime(lastSuccessAt)}. ` : ""}Any saved bookings below are read-only until a refresh succeeds.`} retrying={refreshing} onRetry={() => loadBookings()} />}
      {!verified && !error && <p role="status">Checking bookings. Saved rows are read-only until confirmed.</p>}
      {floorReadOnly && <p role="status">Table status needs refresh before check-in.</p>}

      <Button icon="ti-calendar-plus" disabled={!verified} onClick={() => setShowModal(true)}>New booking</Button>
      <section className="floor-booking-register" aria-label="Booking list">
        <div className="op2-panel-head">
          <div className="op2-controls">
            <HsrInput value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search booking..." aria-label="Search bookings" />
            {["booked", "missed", "all"].map((status) => (
              <HsrButton native type="button" key={status} aria-pressed={filter === status} className={filter === status ? "active" : ""} onClick={() => setFilter(status)}>
                {status}
              </HsrButton>
            ))}
          </div>
        </div>

        {visibleBookings.length ? (
          <div className="op2-register-list">
            {visibleBookings.map((booking) => {
              const target = targetForBooking(booking);
              return (
                <article key={booking.id} className="op2-register-row">
                  <div>
                    <strong>{booking.customer_name}{booking.pending ? " · Saving…" : ""}</strong>
                    <span>{booking.phone || "No phone"} · {booking.table_id || "ANY"} · {booking.duration_mins || 60} min</span>
                    {booking.status === "booked" && <small>{!verified || floorReadOnly ? "Availability unconfirmed" : target ? `Can seat at T${target.table.num} now` : "No matching free table right now"}</small>}
                  </div>
                  <time dateTime={booking.booking_time}>{shortDate(booking.booking_time)}</time>
                  <em data-status={booking.status}>{booking.status}</em>
                  <div className="op2-row-actions">
                    <HsrButton native
                      type="button"
                      className="lf-primary-button"
                      disabled={!!busy || !target}
                      onClick={() => checkInBooking(booking)}
                    >
                      {busy === `checkin-${booking.id}` ? "Checking in..." : target ? `Check in T${target.table.num}` : "No table"}
                    </HsrButton>
                    <HsrButton native
                      type="button"
                      className="lf-danger-button"
                      disabled={!verified || !!busy || booking.pending || booking.status !== "booked"}
                      onClick={() => cancelExistingBooking(booking)}
                    >
                      {busy === `cancel-${booking.id}` ? "Cancelling..." : "Cancel Booking"}
                    </HsrButton>
                  </div>
                </article>
              );
            })}
          </div>
        ) : !verified ? (
          <p role="status">{error ? "The booking list could not be confirmed. This does not mean there are no bookings." : "Checking the booking list..."}</p>
        ) : (
          <EmptyState
            icon={query.trim() ? "ti-search" : "ti-calendar-check"}
            title={query.trim() ? "No bookings match your search" : filter === "missed" ? "No missed bookings" : bookings.length ? "No bookings in this view" : "Make room for your next booking"}
            description={query.trim() ? "Try another name or phone number, or clear your search." : filter === "missed" ? "Bookings marked as missed will appear here for review." : bookings.length ? "Your register has bookings under another status." : "Reserve a table to keep upcoming guests and arrival times together."}
            action={query.trim() ? (
              <Button icon="ti-x" onClick={() => setQuery("")}>Clear search</Button>
            ) : filter === "missed" || bookings.length ? (
              <Button icon="ti-layout-list" onClick={() => setFilter("all")}>Show all bookings</Button>
            ) : (
              <Button icon="ti-calendar-plus" onClick={() => setShowModal(true)}>New Booking</Button>
            )}
          />
        )}
      </section>

      {showModal && (
        <BookingModal
          readOnly={!verified}
          error={formError}
          form={form}
          setForm={setForm}
          saving={busy === "create"}
          onClose={() => setShowModal(false)}
          onSubmit={submitBooking}
        />
      )}
    </section>
  );
}
