"""Trusted-server recovery tool. Never prints passwords or accepts them as argv."""
import argparse
from getpass import getpass

from fastapi import HTTPException
from sqlalchemy import inspect, text

import models
from audit import log_action
from database import SessionLocal, get_mutation_db
from deps import hash_password
from login_controls import login_fields, validate_password, validate_username

AUTH_FIELDS = {"username", "password", "staff_username", "staff_password", "auth_version", "staff_auth_version"}


def recover_login(db, role, password, username=""):
    if role not in {"admin", "staff"}:
        raise ValueError("Select one existing shared login")
    validate_password(password)
    if username.strip():
        validate_username(username.strip())
    get_mutation_db(db)
    inspector = inspect(db.get_bind())
    for table in inspector.get_table_names():
        if any(fk["referred_table"] == "settings" for fk in inspector.get_foreign_keys(table)):
            raise ValueError("Recovery requires review of settings references")
    if db.get_bind().dialect.name == "postgresql":
        unsafe = db.scalar(text("SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid='public.settings'::regclass AND NOT tgisinternal) OR EXISTS (SELECT 1 FROM pg_catalog.pg_rules WHERE schemaname='public' AND tablename='settings')"))
    else:
        unsafe = db.scalar(text("SELECT count(*) FROM sqlite_master WHERE type='trigger' AND tbl_name='settings'"))
    if unsafe or db.query(models.Settings).count() != 1:
        raise ValueError("Recovery requires one uncustomized settings row")
    settings = db.query(models.Settings).with_for_update().populate_existing().one()
    before = {column.name: getattr(settings, column.name) for column in models.Settings.__table__.columns if column.name not in AUTH_FIELDS}
    name_field, password_field, version_field = login_fields(role)
    name = username.strip() or getattr(settings, name_field)
    if not name:
        raise ValueError("Enter a login ID before recovering this login")
    other_name = settings.username if role == "staff" else settings.staff_username
    if name.casefold() == (other_name or "").strip().casefold():
        raise ValueError("Choose different login IDs for the two roles")
    setattr(settings, name_field, name)
    setattr(settings, password_field, hash_password(password))
    setattr(settings, version_field, getattr(settings, version_field) + 1)
    if role == "admin":
        guard = db.get(models.LoginChangeGuard, 1)
        if guard:
            guard.failures, guard.window_started, guard.locked_until = 0, 0, 0
    log_action(db, "login_recovered", f"{role} login recovered by trusted server operator", staff="trusted-server-recovery")
    db.flush()
    db.refresh(settings)
    after = {column.name: getattr(settings, column.name) for column in models.Settings.__table__.columns if column.name not in AUTH_FIELDS}
    if before != after:
        raise ValueError("Business settings changed; recovery must roll back")
    db.commit()
    return {"role": role, "business_settings_unchanged": True}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--role", choices=["admin", "staff"], required=True)
    parser.add_argument("--login", default="", help="Optional new login ID; omitted keeps the existing ID")
    parser.add_argument("--apply", action="store_true", help="Explicitly authorize this trusted-server recovery")
    args = parser.parse_args()
    if not args.apply:
        parser.error("No changes made. Review the recovery guide, then explicitly use --apply")
    print("Use only a trusted backend console with a current backup. Save the new password privately; it will not be printed.")
    password = getpass("New password: ")
    if password != getpass("Confirm new password: "):
        raise SystemExit("Passwords do not match; no changes made")
    with SessionLocal() as db:
        try:
            result = recover_login(db, args.role, password, args.login)
            print(f"{result['role']} recovered; business_settings_unchanged=true; prior sessions invalidated")
        except HTTPException as error:
            db.rollback()
            raise SystemExit(error.detail) from None
        except Exception:
            db.rollback()
            raise SystemExit("Recovery could not be confirmed. No secrets were printed. Check the account through the approved recovery procedure before retrying") from None


if __name__ == "__main__":
    main()
