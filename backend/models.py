from sqlalchemy import Column, Integer, String, Boolean, Float, Text, LargeBinary, UniqueConstraint, ForeignKey, false, event, DDL
from database import Base

class ClubProfile(Base):
    """Single-venue identity; independent of credentials and financial settings."""
    __tablename__ = "club_profile"
    id = Column(Integer, primary_key=True)
    version = Column(Integer, nullable=False, default=1)
    profile_json = Column(Text, nullable=False, default='{}')
    setup_json = Column(Text, nullable=False, default='{}')

class Settings(Base): #This tells SQLAlchemy This class should become a database table.
    __tablename__ = "settings"
    id           = Column(Integer, primary_key=True, index=True)
    username     = Column(String,  default="admin")
    password     = Column(String,  default="admin123")
    staff_username = Column(String, default="staff")
    staff_password = Column(String, default="staff123")
    auth_version = Column(Integer, default=0, nullable=False)
    staff_auth_version = Column(Integer, default=0, nullable=False)
    wr           = Column(Integer, default=320)
    pr           = Column(Integer, default=170)
    sr           = Column(Integer, default=270)
    min_session  = Column(Integer, default=0)
    gst_percent  = Column(Float,   default=0)
    booking_grace_minutes = Column(Integer, default=10)
    tariffs_json = Column(Text, default='{}')
    session_controls_json = Column(Text, default='{}')

class Member(Base):
    __tablename__ = "members"
    id          = Column(Integer, primary_key=True, index=True)
    customer_id = Column(String,  unique=True, index=True)
    name        = Column(String,  index=True)
    phone       = Column(String,  default="")
    visits      = Column(Integer, default=0)
    spent       = Column(Integer, default=0)
    loyalty_points = Column(Integer, default=0)
    member_type = Column(String,  default="Regular")
    record_type = Column(String, default="lp_member", nullable=False)
    hourly_rate = Column(Integer, nullable=True)
    current_balance = Column(Integer, default=0, server_default="0", nullable=False)
    last_visit  = Column(String,  default="-")
    notes       = Column(Text,    default="")

class RevokedToken(Base):
    __tablename__ = "revoked_tokens"
    token_digest = Column(String(64), primary_key=True)
    expires_at = Column(Float, nullable=False, index=True)


class LoginChangeGuard(Base):
    __tablename__ = "login_change_guard"
    id = Column(Integer, primary_key=True)
    failures = Column(Integer, nullable=False, default=0)
    window_started = Column(Float, nullable=False, default=0)
    locked_until = Column(Float, nullable=False, default=0)


event.listen(LoginChangeGuard.__table__, "after_create", DDL(
    "ALTER TABLE login_change_guard ENABLE ROW LEVEL SECURITY"
).execute_if(dialect="postgresql"))


class MutationReceipt(Base):
    __tablename__ = "mutation_receipts"
    scope = Column(String(255), primary_key=True)
    request_key = Column(String(128), primary_key=True)
    payload_hash = Column(String(64), nullable=False)
    response_json = Column(Text, nullable=False)
    resource_kind = Column(String(30), default="")
    resource_id = Column(String(128), default="", index=True)
    created_at = Column(Float, nullable=False)

class Transaction(Base):
    __tablename__ = "transactions"
    id             = Column(Integer, primary_key=True, index=True)
    date           = Column(String)
    ts             = Column(Float)
    table_id       = Column(String)
    customer_name  = Column(String)
    player_type    = Column(String(20), default="guest", server_default="guest", nullable=False)
    member_id      = Column(String, nullable=True)
    booking_id     = Column(Integer, nullable=True)
    player_count   = Column(Integer, default=2)
    customer_phone = Column(String, nullable=True)
    time_edit_json = Column(Text, default='{}')
    duration       = Column(Integer)
    play_charge    = Column(Integer)
    food_charge    = Column(Integer)
    food_items     = Column(Text,    default="None")
    food_json      = Column(Text,    default="[]")
    total          = Column(Integer)
    notes          = Column(Text,    default="")
    split          = Column(Boolean, default=False)
    split_names    = Column(Text,    default="")
    billing_mode   = Column(String,  default="single")  # single / sharing / lp
    players_json   = Column(Text,    default="[]")
    payer_name     = Column(String,  default="")
    gst_amt        = Column(Integer, default=0)
    peak_surcharge = Column(Integer, default=0)
    payment_method = Column(String,  default="Cash")   # Cash / UPI
    payment_status = Column(String, default="paid", server_default="paid", nullable=False)
    payment_reference = Column(String, default="")
    payment_split_json = Column(Text, default="[]")
    discount_reason = Column(Text, default="")
    session_key    = Column(String,  default="", index=True)
    session_started_at = Column(Float, default=0)
    session_ended_at   = Column(Float, default=0)
    tariff_mode    = Column(String, default="hourly")
    tariff_price   = Column(Integer, nullable=True)
    tariff_label   = Column(String, default="")
    package_id     = Column(String, default="")
    frame_count    = Column(Integer, default=0)

class Payment(Base):
    __tablename__ = "payments"
    id = Column(Integer, primary_key=True)
    transaction_id = Column(Integer, ForeignKey("transactions.id"), unique=True, nullable=False)
    method = Column(String, nullable=False)
    amount = Column(Integer, nullable=False)
    reference = Column(String, default="")
    allocation_json = Column(Text, default="[]", server_default="[]", nullable=False)
    created_at = Column(Float, nullable=False)

class CreditLedger(Base):
    __tablename__ = "credit_ledger"
    id = Column(Integer, primary_key=True)
    transaction_id = Column(Integer, ForeignKey("transactions.id"), unique=True, nullable=False)
    member_id = Column(String, ForeignKey("members.customer_id"), nullable=False, index=True)
    entry_type = Column(String, default="debit", nullable=False)
    amount = Column(Integer, nullable=False)
    balance_after = Column(Integer, nullable=False)
    actor = Column(String, nullable=False)
    created_at = Column(Float, nullable=False)

class ActiveSession(Base):
    __tablename__ = "active_sessions"
    table_id      = Column(String,  primary_key=True, index=True)
    start_time    = Column(Float)
    customer_name = Column(String)
    player_type   = Column(String(20), default="guest", server_default="guest", nullable=False)
    member_id     = Column(String, nullable=True)
    booking_id    = Column(Integer, nullable=True)
    player_count  = Column(Integer, default=2)
    customer_phone = Column(String, nullable=True)
    rate          = Column(Integer)
    food_total    = Column(Integer, default=0)
    food_items    = Column(Text,    default="[]")
    paused        = Column(Boolean, default=False)
    elapsed_ms    = Column(Float,   default=0)
    reservation   = Column(Text,    default=None)
    notes         = Column(Text,    default="")
    split         = Column(Boolean, default=False)
    split_name    = Column(Text,    default="")
    billing_mode  = Column(String,  default="single")  # single / sharing / lp
    players_json  = Column(Text,    default="[]")
    session_key   = Column(String,  default="")
    started_at    = Column(Float, nullable=True)
    paused_at     = Column(Float, nullable=True)
    total_paused_ms = Column(Float, nullable=True)
    rate_multiplier = Column(Float, nullable=True)
    rate_label    = Column(String, nullable=True)
    tariff_mode   = Column(String, default="hourly")
    tariff_price  = Column(Integer, nullable=True)
    tariff_label  = Column(String, default="")
    package_id    = Column(String, default="")

class SessionFrame(Base):
    __tablename__ = "session_frames"
    id                 = Column(Integer, primary_key=True, index=True)
    table_id           = Column(String, index=True)
    session_key        = Column(String, default="", index=True)
    session_started_at = Column(Float, index=True)
    frame_no           = Column(Integer, default=1)
    started_at         = Column(Float)
    ended_at           = Column(Float, default=0)
    loser_name         = Column(String, default="")
    status             = Column(String, default="open")  # open / closed

class ClosedSessionFrame(Base):
    __tablename__ = "closed_session_frames"
    id                 = Column(Integer, primary_key=True, index=True)
    transaction_id     = Column(Integer, index=True)
    table_id           = Column(String, index=True)
    session_key        = Column(String, default="", index=True)
    session_started_at = Column(Float, default=0)
    frame_no           = Column(Integer, default=1)
    started_at         = Column(Float)
    ended_at           = Column(Float, default=0)
    loser_name         = Column(String, default="")
    status             = Column(String, default="closed")

class SessionEvent(Base):
    __tablename__ = "session_events"
    id           = Column(Integer, primary_key=True, index=True)
    date         = Column(String)
    ts           = Column(Float)
    table_id     = Column(String, default="", index=True)
    session_key  = Column(String, default="", index=True)
    event_type   = Column(String, index=True)
    actor        = Column(String, default="system")
    detail       = Column(Text, default="")
    amount       = Column(Integer, default=0)
    payload_json = Column(Text, default="{}")

class SessionAlert(Base):
    __tablename__ = "session_alerts"
    __table_args__ = (UniqueConstraint("session_key", "alert_type", "threshold_minutes", name="uq_session_alert_threshold"),)
    id = Column(Integer, primary_key=True)
    session_key = Column(String, nullable=False, index=True)
    table_id = Column(String, nullable=False)
    alert_type = Column(String, nullable=False)
    threshold_minutes = Column(Integer, nullable=False)
    intensity = Column(String, nullable=False)
    fired_at = Column(Float, nullable=False)
    acknowledged_at = Column(Float, nullable=True)

class SessionWeeklySummary(Base):
    __tablename__ = "session_weekly_summaries"
    week_start = Column(String, primary_key=True)
    payload_json = Column(Text, nullable=False)
    acknowledged_at = Column(Float, nullable=True)

class MenuItem(Base):
    __tablename__ = "menu_items"
    id        = Column(Integer, primary_key=True, index=True)
    name      = Column(String,  unique=True, index=True)
    price     = Column(Integer)
    category  = Column(String,  default="Snacks")
    available = Column(Boolean, default=True)
    low_stock = Column(Boolean, default=False, server_default=false(), nullable=False)

class MenuPhoto(Base):
    __tablename__ = "menu_photos"
    id = Column(String(32), primary_key=True)
    menu_item_id = Column(Integer, ForeignKey("menu_items.id", ondelete="SET NULL"), unique=True, nullable=True)
    image = Column(LargeBinary, nullable=False)
    detached_at = Column(Float, nullable=True, index=True)

event.listen(MenuPhoto.__table__, "after_create", DDL(
    "ALTER TABLE menu_photos ENABLE ROW LEVEL SECURITY"
).execute_if(dialect="postgresql"))

class FoodOnlyOrder(Base):
    __tablename__ = "food_only_orders"
    id            = Column(Integer, primary_key=True, index=True)
    date          = Column(String)
    ts            = Column(Float)
    customer_name = Column(String)
    items         = Column(Text)
    total         = Column(Integer)
    payment_method = Column(String, default="Cash")
    cancelled_at = Column(Float, default=0, nullable=False)

class OrderTicket(Base):
    __tablename__ = "order_tickets"
    id = Column(String(40), primary_key=True)
    target = Column(String(20), nullable=False)
    table_id = Column(String(20), default="")
    session_key = Column(String(255), default="", index=True)
    player_name = Column(String(80), default="")
    customer_name = Column(String(80), default="")
    payment_method = Column(String(20), default="Cash")
    items_json = Column(Text, default="[]", nullable=False)
    status = Column(String(20), default="held", nullable=False, index=True)
    version = Column(Integer, default=1, nullable=False)
    created_at = Column(Float, nullable=False)
    updated_at = Column(Float, nullable=False)
    food_order_id = Column(Integer, nullable=True, index=True)
    cancelled_from_status = Column(String(20), default="")

class TableMaintenance(Base):
    __tablename__ = "table_maintenance"
    table_id = Column(String,  primary_key=True, index=True)
    reason   = Column(String,  default="Under maintenance")
    since    = Column(String)

class WaitlistEntry(Base):
    __tablename__ = "waitlist_entries"
    id             = Column(Integer, primary_key=True, index=True)
    customer_name  = Column(String, index=True)
    phone          = Column(String, default="")
    party_size     = Column(Integer, default=1)
    preferred_type = Column(String, default="ANY")  # ANY / POOL / SNOOKER
    notes          = Column(Text, default="")
    status         = Column(String, default="waiting")  # waiting / seated / cancelled
    created_at     = Column(String)
    ts             = Column(Float)
    seated_table   = Column(String, default="")

class Booking(Base):
    __tablename__ = "bookings"
    id             = Column(Integer, primary_key=True, index=True)
    customer_name  = Column(String, index=True)
    phone          = Column(String, default="")
    table_id       = Column(String, default="ANY")
    table_type     = Column(String, default="ANY")
    booking_time   = Column(String, index=True)
    duration_mins  = Column(Integer, default=60)
    notes          = Column(Text, default="")
    status         = Column(String, default="booked")  # booked / missed / cancelled / completed
    created_at     = Column(String)
    ts             = Column(Float)
    released_at    = Column(String, default="")
    member_id      = Column(String, nullable=True)
    session_key    = Column(String, nullable=True)
    pricing_json   = Column(Text, nullable=True)

class StaffRoleSetting(Base):
    __tablename__ = "staff_role_settings"
    id              = Column(Integer, primary_key=True, index=True)
    role            = Column(String, unique=True, index=True)
    can_reset       = Column(Boolean, default=False)
    can_settings    = Column(Boolean, default=False)
    can_reports     = Column(Boolean, default=False)

class Challenge(Base):
    __tablename__ = "challenges"
    id             = Column(Integer, primary_key=True, index=True)
    player_name    = Column(String, index=True)
    game_type      = Column(String, default="8 Ball")
    preferred_time = Column(String, default="")
    note           = Column(Text, default="")
    status         = Column(String, default="open")  # open / matched / closed
    opponent_name  = Column(String, default="")
    created_at     = Column(String)
    ts             = Column(Float)

class PeakHourRate(Base):
    __tablename__ = "peak_hour_rates"
    id         = Column(Integer, primary_key=True, index=True)
    start_hour = Column(Integer)
    end_hour   = Column(Integer)
    multiplier = Column(Float,   default=1.5)
    label      = Column(String,  default="Peak Hours")

class SecurityControl(Base):
    __tablename__ = "security_controls"
    id                          = Column(Integer, primary_key=True, index=True)
    manager_pin_hash            = Column(String,  default="")
    require_pin_for_resets      = Column(Boolean, default=False)
    alert_unbilled_minutes      = Column(Integer, default=10)

class AuditLog(Base):
    __tablename__ = "audit_logs"
    id       = Column(Integer, primary_key=True, index=True)
    date     = Column(String)
    ts       = Column(Float)
    table_id = Column(String, default="", index=True)
    action   = Column(String, index=True)
    severity = Column(String, default="info")
    staff    = Column(String, default="admin")
    detail   = Column(Text, default="")
    amount   = Column(Integer, default=0)

class DayClose(Base):
    __tablename__ = "day_closes"
    id = Column(Integer, primary_key=True, index=True)
    business_date = Column(String, unique=True, index=True)
    opened_float = Column(Integer, default=0)
    counted_cash = Column(Integer, default=0)
    expected_cash = Column(Integer, default=0)
    variance = Column(Integer, default=0)
    payment_breakdown_json = Column(Text, default="{}")
    snapshot_json = Column(Text, default="{}")
    notes = Column(Text, default="")
    closed_at = Column(String)
    closed_by = Column(String, default="admin")

class Tournament(Base):
    __tablename__ = "tournaments"
    id          = Column(Integer, primary_key=True, index=True)
    name        = Column(String, index=True)
    game_type   = Column(String, default="8 Ball")
    entry_fee   = Column(Integer, default=0)
    status      = Column(String, default="active")
    winner_name = Column(String, default="")
    created_at  = Column(String)
    ts          = Column(Float)

class TournamentPlayer(Base):
    __tablename__ = "tournament_players"
    id            = Column(Integer, primary_key=True, index=True)
    tournament_id = Column(Integer, index=True)
    name          = Column(String, index=True)
    seed          = Column(Integer, default=0)
    eliminated    = Column(Boolean, default=False)

class TournamentMatch(Base):
    __tablename__ = "tournament_matches"
    id            = Column(Integer, primary_key=True, index=True)
    tournament_id = Column(Integer, index=True)
    round_no      = Column(Integer, default=1)
    match_no      = Column(Integer, default=1)
    player1       = Column(String, default="")
    player2       = Column(String, default="")
    winner        = Column(String, default="")
    status        = Column(String, default="scheduled")
    completed_at  = Column(String, default="")

'''
"models.py defines the database schema using SQLAlchemy's ORM. Each Python class represents a database table, and each Column defines a field in that table. Relationships between tables are established using foreign keys, allowing the application to connect members, sessions, food orders, and transactions without duplicating data. SQLAlchemy automatically translates these Python objects into SQL queries, making the code cleaner, safer, and easier to maintain."
'''
