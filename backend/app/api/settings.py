from decimal import Decimal
from fastapi import Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.api.deps import router
from app.core.helpers import audit, money, validate_currency
from app.db.session import get_db
from app.models import AuditLog, MarketSetting, User
from app.schemas import AuditLogOut, SettingOut, SettingUpdate


@router.get("/settings", response_model=list[SettingOut])
def list_settings(db: Session = Depends(get_db)):
    return db.scalars(select(MarketSetting).order_by(MarketSetting.setting_key)).all()


@router.put("/settings/{key}", response_model=SettingOut)
def upsert_setting(key: str, payload: SettingUpdate, db: Session = Depends(get_db)):
    value = payload.setting_value.strip()
    if key == "daily_rent_usd":
        try:
            rate = money(value)
            if rate < 0:
                raise ValueError
            value = str(rate)
        except Exception:
            raise HTTPException(status_code=422, detail="daily_rent_usd must be a non-negative number")
    elif key == "exchange_rate_khr":
        try:
            rate = money(value)
            if rate <= 0:
                raise ValueError
            value = str(rate.quantize(Decimal("1"))) if rate == rate.to_integral_value() else str(rate)
        except Exception:
            raise HTTPException(status_code=422, detail="exchange_rate_khr must be a positive number of riel per USD")
    elif key == "supported_currencies":
        codes = [c.strip().upper() for c in value.split(",") if c.strip()]
        if not codes or any(len(c) != 3 for c in codes):
            raise HTTPException(status_code=422, detail="Use comma-separated 3-letter currency codes, e.g. USD,KHR")
        value = ",".join(codes)
    elif key == "default_currency":
        value = validate_currency(db, value)

    setting = db.scalar(select(MarketSetting).where(MarketSetting.setting_key == key))
    if setting:
        setting.setting_value = value
        if payload.description is not None:
            setting.description = payload.description
    else:
        setting = MarketSetting(setting_key=key, setting_value=value, description=payload.description)
        db.add(setting)
    db.flush()
    audit(db, "update", "setting", key, value)
    db.commit()
    db.refresh(setting)
    return setting


@router.get("/audit-logs", response_model=list[AuditLogOut])
def list_audit_logs(action: str | None = None, limit: int = 100, db: Session = Depends(get_db)):
    stmt = select(AuditLog)
    if action and action != "all":
        stmt = stmt.where(AuditLog.action == action)
    rows = db.scalars(stmt.order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(limit)).all()
    users = {u.id: u.full_name for u in db.scalars(select(User)).all()}
    return [AuditLogOut(
        id=r.id,
        user_id=r.user_id,
        username=users.get(r.user_id) if r.user_id else "system",
        action=r.action,
        entity_type=r.entity_type,
        entity_id=r.entity_id,
        details=r.details,
        created_at=r.created_at,
    ) for r in rows]
