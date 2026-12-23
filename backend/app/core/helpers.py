from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.core.auth import current_username
from app.models import AuditLog, MarketSetting, User

MONEY_QUANT = Decimal("0.01")


def money(value) -> Decimal:
    return Decimal(str(value or "0")).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def get_setting(db: Session, key: str, default: str = "") -> str:
    row = db.scalar(select(MarketSetting).where(MarketSetting.setting_key == key))
    return row.setting_value if row else default


def supported_currencies(db: Session) -> list[str]:
    raw = get_setting(db, "supported_currencies", "USD,KHR")
    return [c.strip().upper() for c in raw.split(",") if c.strip()]


def validate_currency(db: Session, currency: str) -> str:
    code = (currency or "").upper()
    if code not in supported_currencies(db):
        raise HTTPException(status_code=422, detail=f"Unsupported currency '{currency}'. Allowed: {', '.join(supported_currencies(db))}")
    return code


DEFAULT_DAILY_RATE = "5.00"
DEFAULT_EXCHANGE_RATE_KHR = "4100"
PAYMENT_METHODS = ("cash", "aba_khqr", "acleda_khqr")
# Values recorded before the POS upgrade; still accepted so old clients keep working.
LEGACY_PAYMENT_METHODS = ("card", "khqr", "transfer")


def default_daily_rate(db: Session) -> Decimal:
    return money(get_setting(db, "daily_rent_usd", DEFAULT_DAILY_RATE))


def exchange_rate_khr(db: Session) -> Decimal:
    """Riel per 1 USD. Falls back to the default if the stored value is missing or invalid."""
    try:
        rate = money(get_setting(db, "exchange_rate_khr", DEFAULT_EXCHANGE_RATE_KHR))
    except Exception:
        rate = Decimal("0")
    return rate if rate > 0 else money(DEFAULT_EXCHANGE_RATE_KHR)


def to_currency(usd, khr, rate: Decimal, currency: str) -> Decimal:
    """Value of a USD + KHR tender expressed in `currency` (USD or KHR)."""
    usd_part, khr_part = money(usd), money(khr)
    if currency.upper() == "KHR":
        return money(usd_part * rate + khr_part)
    return money(usd_part + khr_part / rate)


def to_usd(amount, currency: str, rate: Decimal) -> Decimal:
    return money(money(amount) / rate) if currency.upper() == "KHR" else money(amount)


# Mirrors frontend/lib/stallLayout.ts: 4 entrances x 50 stalls, 5 rows of 10 per entrance.
ENTRANCES = [
    ("north", "North", 1, 50),
    ("south", "South", 51, 100),
    ("east", "East", 101, 150),
    ("west", "West", 151, 200),
]


def entrance_of(stall_code: str) -> str | None:
    digits = "".join(ch for ch in stall_code or "" if ch.isdigit())
    if not digits:
        return None
    number = int(digits)
    for key, _label, low, high in ENTRANCES:
        if low <= number <= high:
            return key
    return None


def get_user_by_username(db: Session, username: str) -> User | None:
    return db.scalar(select(User).where(User.email == f"{username}@psa.local"))


def audit(db: Session, action: str, entity_type: str, entity_id=None, details: str | None = None):
    username = current_username()
    user = get_user_by_username(db, username)
    db.add(AuditLog(
        user_id=user.id if user else None,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        details=details,
        created_at=datetime.utcnow(),
    ))



