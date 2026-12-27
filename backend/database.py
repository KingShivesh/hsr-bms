import os

from dotenv import load_dotenv
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker
from fastapi import Depends
from database_config import database_config, set_transaction_timeouts
from closing_timing import install_database_timing, timing_phase

load_dotenv()

DATABASE_URL, is_sqlite, engine_options = database_config(os.environ)
engine = create_engine(DATABASE_URL, **engine_options)
if is_sqlite:
    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")
if not is_sqlite:
    @event.listens_for(engine, "begin")
    def timed_transaction_timeouts(connection):
        with timing_phase("transaction_setup"):
            set_transaction_timeouts(connection)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
install_database_timing(engine, SessionLocal)
Base = declarative_base()

def ensure_runtime_columns():
    """Add lightweight columns that were introduced after initial installs."""
    columns = {
        "settings": {
            "session_controls_json": "TEXT DEFAULT '{}'",
            "auth_version": "INTEGER NOT NULL DEFAULT 0",
            "staff_auth_version": "INTEGER NOT NULL DEFAULT 0",
            "tariffs_json": "TEXT DEFAULT '{}'",
            "wr": "INTEGER DEFAULT 320",
            "booking_grace_minutes": "INTEGER DEFAULT 10",
            "staff_username": "VARCHAR(255) DEFAULT 'staff'",
            "staff_password": "VARCHAR(255) DEFAULT 'staff123'",
        },
        "bookings": {
            "released_at": "VARCHAR(255) DEFAULT ''",
        },
        "active_sessions": {
            "customer_phone": "VARCHAR(255)",
            "tariff_mode": "VARCHAR(50) DEFAULT 'hourly'",
            "tariff_price": "INTEGER",
            "tariff_label": "VARCHAR(255) DEFAULT ''",
            "package_id": "VARCHAR(100) DEFAULT ''",
            "billing_mode": "VARCHAR(50) DEFAULT 'single'",
            "players_json": "TEXT DEFAULT '[]'",
            "session_key": "VARCHAR(255) DEFAULT ''",
            "started_at": "FLOAT",
            "paused_at": "FLOAT",
            "total_paused_ms": "FLOAT",
            "rate_multiplier": "FLOAT",
            "rate_label": "VARCHAR(255)",
        },
        "session_frames": {
            "session_key": "VARCHAR(255) DEFAULT ''",
        },
        "transactions": {
            "payment_status": "VARCHAR(20) NOT NULL DEFAULT 'paid'",
            "payment_reference": "VARCHAR(120) DEFAULT ''",
            "customer_phone": "VARCHAR(255)",
            "time_edit_json": "TEXT DEFAULT '{}'",
            "tariff_mode": "VARCHAR(50) DEFAULT 'hourly'",
            "tariff_price": "INTEGER",
            "tariff_label": "VARCHAR(255) DEFAULT ''",
            "package_id": "VARCHAR(100) DEFAULT ''",
            "frame_count": "INTEGER DEFAULT 0",
            "billing_mode": "VARCHAR(50) DEFAULT 'single'",
            "players_json": "TEXT DEFAULT '[]'",
            "payer_name": "VARCHAR(255) DEFAULT ''",
            "payment_split_json": "TEXT DEFAULT '[]'",
            "discount_reason": "TEXT DEFAULT ''",
            "session_key": "VARCHAR(255) DEFAULT ''",
            "session_started_at": "FLOAT DEFAULT 0",
            "session_ended_at": "FLOAT DEFAULT 0",
        },
        "food_only_orders": {
            "cancelled_at": "FLOAT NOT NULL DEFAULT 0",
            "payment_method": "VARCHAR(50) DEFAULT 'Cash'",
        },
        "menu_items": {
            "low_stock": "BOOLEAN NOT NULL DEFAULT FALSE",
        },
        "payments": {"allocation_json": "TEXT NOT NULL DEFAULT '[]'"},
        "members": {
            "current_balance": "INTEGER NOT NULL DEFAULT 0",
            "record_type": "VARCHAR(20) NOT NULL DEFAULT 'lp_member'",
            "hourly_rate": "INTEGER",
            "phone": "VARCHAR(255) DEFAULT ''",
            "loyalty_points": "INTEGER DEFAULT 0",
            "notes": "TEXT DEFAULT ''",
        },
        "audit_logs": {
            "table_id": "VARCHAR(50) DEFAULT ''",
        },
    }
    with engine.begin() as conn:
        inspector = inspect(conn)
        existing_tables = set(inspector.get_table_names())
        for table, required in columns.items():
            if table not in existing_tables:
                continue
            existing = {
                column["name"]
                for column in inspector.get_columns(table)
            }
            for column, ddl in required.items():
                if column not in existing:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}"))
        ensure_runtime_indexes(conn, existing_tables)
        from migrations import migrate
        migrate(conn)

def ensure_runtime_indexes(conn, existing_tables: set[str]):
    indexes = {
        "transactions": [
            ("idx_transactions_date", "date"),
            ("idx_transactions_ts", "ts"),
            ("idx_transactions_table_ts", "table_id, ts"),
        ],
        "food_only_orders": [
            ("idx_food_only_orders_date", "date"),
            ("idx_food_only_orders_ts", "ts"),
        ],
        "active_sessions": [
            ("idx_active_sessions_customer", "customer_name"),
        ],
        "session_frames": [
            ("idx_session_frames_table_key", "table_id, session_key"),
        ],
        "closed_session_frames": [
            ("idx_closed_session_frames_transaction", "transaction_id"),
            ("idx_closed_session_frames_table_key", "table_id, session_key"),
        ],
        "session_events": [
            ("idx_session_events_table_ts", "table_id, ts"),
            ("idx_session_events_key_ts", "session_key, ts"),
            ("idx_session_events_type_ts", "event_type, ts"),
        ],
        "bookings": [
            ("idx_bookings_status_time", "status, booking_time"),
        ],
        "audit_logs": [
            ("idx_audit_logs_table_ts", "table_id, ts"),
            ("idx_audit_logs_action_ts", "action, ts"),
        ],
        "day_closes": [
            ("idx_day_closes_business_date", "business_date"),
        ],
    }
    for table, table_indexes in indexes.items():
        if table not in existing_tables:
            continue
        for index_name, columns in table_indexes:
            conn.execute(text(
                f"CREATE INDEX IF NOT EXISTS {index_name} ON {table} ({columns})"
            ))
    if "transactions" in existing_tables:
        conn.execute(text(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_session_key_unique "
            "ON transactions (session_key) "
            "WHERE session_key IS NOT NULL AND session_key <> ''"
        ))

def get_db():
    db = SessionLocal()
    try:
        yield db
    except Exception:
        with timing_phase("db_cleanup"):
            db.rollback()
        raise
    finally:
        with timing_phase("db_cleanup"):
            db.close()


def get_mutation_db(db=Depends(get_db)):
    # A single venue has only five tables. Lock before reads, including empty slots.
    with timing_phase("venue_lock"):
        if engine.dialect.name == "postgresql":
            db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": 48535201})
        elif engine.dialect.name == "sqlite":
            db.execute(text("BEGIN IMMEDIATE"))
    return db
