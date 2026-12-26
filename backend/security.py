import hashlib
import hmac
import re
import secrets
from datetime import datetime, timedelta, timezone
from fastapi import HTTPException
from sqlalchemy import delete, select
from .storage import LoginSession, User, read_session
from .workflow import now

COOKIE = "dawarakshak_session"

def password_hash(password: str) -> str:
    if not 12 <= len(password) <= 128:
        raise HTTPException(422, "Use a password with 12 to 128 characters.")
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 600_000)
    return "$".join(("pbkdf2-sha256", "600000", salt, digest.hex()))

def check_password(password: str, encoded: str) -> bool:
    try:
        algorithm, iterations, salt, expected = encoded.split("$")
        if algorithm != "pbkdf2-sha256" or int(iterations) != 600_000:
            return False
        actual = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(iterations)).hex()
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False

def username_key(username: str) -> str:
    value = username.strip().lower()
    if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{2,63}", value):
        raise HTTPException(422, "Use a username with 3 to 64 letters, numbers, dots, underscores or hyphens.")
    return value

def user_details(user: User) -> dict:
    return {"id": user.id, "username": user.username, "name": user.name, "role": user.role, "active": user.active}

def identify(engine, token: str | None):
    if not token:
        return None
    with read_session(engine) as session:
        login = session.get(LoginSession, hashlib.sha256(token.encode()).hexdigest())
        if login is None or login.expires <= now():
            return None
        user = session.get(User, login.user_id)
        return user_details(user) if user and user.active and user.role in ("admin", "reviewer", "staff") else None

def sign_in(session, user: User, response):
    token = secrets.token_urlsafe(32)
    expiry = (datetime.now(timezone.utc) + timedelta(hours=8)).isoformat(timespec="seconds")
    session.add(LoginSession(token_hash=hashlib.sha256(token.encode()).hexdigest(), user_id=user.id, expires=expiry))
    session.execute(delete(LoginSession).where(LoginSession.expires < now()))
    response.set_cookie(COOKIE, token, httponly=True, samesite="strict", max_age=8*3600, path="/")
    return user_details(user)
