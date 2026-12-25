import time

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from database import get_db, get_mutation_db
from login_controls import ChangeAuthRequest, login_metadata, rotate_login
from deps import create_token, get_current_claims, hash_password, require_admin, upgrade_password_if_plain, verify_password
import models

router = APIRouter()
DEFAULT_STAFF_USERNAME = "staff"
DEFAULT_STAFF_PASSWORD = "staff123"


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=128)


def get_or_create_settings(db: Session) -> models.Settings:
    settings = db.query(models.Settings).first()
    if settings:
        return settings
    settings = models.Settings()
    db.add(settings)
    db.flush()
    return settings


def upgrade_staff_password_if_plain(db: Session, settings: models.Settings, plain: str) -> None:
    staff_password = getattr(settings, "staff_password", "")
    if staff_password and not (staff_password.startswith("$2b$") or staff_password.startswith("$2a$")):
        settings.staff_password = hash_password(plain)
        db.commit()


def ensure_staff_credentials(db: Session, settings: models.Settings) -> tuple[str, str]:
    changed = False
    staff_username = (getattr(settings, "staff_username", "") or "").strip()
    staff_password = getattr(settings, "staff_password", "") or ""

    if not staff_username:
        staff_username = DEFAULT_STAFF_USERNAME
        settings.staff_username = staff_username
        changed = True

    if not staff_password:
        staff_password = hash_password(DEFAULT_STAFF_PASSWORD)
        settings.staff_password = staff_password
        changed = True

    if changed:
        db.commit()

    return staff_username, staff_password


@router.post("/login")
def login(body: LoginRequest, db: Session = Depends(get_db)):
    settings = get_or_create_settings(db)
    username = body.username.strip()
    password = body.password
    if username == settings.username and verify_password(password, settings.password):
        upgrade_password_if_plain(db, settings, password)
        return {
            "token": create_token(username, "admin", auth_version=settings.auth_version),
            "role": "admin",
            "username": username,
        }

    staff_username, staff_password = ensure_staff_credentials(db, settings)
    if username == staff_username and verify_password(password, staff_password):
        upgrade_staff_password_if_plain(db, settings, password)
        return {
            "token": create_token(username, "staff", auth_version=settings.staff_auth_version),
            "role": "staff",
            "username": username,
        }

    raise HTTPException(status_code=401, detail="Invalid username or password")


@router.get("/me")
def me(claims: dict = Depends(get_current_claims)):
    return {key: claims[key] for key in ("username", "role", "expires_at")}


@router.post("/logout")
def logout(claims: dict = Depends(get_current_claims), db: Session = Depends(get_db)):
    db.query(models.RevokedToken).filter(models.RevokedToken.expires_at <= time.time()).delete()
    db.merge(models.RevokedToken(token_digest=claims["token_digest"], expires_at=claims["expires_at"]))
    db.commit()
    return {"ok": True}


@router.post("/change")
def change_auth(
    body: ChangeAuthRequest,
    db: Session = Depends(get_mutation_db),
    claims: dict = Depends(require_admin),
):
    return rotate_login(db, claims, "admin", body)


@router.post("/change-staff")
def change_staff_auth(
    body: ChangeAuthRequest,
    db: Session = Depends(get_mutation_db),
    claims: dict = Depends(require_admin),
):
    return rotate_login(db, claims, "staff", body)


@router.get("/logins")
def logins(db: Session = Depends(get_db), _: dict = Depends(require_admin)):
    settings = db.query(models.Settings).first()
    if settings is None:
        raise HTTPException(404, "Login configuration is unavailable")
    return login_metadata(settings)
