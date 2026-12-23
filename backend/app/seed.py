from sqlalchemy import select
from app.db.schema_upgrade import ensure_schema
from app.db.session import Base, engine, SessionLocal
from app import models  # noqa: F401
from app.core.helpers import DEFAULT_DAILY_RATE, DEFAULT_EXCHANGE_RATE_KHR
from app.models import AuditLog, MarketSetting, Stall

# Seeded before the $5.00/day default; replaced only if nobody ever saved the setting.
PREVIOUS_DEFAULT_DAILY_RATE = "3.00"


def main():
    Base.metadata.create_all(bind=engine)
    ensure_schema(engine)
    db = SessionLocal()
    try:
        created_stalls = 0
        for i in range(1, 201):
            code = f"A{i:03d}"
            if not db.scalar(select(Stall).where(Stall.stall_code == code)):
                db.add(Stall(stall_code=code, name=f"Stall {code}", status="available"))
                created_stalls += 1
        defaults = [
            ("daily_rent_usd", DEFAULT_DAILY_RATE, "Default daily stall rent in USD"),
            ("exchange_rate_khr", DEFAULT_EXCHANGE_RATE_KHR, "Riel (KHR) per 1 USD, used for split-currency rent collection"),
            ("market_name", "PSA Market", "Market display name"),
            ("supported_currencies", "USD,KHR", "Supported rental currencies"),
            ("default_currency", "USD", "Default currency for rentals"),
        ]
        created_settings = []
        for key, value, description in defaults:
            if not db.scalar(select(MarketSetting).where(MarketSetting.setting_key == key)):
                db.add(MarketSetting(setting_key=key, setting_value=value, description=description))
                created_settings.append(key)

        # Move an untouched legacy default to the new rate; keep any admin-saved override.
        rate = db.scalar(select(MarketSetting).where(MarketSetting.setting_key == "daily_rent_usd"))
        edited = db.scalar(select(AuditLog.id).where(
            AuditLog.entity_type == "setting", AuditLog.entity_id == "daily_rent_usd"))
        upgraded_rate = False
        if rate and rate.setting_value == PREVIOUS_DEFAULT_DAILY_RATE and not edited:
            rate.setting_value = DEFAULT_DAILY_RATE
            upgraded_rate = True

        db.commit()
        print(f"Seed complete: {created_stalls} new stall(s) (A001-A200 ensured); "
              f"new settings: {', '.join(created_settings) or 'none'}; "
              f"daily rate {'upgraded 3.00 -> ' + DEFAULT_DAILY_RATE if upgraded_rate else 'unchanged'}.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
