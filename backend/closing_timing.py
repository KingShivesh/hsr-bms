"""Value-free diagnostics for the two read-only Closing requests only."""
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from functools import wraps
import json
import logging
import os
from threading import Lock
from time import perf_counter
from uuid import UUID, uuid4

from sqlalchemy import event


logger = logging.getLogger("hsr-bms.closing-timing")
_current = ContextVar("closing_timing", default=None)
_phase = ContextVar("closing_timing_phase", default="framework")
_span = ContextVar("closing_timing_span", default=None)
_acquisition = ContextVar("closing_timing_acquisition", default=None)
_routes = {"/reports/closing-report": "report", "/reports/closing-insights": "insights"}
_phases = frozenset({
    "framework", "authentication", "auth_cleanup", "db_cleanup", "transaction_setup",
    "venue_lock", "handler", "snapshot", "day_receipts", "reconciliation",
    "receipt_ledgers", "receipt_metadata", "global_credit", "members",
    "orphan_checks", "undated_checks", "audit", "open_floor", "frames",
    "insights_reads",
})


def _safe(function):
    @wraps(function)
    def guarded(*args, **kwargs):
        try:
            return function(*args, **kwargs)
        except Exception:
            # Observability must not change the financial request's outcome.
            return None
    return guarded


@dataclass
class Timing:
    route: str
    started: float = field(default_factory=perf_counter)
    trace_id: str = field(default_factory=lambda: str(uuid4()))
    lock: Lock = field(default_factory=Lock)
    phases: dict = field(default_factory=dict)
    cursors: dict = field(default_factory=dict)
    acquisitions: dict = field(default_factory=dict)
    connection_ms: float = 0
    connection_count: int = 0
    acquisition_failures: int = 0
    handler_finished: float | None = None

    @_safe
    def add_phase(self, name, elapsed, own):
        with self.lock:
            entry = self.phases.setdefault(name, {"calls": 0, "ms": 0, "self_ms": 0})
            entry["calls"] += 1
            entry["ms"] += elapsed * 1000
            entry["self_ms"] += own * 1000

    @_safe
    def add_cursor(self, name, elapsed, failed):
        with self.lock:
            entry = self.cursors.setdefault(name, {"calls": 0, "errors": 0, "ms": 0})
            entry["calls"] += 1
            entry["errors"] += int(failed)
            entry["ms"] += elapsed * 1000

    @_safe
    def finish_acquisition(self, session_id, failed=False):
        with self.lock:
            started = self.acquisitions.pop(session_id, None)
            if started is not None:
                self.connection_ms += (perf_counter() - started) * 1000
                self.connection_count += 1
                self.acquisition_failures += int(failed)

    def payload(self, status, request_id, response_ready):
        with self.lock:
            phases = {name: {**entry, "ms": round(entry["ms"], 3),
                "self_ms": round(entry["self_ms"], 3),
                "self_non_cursor_ms": round(max(0, entry["self_ms"] - self.cursors.get(name, {}).get("ms", 0)), 3)}
                for name, entry in sorted(self.phases.items())}
            cursors = {name: {**entry, "ms": round(entry["ms"], 3)}
                for name, entry in sorted(self.cursors.items())}
            return {
                "event": "closing_timing", "version": 1, "trace_id": self.trace_id,
                "request_id": request_id, "route": self.route, "status": status,
                "total_ms": round((perf_counter() - self.started) * 1000, 3),
                "response_ready_ms": round((response_ready - self.started) * 1000, 3) if response_ready else None,
                "after_handler_to_response_ms": round(max(0, response_ready - self.handler_finished) * 1000, 3)
                    if response_ready and self.handler_finished else None,
                "connection_acquire_upper_ms": round(self.connection_ms, 3),
                "connection_attempts": self.connection_count,
                "connection_failures": self.acquisition_failures,
                "cursor_calls": sum(entry["calls"] for entry in cursors.values()),
                "cursor_errors": sum(entry["errors"] for entry in cursors.values()),
                "cursor_ms": round(sum(entry["ms"] for entry in cursors.values()), 3),
                "phases": phases, "cursors": cursors,
            }


@contextmanager
def timing_phase(name):
    timing = _current.get()
    if timing is None or name not in _phases:
        yield
        return
    token = _phase.set(name)
    parent = _span.get()
    frame = {"children": 0}
    span_token = _span.set(frame)
    started = perf_counter()
    try:
        yield
    finally:
        elapsed = perf_counter() - started
        timing.add_phase(name, elapsed, max(0, elapsed - frame["children"]))
        if parent is not None:
            parent["children"] += elapsed
        if name == "handler":
            timing.handler_finished = perf_counter()
        _phase.reset(token)
        _span.reset(span_token)


def timed_phase(name):
    def decorate(function):
        @wraps(function)
        def measured(*args, **kwargs):
            with timing_phase(name):
                return function(*args, **kwargs)
        return measured
    return decorate


@_safe
def _emit(timing, status, request_id, response_ready):
    logger.info("closing_timing %s", json.dumps(timing.payload(status, request_id, response_ready), separators=(",", ":")))


class ClosingTimingMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        route = _routes.get(scope.get("path"))
        if (scope["type"] != "http" or scope.get("method") != "GET" or route is None
                or os.getenv("HSR_CLOSING_TIMING", "1") != "1"):
            return await self.app(scope, receive, send)
        timing = Timing(route)
        token = _current.set(timing)
        status, request_id, response_ready = 500, None, None

        async def observed_send(message):
            nonlocal status, request_id, response_ready
            if message["type"] == "http.response.start":
                status = message["status"]
                response_ready = perf_counter()
                for name, value in message.get("headers", []):
                    if name.lower() == b"x-request-id":
                        try:
                            request_id = str(UUID(value.decode("ascii")))
                        except (ValueError, UnicodeError):
                            pass
            await send(message)

        try:
            await self.app(scope, receive, observed_send)
        finally:
            _current.reset(token)
            _emit(timing, status, request_id, response_ready)


@_safe
def _transaction_created(session, transaction):
    timing = _current.get()
    if timing is not None and transaction.parent is None:
        with timing.lock:
            timing.acquisitions[id(session)] = perf_counter()
        _acquisition.set((timing, id(session)))


@_safe
def _connection_ready(connection):
    pending = _acquisition.get()
    if pending is not None and pending[0] is _current.get():
        pending[0].finish_acquisition(pending[1])
        _acquisition.set(None)


@_safe
def _transaction_ended(session, transaction):
    timing = _current.get()
    if timing is not None and transaction.parent is None:
        timing.finish_acquisition(id(session), failed=True)
        pending = _acquisition.get()
        if pending is not None and pending[0] is timing and pending[1] == id(session):
            _acquisition.set(None)


@_safe
def _cursor_started(connection, cursor, statement, parameters, context, many):
    timing = _current.get()
    if timing is not None:
        context._closing_timing = (timing, _phase.get(), perf_counter())


@_safe
def _cursor_finished(connection, cursor, statement, parameters, context, many):
    _finish_cursor(context, False)


def _finish_cursor(context, failed):
    sample = getattr(context, "_closing_timing", None)
    if sample is not None:
        context._closing_timing = None
        sample[0].add_cursor(sample[1], perf_counter() - sample[2], failed)


@_safe
def _cursor_failed(error):
    _finish_cursor(error.execution_context, True)


def install_database_timing(engine, session_factory):
    for target, name, callback in (
        (session_factory, "after_transaction_create", _transaction_created),
        (session_factory, "after_transaction_end", _transaction_ended),
        (engine, "engine_connect", _connection_ready),
        (engine, "before_cursor_execute", _cursor_started),
        (engine, "after_cursor_execute", _cursor_finished),
        (engine, "handle_error", _cursor_failed),
    ):
        if not event.contains(target, name, callback):
            event.listen(target, name, callback)
