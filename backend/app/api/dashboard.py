from datetime import date, datetime, timedelta
from decimal import Decimal
from fastapi import Depends, HTTPException
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from app.api.deps import router
from app.api.rentals import month_bounds, serialize_payment
from app.core.helpers import (
    ENTRANCES, default_daily_rate, entrance_of, exchange_rate_khr, get_setting, money, supported_currencies, to_usd,
)
from app.db.session import get_db
from app.models import (
    AuditLog, RentCharge, RentPayment, Stall, StallRental, User, Vendor,
)
from app.schemas import AuditLogOut, RentPaymentOut

ZERO = Decimal("0.00")


def entrance_breakdown(db: Session) -> list[dict]:
    buckets = {key: {"key": key, "label": label, "first_code": f"A{low:03d}", "last_code": f"A{high:03d}",
                     "total": 0, "occupied": 0, "available": 0, "reserved": 0, "maintenance": 0}
               for key, label, low, high in ENTRANCES}
    for code, status in db.execute(select(Stall.stall_code, Stall.status)).all():
        key = entrance_of(code)
        if key is None:
            continue
        bucket = buckets[key]
        bucket["total"] += 1
        if status in bucket:
            bucket[status] += 1
    for bucket in buckets.values():
        bucket["occupancy_percent"] = round(bucket["occupied"] / bucket["total"] * 100, 1) if bucket["total"] else 0
    return list(buckets.values())


def payment_method_breakdown(payments: list[RentPayment], rate: Decimal) -> dict[str, dict]:
    methods: dict[str, dict] = {}
    for p in payments:
        entry = methods.setdefault(p.payment_method, {"count": 0, "amount_usd": ZERO})
        entry["count"] += 1
        entry["amount_usd"] = money(entry["amount_usd"] + to_usd(p.amount, p.currency, rate))
    return {k: {"count": v["count"], "amount_usd": str(v["amount_usd"])} for k, v in methods.items()}


def overdue_alerts(db: Session, today: date, limit: int = 10) -> list[dict]:
    """Rentals with unpaid or partial charges dated today or earlier, largest balance first."""
    due = (RentCharge.amount - RentCharge.paid_amount)
    rows = db.execute(
        select(RentCharge.rental_id, func.count(RentCharge.id), func.sum(due), func.min(RentCharge.charge_date))
        .where(RentCharge.status.in_(("unpaid", "partial")), RentCharge.charge_date <= today)
        .group_by(RentCharge.rental_id)
        .order_by(func.sum(due).desc())
        .limit(limit)
    ).all()
    alerts = []
    for rental_id, count, amount, oldest in rows:
        rental = db.get(StallRental, rental_id)
        stall = db.get(Stall, rental.stall_id) if rental else None
        vendor = db.get(Vendor, rental.vendor_id) if rental else None
        alerts.append({
            "rental_id": rental_id,
            "stall_id": stall.id if stall else None,
            "stall_code": stall.stall_code if stall else None,
            "vendor_name": vendor.name if vendor else None,
            "charges": count,
            "due_amount": str(money(amount)),
            "currency": rental.currency if rental else "USD",
            "oldest_date": oldest.isoformat() if oldest else None,
            "overdue": bool(oldest and oldest < today),
        })
    return alerts


@router.get("/dashboard")
def dashboard(year: int | None = None, month: int | None = None, db: Session = Depends(get_db)):
    today = date.today()
    year = year or today.year
    month = month or today.month
    if not (2000 <= year <= 2100 and 1 <= month <= 12):
        raise HTTPException(status_code=422, detail="Choose a valid billing month")
    month_start, month_end = month_bounds(year, month)
    day_start = datetime.combine(today, datetime.min.time())
    day_end = datetime.combine(today, datetime.max.time())
    rate = default_daily_rate(db)
    fx = exchange_rate_khr(db)

    total = db.scalar(select(func.count(Stall.id))) or 0
    occupied = db.scalar(select(func.count(Stall.id)).where(Stall.status == "occupied")) or 0
    available = db.scalar(select(func.count(Stall.id)).where(Stall.status == "available")) or 0
    reserved = db.scalar(select(func.count(Stall.id)).where(Stall.status == "reserved")) or 0
    maintenance = db.scalar(select(func.count(Stall.id)).where(Stall.status == "maintenance")) or 0
    active_rentals = db.scalar(select(func.count(StallRental.id)).where(StallRental.status == "active")) or 0
    total_vendors = db.scalar(select(func.count(Vendor.id))) or 0
    active_vendors = db.scalar(select(func.count(Vendor.id)).where(Vendor.status == "active")) or 0

    # Outstanding and unpaid counts only include charges already due (dated today or earlier);
    # charges pre-generated for later days of the month are not yet owed.
    due_charges = db.scalars(select(RentCharge).where(
        RentCharge.status.in_(("unpaid", "partial")), RentCharge.charge_date <= today)).all()
    outstanding = sum((max(money(c.amount) - money(c.paid_amount), ZERO) for c in due_charges), ZERO)
    outstanding_usd = sum((to_usd(max(money(c.amount) - money(c.paid_amount), ZERO), c.currency, fx)
                           for c in due_charges), ZERO)
    unpaid_charges = len(due_charges)
    overdue_charges = sum(1 for c in due_charges if c.charge_date < today)

    today_payments = db.scalars(select(RentPayment).where(
        RentPayment.paid_at >= day_start, RentPayment.paid_at <= day_end
    )).all()
    rent_collected_today = sum((money(p.amount) for p in today_payments), ZERO)
    today_rent_by_currency: dict[str, str] = {}
    for p in today_payments:
        today_rent_by_currency[p.currency] = str(money(today_rent_by_currency.get(p.currency, "0") or 0) + money(p.amount))

    # ---- Monthly strategy ----
    leases = db.scalars(select(StallRental).where(
        StallRental.start_date <= month_end,
        (StallRental.end_date.is_(None)) | (StallRental.end_date >= month_start),
    )).all()
    projected_usd = ZERO
    leases_in_month = 0
    for lease in leases:
        if lease.status != "active" and lease.end_date is None:
            continue
        first = max(lease.start_date, month_start)
        last = min(lease.end_date, month_end) if lease.end_date else month_end
        days = (last - first).days + 1
        if days <= 0:
            continue
        leases_in_month += 1
        projected_usd += to_usd(money(lease.daily_rate) * days, lease.currency, fx)
    projected_usd = money(projected_usd)

    month_payments = db.scalars(select(RentPayment).where(
        RentPayment.paid_at >= datetime.combine(month_start, datetime.min.time()),
        RentPayment.paid_at < datetime.combine(month_end + timedelta(days=1), datetime.min.time()),
    )).all()
    collected_month_usd = money(sum((to_usd(p.amount, p.currency, fx) for p in month_payments), ZERO))
    collected_by_currency: dict[str, str] = {}
    for p in month_payments:
        collected_by_currency[p.currency] = str(money(Decimal(collected_by_currency.get(p.currency, "0")) + money(p.amount)))
    riel_received = money(sum((money(p.tender_khr) for p in month_payments if p.tender_khr is not None), ZERO))

    month_charges = db.scalars(select(RentCharge).where(
        RentCharge.charge_date >= month_start, RentCharge.charge_date <= month_end)).all()
    billed_month_usd = money(sum((to_usd(c.amount, c.currency, fx) for c in month_charges), ZERO))
    accrued_cutoff = min(today, month_end)
    outstanding_month_usd = money(sum((
        to_usd(max(money(c.amount) - money(c.paid_amount), ZERO), c.currency, fx)
        for c in month_charges if c.charge_date <= accrued_cutoff), ZERO))

    recent_payments = db.scalars(select(RentPayment).order_by(RentPayment.paid_at.desc(), RentPayment.id.desc()).limit(6)).all()
    recent_logs = db.scalars(select(AuditLog).order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(6)).all()
    log_users = {u.id: u.full_name for u in db.scalars(select(User)).all()}

    return {
        "total_stalls": total,
        "occupied_stalls": occupied,
        "available_stalls": available,
        "reserved_stalls": reserved,
        "maintenance_stalls": maintenance,
        "active_rentals": active_rentals,
        "daily_potential_rent_usd": str(money(Decimal(occupied) * rate)),
        "occupancy_percent": round((occupied / total) * 100, 1) if total else 0,
        "total_vendors": total_vendors,
        "active_vendors": active_vendors,
        "rent_collected_today": str(money(rent_collected_today)),
        "today_rent_by_currency": today_rent_by_currency,
        "rent_outstanding": str(money(outstanding)),
        "rent_outstanding_usd": str(money(outstanding_usd)),
        "unpaid_charges": unpaid_charges,
        "overdue_charges": overdue_charges,
        "market_name": get_setting(db, "market_name", "PSA Market"),
        "default_daily_rate": str(rate),
        "exchange_rate_khr": str(fx),
        "supported_currencies": supported_currencies(db),
        "today": today.isoformat(),
        "month": {
            "year": year,
            "month": month,
            "days_in_month": month_end.day,
            "monthly_rate_per_stall": str(money(rate * month_end.day)),
            "active_leases": leases_in_month,
            "projected_revenue_usd": str(projected_usd),
            "billed_usd": str(billed_month_usd),
            "collected_usd": str(collected_month_usd),
            "collected_khr": str(money(collected_month_usd * fx)),
            "collected_by_currency": collected_by_currency,
            "riel_cash_received": str(riel_received),
            "outstanding_usd": str(outstanding_month_usd),
            "collection_percent": round(float(collected_month_usd / projected_usd * 100), 1) if projected_usd else 0,
            "payments_count": len(month_payments),
            "payment_methods": payment_method_breakdown(list(month_payments), fx),
        },
        "entrances": entrance_breakdown(db),
        "alerts": overdue_alerts(db, today),
        "recent_payments": [RentPaymentOut.model_validate(serialize_payment(db, p)).model_dump(mode="json") for p in recent_payments],
        "recent_activity": [AuditLogOut(
            id=log.id,
            user_id=log.user_id,
            username=log_users.get(log.user_id) if log.user_id else "system",
            action=log.action,
            entity_type=log.entity_type,
            entity_id=log.entity_id,
            details=log.details,
            created_at=log.created_at,
        ).model_dump(mode="json") for log in recent_logs],
    }
