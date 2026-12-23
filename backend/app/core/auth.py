import base64
import contextvars
import hashlib
import hmac
import json
import time
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from app.core.config import settings

bearer = HTTPBearer(auto_error=False)
_current_username: contextvars.ContextVar[str | None] = contextvars.ContextVar("current_username", default=None)


def current_username() -> str | None:
    return _current_username.get()

def password_hash(password: str, salt: bytes | None = None) -> str:
    salt = salt or __import__("secrets").token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 200_000)
    return f"{base64.urlsafe_b64encode(salt).decode()}${base64.urlsafe_b64encode(digest).decode()}"

def verify_password(password: str, encoded: str) -> bool:
    try:
        salt_text, _ = encoded.split("$", 1)
        salt = base64.urlsafe_b64decode(salt_text.encode())
        return hmac.compare_digest(password_hash(password, salt), encoded)
    except (ValueError, TypeError):
        return False

def issue_token(username: str) -> str:
    payload = base64.urlsafe_b64encode(json.dumps({"sub": username, "exp": int(time.time()) + 60 * 60 * 12}).encode()).rstrip(b"=")
    signature = hmac.new(settings.auth_secret.encode(), payload, hashlib.sha256).digest()
    return f"{payload.decode()}.{base64.urlsafe_b64encode(signature).decode().rstrip('=')}"

async def require_user(credentials: HTTPAuthorizationCredentials | None = Depends(bearer)) -> str:
    if not credentials:
        raise HTTPException(status_code=401, detail="Please log in")
    try:
        payload_text, signature_text = credentials.credentials.split(".", 1)
        expected = hmac.new(settings.auth_secret.encode(), payload_text.encode(), hashlib.sha256).digest()
        signature = base64.urlsafe_b64decode(signature_text + "=" * (-len(signature_text) % 4))
        payload = json.loads(base64.urlsafe_b64decode(payload_text + "=" * (-len(payload_text) % 4)))
        if not hmac.compare_digest(expected, signature) or payload["exp"] < int(time.time()):
            raise ValueError
        username = payload["sub"]
        _current_username.set(username)
        return username
    except (ValueError, KeyError, TypeError, json.JSONDecodeError):
        raise HTTPException(status_code=401, detail="Session expired or invalid") from None
