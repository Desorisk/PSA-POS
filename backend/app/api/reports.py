from datetime import date, datetime
from decimal import Decimal
from fastapi import Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from app.api.deps import router
from app.api.dashboard import entrance_breakdown, payment_method_breakdown
from app.core.helpers import exchange_rate_khr, money, to_usd
from app.db.session import get_db
from app.ml.forecaster import ForecastUnavailable, forecast_month
from app.models import RentCharge, RentPayment, Stall


def _add(bucket: dict[str, str], currency: str, amount):
    bucket[currency] = str(money(Decimal(bucket.get(currency, "0")) + money(amount)))


@router.get("/reports/summary")
def report_summary(date_from: date | None = None, date_to: date | None = None, db: Session = Depends(get_db)):
    start = datetime.combine(date_from, datetime.min.time()) if date_from else None
    end = datetime.combine(date_to, datetime.max.time()) if date_to else None

    charge_stmt = select(RentCharge)
    if date_from:
        charge_stmt = charge_stmt.where(RentCharge.charge_date >= date_from)
    if date_to:
        charge_stmt = charge_stmt.where(RentCharge.charge_date <= date_to)
    charges = db.scalars(charge_stmt).all()
    today = date.today()
    fx = exchange_rate_khr(db)
    charges_total: dict[str, str] = {}
    rent_outstanding: dict[str, str] = {}
    daily: dict[str, dict] = {}
    monthly: dict[str, dict] = {}

    def month_entry(key: str) -> dict:
        return monthly.setdefault(key, {"month": key, "billed_usd": Decimal("0.00"),
                                        "collected_usd": Decimal("0.00"), "outstanding_usd": Decimal("0.00")})

    for c in charges:
        _add(charges_total, c.currency, c.amount)
        due = max(money(c.amount) - money(c.paid_amount), Decimal("0.00"))
        m = month_entry(c.charge_date.strftime("%Y-%m"))
        m["billed_usd"] += to_usd(c.amount, c.currency, fx)
        # Only charges already due count as outstanding; later pre-generated days are not owed yet.
        if c.charge_date <= today:
            _add(rent_outstanding, c.currency, due)
            m["outstanding_usd"] += to_usd(due, c.currency, fx)
        day = c.charge_date.isoformat()
        entry = daily.setdefault(day, {"date": day, "total": "0.00", "count": 0, "currency": c.currency})
        entry["count"] += 1
        if entry["currency"] == c.currency:
            entry["total"] = str(money(Decimal(entry["total"]) + money(c.amount)))
        else:
            entry.setdefault("other_currencies", {})
            _add(entry["other_currencies"], c.currency, c.amount)

    payment_stmt = select(RentPayment)
    if start:
        payment_stmt = payment_stmt.where(RentPayment.paid_at >= start)
    if end:
        payment_stmt = payment_stmt.where(RentPayment.paid_at <= end)
    payments = db.scalars(payment_stmt).all()
    rent_collected: dict[str, str] = {}
    payment_daily: dict[str, dict] = {}
    for p in payments:
        _add(rent_collected, p.currency, p.amount)
        month_entry(p.paid_at.strftime("%Y-%m"))["collected_usd"] += to_usd(p.amount, p.currency, fx)
        day = p.paid_at.date().isoformat()
        entry = payment_daily.setdefault(day, {"date": day, "total": "0.00", "count": 0, "currency": p.currency})
        entry["count"] += 1
        if entry["currency"] == p.currency:
            entry["total"] = str(money(Decimal(entry["total"]) + money(p.amount)))
        else:
            entry.setdefault("other_currencies", {})
            _add(entry["other_currencies"], p.currency, p.amount)

    count_stmt = select(Stall.status, func.count(Stall.id)).group_by(Stall.status)
    stall_status = {status: cnt for status, cnt in db.execute(count_stmt).all()}
    total_stalls = sum(stall_status.values())

    return {
        "date_from": date_from.isoformat() if date_from else None,
        "date_to": date_to.isoformat() if date_to else None,
        "rent": {
            "charges_total_by_currency": charges_total,
            "collected_by_currency": rent_collected,
            "outstanding_by_currency": rent_outstanding,
            "charges_count": len(charges),
            "paid_count": sum(1 for c in charges if c.status == "paid"),
            "unpaid_count": sum(1 for c in charges if c.status in ("unpaid", "partial") and c.charge_date <= today),
            "charges_daily": sorted(daily.values(), key=lambda d: d["date"]),
            "collected_daily": sorted(payment_daily.values(), key=lambda d: d["date"]),
        },
        "stall_status": stall_status,
        "occupancy": {
            "total": total_stalls,
            "occupied": stall_status.get("occupied", 0),
            "percent": round(stall_status.get("occupied", 0) / total_stalls * 100, 1) if total_stalls else 0,
        },
        "entrances": entrance_breakdown(db),
        "payment_methods": payment_method_breakdown(list(payments), fx),
        "monthly": [{k: (str(money(v)) if isinstance(v, Decimal) else v) for k, v in m.items()}
                    for m in sorted(monthly.values(), key=lambda m: m["month"])],
        "exchange_rate_khr": str(fx),
    }


@router.get("/reports/forecast")
def report_forecast(year: int | None = None, month: int | None = None, db: Session = Depends(get_db)):
    """Predicted rent collected per entrance for a billing month (default: the current month)."""
    today = date.today()
    year = year or today.year
    month = month or today.month
    if not (2000 <= year <= 2100 and 1 <= month <= 12):
        raise HTTPException(status_code=422, detail="Choose a valid billing month")
    try:
        return forecast_month(db, year, month)
    except ForecastUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
