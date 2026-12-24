"""Owner-confirmed rotation of the two existing shared role logins."""
import re
import time

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, SecretStr

import models
from audit import log_action
from deps import assert_claims_active, create_token, hash_password, verify_password

MIN_PASSWORD_LENGTH = 12
LOGIN_PATTERN = r"[A-Za-z0-9][A-Za-z0-9_.-]{2,39}"
FAILURE_WINDOW_SECONDS = 15 * 60
LOCK_SECONDS = 10 * 60
MAX_FAILURES = 5
WEAK_PASSWORDS = {"password1234", "password12345", "123456789012", "qwerty123456", "admin12345678", "staff12345678"}


class ChangeAuthRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    current_password: SecretStr
    username: str = Field(default="", max_length=80)
    password: SecretStr
    confirm_password: SecretStr
    expected_version: int = Field(ge=0, strict=True)


def validate_password(password):
    if len(password.strip()) < MIN_PASSWORD_LENGTH:
        raise HTTPException(422, "Use at least 12 non-padding characters for the new password")
    if len(password.encode("utf-8")) > 72:
        raise HTTPException(422, "The new password must not exceed 72 UTF-8 bytes")
    if password.casefold() in WEAK_PASSWORDS or len(set(password.casefold())) < 4:
        raise HTTPException(422, "Choose a less predictable password or a longer passphrase")


def validate_username(username):
    if not re.fullmatch(LOGIN_PATTERN, username):
        raise HTTPException(422, "Use 3-40 letters, numbers, dots, underscores or hyphens; start with a letter or number")


def login_fields(role):
    return ("staff_username", "staff_password", "staff_auth_version") if role == "staff" else ("username", "password", "auth_version")


def confirmation_guard(db, now):
    guard = db.get(models.LoginChangeGuard, 1)
    if guard is None:
        guard = models.LoginChangeGuard(id=1, failures=0, window_started=now, locked_until=0)
        db.add(guard)
    if guard.locked_until > now:
        raise HTTPException(429, "Too many incorrect Owner password confirmations. Try again after the lockout.", headers={"Retry-After": str(int(guard.locked_until - now + 1))})
    if guard.locked_until or now - guard.window_started >= FAILURE_WINDOW_SECONDS:
        guard.failures, guard.window_started, guard.locked_until = 0, now, 0
    return guard


def rotate_login(db, claims, role, body):
    try:
        assert_claims_active(db, claims)
        settings = db.query(models.Settings).with_for_update().populate_existing().first()
        now = time.time()
        guard = confirmation_guard(db, now)
        current = body.current_password.get_secret_value()
        if len(current.encode("utf-8")) > 72 or not verify_password(current, settings.password):
            guard.failures += 1
            if guard.failures >= MAX_FAILURES:
                guard.locked_until = now + LOCK_SECONDS
            log_action(db, "credential_confirmation_failed", "Owner password confirmation failed", severity="warning", staff=claims["username"])
            db.commit()
            if guard.locked_until > now:
                raise HTTPException(429, "Too many incorrect Owner password confirmations. Try again in 10 minutes", headers={"Retry-After": str(LOCK_SECONDS)})
            raise HTTPException(400, "Current Owner password is incorrect")
        name_field, password_field, version_field = login_fields(role)
        if getattr(settings, version_field) != body.expected_version:
            raise HTTPException(409, "Login details changed in another session. Refresh this section before retrying")
        username = body.username.strip() or getattr(settings, name_field)
        if not username:
            raise HTTPException(422, "Enter a login ID before changing this login")
        if body.username.strip():
            validate_username(username)
        other = settings.username if role == "staff" else settings.staff_username
        if username.casefold() == (other or "").strip().casefold():
            raise HTTPException(400, "These login details cannot be used. Choose a different login ID")
        password = body.password.get_secret_value()
        if password != body.confirm_password.get_secret_value():
            raise HTTPException(422, "The new password and confirmation do not match")
        validate_password(password)
        if verify_password(password, getattr(settings, password_field)):
            raise HTTPException(422, "Choose a new password different from the current password for this login")
        version = getattr(settings, version_field) + 1
        setattr(settings, name_field, username)
        setattr(settings, password_field, hash_password(password))
        setattr(settings, version_field, version)
        session = None
        if role == "admin":
            session = {"token": create_token(username, "admin", auth_version=version), "username": username, "role": "admin"}
        guard.failures, guard.window_started, guard.locked_until = 0, now, 0
        log_action(db, "credential_change_succeeded", f"{'Staff' if role == 'staff' else 'Owner'} login updated; prior sessions for that role invalidated", staff=claims["username"])
        db.commit()
        return {"ok": True, "login": {"role": role, "username": username, "version": version}, "session": session}
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        # Do not let ORM exception parameters (including hashes) reach logs/clients.
        db.rollback()
        raise HTTPException(503, "Could not confirm the login update. If your session ended, sign in with the new details; otherwise refresh before retrying") from None


def login_metadata(settings):
    return {"logins": [{"role": role, "label": label, "username": getattr(settings, login_fields(role)[0]), "version": getattr(settings, login_fields(role)[2])} for role, label in [("admin", "Owner"), ("staff", "Staff")]],
            "policy": {"min_password_length": MIN_PASSWORD_LENGTH, "max_password_bytes": 72, "max_failed_confirmations": MAX_FAILURES, "lock_seconds": LOCK_SECONDS}}
