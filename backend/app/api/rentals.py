import calendar
from datetime import date, datetime, timedelta
from decimal import Decimal
from fastapi import Depends, HTTPException, Query
from sqlalchemy import delete, select, func
from sqlalchemy.orm import Session, selectinload
from app.api.deps import router
from app.core.helpers import (
    audit, default_daily_rate, exchange_rate_khr, get_user_by_username, money, to_currency, validate_currency,
)
from app.core.auth import current_username
from app.db.session import get_db
from app.models import RentCharge, RentPayment, Stall, StallRental, User, Vendor
from app.schemas import (
    EndRentalIn, MonthlyChargesOut, RentalCreate, RentalOut, RentalUpdate,
    RentChargeOut, RentCollectionCreate, RentCollectionOut, RentPaymentCreate, RentPaymentOut,
)


def month_bounds(year: int, month: int) -> tuple[date, date]:
    return date(year, month, 1), date(year, month, calendar.monthrange(year, month)[1])


def generate_charges_for_range(db: Session, rental: StallRental, start: date, end: date) -> int:
    """Idempotently add one charge per day for `rental` between start and end (inclusive),
    clipped to the lease's own start/end dates. Returns the number of charges created."""
    first = max(start, rental.start_date)
    last = min(end, rental.end_date) if rental.end_date else end
    if last < first:
        return 0
    existing = set(db.scalars(select(RentCharge.charge_date).where(
        RentCharge.rental_id == rental.id,
        RentCharge.charge_date >= first,
        RentCharge.charge_date <= last,
    )).all())
    created = 0
    day = first
    while day <= last:
        if day not in existing:
            db.add(RentCharge(
                rental_id=rental.id,
                charge_date=day,
                amount=money(rental.daily_rate),
                paid_amount=Decimal("0.00"),
                currency=rental.currency,
                status="unpaid",
            ))
            created += 1
        day += timedelta(days=1)
    return created


class Lookup:
    """Bulk-loaded related rows for list endpoints.

    The session identity map only holds objects weakly, so per-row ``db.get`` calls re-query the
    database for every row; one IN query per table keeps large lists fast."""

    def __init__(self, db: Session, rental_ids=(), charge_ids=(), user_ids=()):
        charge_ids = {i for i in charge_ids if i}
        self.charges = {c.id: c for c in db.scalars(select(RentCharge).where(RentCharge.id.in_(charge_ids)))} if charge_ids else {}
        rental_ids = set(rental_ids) | {c.rental_id for c in self.charges.values()}
        self.rentals = {r.id: r for r in db.scalars(select(StallRental).where(StallRental.id.in_(rental_ids)))} if rental_ids else {}
        stall_ids = {r.stall_id for r in self.rentals.values()}
        vendor_ids = {r.vendor_id for r in self.rentals.values()}
        self.stalls = {x.id: x for x in db.scalars(select(Stall).where(Stall.id.in_(stall_ids)))} if stall_ids else {}
        self.vendors = {x.id: x for x in db.scalars(select(Vendor).where(Vendor.id.in_(vendor_ids)))} if vendor_ids else {}
        user_ids = {i for i in user_ids if i}
        self.users = {u.id: u for u in db.scalars(select(User).where(User.id.in_(user_ids)))} if user_ids else {}


def rental_charge_stats(db: Session, rental_ids) -> dict[int, tuple[Decimal, int]]:
    """Outstanding balance and charge count per rental, in one grouped query."""
    rows = db.execute(select(
        RentCharge.rental_id,
        func.coalesce(func.sum(RentCharge.amount - RentCharge.paid_amount), 0),
        func.count(RentCharge.id),
    ).where(RentCharge.rental_id.in_(list(rental_ids))).group_by(RentCharge.rental_id)).all()
    return {rid: (Decimal(out), cnt) for rid, out, cnt in rows}


def serialize_rental(db: Session, rental: StallRental, stats: dict | None = None, lk: Lookup | None = None) -> RentalOut:
    if stats is None:
        stats = rental_charge_stats(db, [rental.id])
    outstanding, total = stats.get(rental.id, (Decimal("0.00"), 0))
    stall = lk.stalls.get(rental.stall_id) if lk else db.get(Stall, rental.stall_id)
    vendor = lk.vendors.get(rental.vendor_id) if lk else db.get(Vendor, rental.vendor_id)
    return RentalOut(
        id=rental.id,
        stall_id=rental.stall_id,
        vendor_id=rental.vendor_id,
        start_date=rental.start_date,
        end_date=rental.end_date,
        daily_rate=rental.daily_rate,
        currency=rental.currency,
        status=rental.status,
        stall_code=stall.stall_code if stall else None,
        vendor_name=vendor.name if vendor else None,
        outstanding_amount=money(max(outstanding, Decimal("0.00"))),
        total_charges=total,
    )


def serialize_charge(db: Session, charge: RentCharge, lk: Lookup | None = None) -> RentChargeOut:
    if lk:
        rental = lk.rentals.get(charge.rental_id)
        stall = lk.stalls.get(rental.stall_id) if rental else None
        vendor = lk.vendors.get(rental.vendor_id) if rental else None
    else:
        rental = db.get(StallRental, charge.rental_id)
        stall = db.get(Stall, rental.stall_id) if rental else None
        vendor = db.get(Vendor, rental.vendor_id) if rental else None
    due = max(money(charge.amount) - money(charge.paid_amount), Decimal("0.00"))
    return RentChargeOut(
        id=charge.id,
        rental_id=charge.rental_id,
        charge_date=charge.charge_date,
        amount=money(charge.amount),
        paid_amount=money(charge.paid_amount),
        due_amount=due,
        currency=charge.currency,
        status=charge.status,
        stall_id=stall.id if stall else None,
        stall_code=stall.stall_code if stall else None,
        vendor_id=vendor.id if vendor else None,
        vendor_name=vendor.name if vendor else None,
    )


def serialize_payment(db: Session, payment: RentPayment, lk: Lookup | None = None) -> RentPaymentOut:
    if payment.charge_id:
        charge = lk.charges.get(payment.charge_id) if lk else db.get(RentCharge, payment.charge_id)
    else:
        # Payments recorded before charge_id existed: derive the charge by rental and payment date.
        charge = db.scalar(select(RentCharge).where(
            RentCharge.rental_id == payment.rental_id,
            RentCharge.charge_date == payment.paid_at.date(),
        ))
    if lk:
        rental = lk.rentals.get(payment.rental_id)
        stall = lk.stalls.get(rental.stall_id) if rental else None
        vendor = lk.vendors.get(rental.vendor_id) if rental else None
        actor = lk.users.get(payment.received_by_user_id) if payment.received_by_user_id else None
    else:
        rental = db.get(StallRental, payment.rental_id)
        stall = db.get(Stall, rental.stall_id) if rental else None
        vendor = db.get(Vendor, rental.vendor_id) if rental else None
        actor = db.get(User, payment.received_by_user_id) if payment.received_by_user_id else None
    return RentPaymentOut(
        id=payment.id,
        rental_id=payment.rental_id,
        charge_id=charge.id if charge else None,
        received_by_user_id=payment.received_by_user_id,
        amount=money(payment.amount),
        currency=payment.currency,
        payment_method=payment.payment_method,
        reference=payment.reference,
        paid_at=payment.paid_at,
        charge_date=charge.charge_date if charge else None,
        stall_code=stall.stall_code if stall else None,
        vendor_name=vendor.name if vendor else None,
        received_by=actor.full_name if actor else None,
        received_by_username=actor.email.split("@", 1)[0] if actor else None,
        receipt_no=payment.receipt_no or f"R{payment.paid_at:%Y%m%d}-{payment.id:05d}",
        tender_usd=money(payment.tender_usd) if payment.tender_usd is not None else None,
        tender_khr=money(payment.tender_khr) if payment.tender_khr is not None else None,
        exchange_rate=money(payment.exchange_rate) if payment.exchange_rate is not None else None,
        note=payment.note,
    )


@router.get("/rentals", response_model=list[RentalOut])
def list_rentals(status: str | None = None, q: str | None = None, stall_id: int | None = None,
                 vendor_id: int | None = None, db: Session = Depends(get_db)):
    stmt = select(StallRental)
    if status and status != "all":
        stmt = stmt.where(StallRental.status == status)
    if stall_id:
        stmt = stmt.where(StallRental.stall_id == stall_id)
    if vendor_id:
        stmt = stmt.where(StallRental.vendor_id == vendor_id)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.join(Stall, Stall.id == StallRental.stall_id).join(Vendor, Vendor.id == StallRental.vendor_id).where(
            (Stall.stall_code.ilike(like)) | (Vendor.name.ilike(like))
        )
    rentals = db.scalars(stmt.order_by(StallRental.start_date.desc(), StallRental.id.desc())).all()
    ids = [r.id for r in rentals]
    stats = rental_charge_stats(db, ids) if ids else {}
    lk = Lookup(db, rental_ids=ids)
    return [serialize_rental(db, r, stats, lk) for r in rentals]


@router.get("/rentals/{rental_id}", response_model=RentalOut)
def get_rental(rental_id: int, db: Session = Depends(get_db)):
    rental = db.get(StallRental, rental_id)
    if not rental:
        raise HTTPException(status_code=404, detail="Rental not found")
    return serialize_rental(db, rental)


@router.post("/rentals", response_model=RentalOut, status_code=201)
def create_rental(payload: RentalCreate, db: Session = Depends(get_db)):
    stall = db.get(Stall, payload.stall_id)
    vendor = db.get(Vendor, payload.vendor_id)
    if not stall or not vendor:
        raise HTTPException(status_code=404, detail="Stall or vendor not found")
    if stall.status != "available":
        raise HTTPException(status_code=409, detail="Stall is not available")
    if vendor.status != "active":
        raise HTTPException(status_code=409, detail="Vendor is inactive")
    if payload.end_date and payload.end_date < payload.start_date:
        raise HTTPException(status_code=422, detail="End date cannot be before start date")
    rate = default_daily_rate(db) if payload.daily_rate is None else money(payload.daily_rate)
    if rate < 0:
        raise HTTPException(status_code=422, detail="Daily rate cannot be negative")
    currency = validate_currency(db, payload.currency)
    rental = StallRental(
        stall_id=payload.stall_id,
        vendor_id=payload.vendor_id,
        start_date=payload.start_date,
        end_date=payload.end_date,
        daily_rate=rate,
        currency=currency,
        status="active",
    )
    stall.status = "occupied"
    db.add(rental)
    db.flush()
    audit(db, "create", "rental", rental.id, f"{stall.stall_code} -> {vendor.name} ({currency} {rental.daily_rate}/day)")
    if payload.generate_month_charges:
        _, month_end = month_bounds(payload.start_date.year, payload.start_date.month)
        created = generate_charges_for_range(db, rental, payload.start_date, month_end)
        if created:
            audit(db, "generate_charges", "rent_charge", rental.id,
                  f"{stall.stall_code}: prorated {created} day(s) x {currency} {rate} from {payload.start_date.isoformat()}")
    db.commit()
    db.refresh(rental)
    return serialize_rental(db, rental)


@router.patch("/rentals/{rental_id}", response_model=RentalOut)
def update_rental(rental_id: int, payload: RentalUpdate, db: Session = Depends(get_db)):
    rental = db.get(StallRental, rental_id)
    if not rental:
        raise HTTPException(status_code=404, detail="Rental not found")
    data = payload.model_dump(exclude_unset=True)
    if "end_date" in data and data["end_date"] and data["end_date"] < rental.start_date:
        raise HTTPException(status_code=422, detail="End date cannot be before start date")
    if "daily_rate" in data:
        if data["daily_rate"] is None or data["daily_rate"] < 0:
            raise HTTPException(status_code=422, detail="Daily rate cannot be negative")
        data["daily_rate"] = money(data["daily_rate"])
    if "currency" in data and data["currency"]:
        data["currency"] = validate_currency(db, data["currency"])
    if data.get("status") == "ended" and rental.status == "active":
        return end_rental(rental_id, EndRentalIn(end_date=data.get("end_date")), db)
    if data.get("status") == "active" and rental.status == "ended":
        raise HTTPException(status_code=409, detail="Use a new rental to reactivate an ended agreement")
    for key, value in data.items():
        setattr(rental, key, value)
    audit(db, "update", "rental", rental.id, ", ".join(data.keys()))
    db.commit()
    db.refresh(rental)
    return serialize_rental(db, rental)


@router.post("/rentals/{rental_id}/end", response_model=RentalOut)
def end_rental(rental_id: int, payload: EndRentalIn | None = None, db: Session = Depends(get_db)):
    rental = db.get(StallRental, rental_id)
    if not rental:
        raise HTTPException(status_code=404, detail="Rental not found")
    if rental.status != "active":
        raise HTTPException(status_code=409, detail="Rental is already ended")
    end_date = (payload.end_date if payload else None) or date.today()
    if end_date < rental.start_date:
        raise HTTPException(status_code=422, detail="End date cannot be before start date")
    rental.end_date = end_date
    rental.status = "ended"
    stall = db.get(Stall, rental.stall_id)
    if stall:
        stall.status = "available"
    # Charges pre-generated for days after the lease ends are void if nothing was paid on them.
    # Any charge with a payment is kept so finance history stays intact.
    removed = db.execute(delete(RentCharge).where(
        RentCharge.rental_id == rental.id,
        RentCharge.charge_date > end_date,
        RentCharge.paid_amount == 0,
    )).rowcount or 0
    detail = f"ended on {end_date.isoformat()}"
    if removed:
        detail += f"; removed {removed} unpaid future charge(s)"
    audit(db, "end", "rental", rental.id, detail)
    db.commit()
    db.refresh(rental)
    return serialize_rental(db, rental)


@router.post("/rentals/generate-daily-charges")
def generate_daily_charges(charge_date: date | None = None, db: Session = Depends(get_db)):
    target = charge_date or date.today()
    rentals = db.scalars(
        select(StallRental).where(
            StallRental.status == "active",
            StallRental.start_date <= target,
            (StallRental.end_date.is_(None)) | (StallRental.end_date >= target),
        )
    ).all()
    created = 0
    for rental in rentals:
        existing = db.scalar(select(RentCharge).where(
            RentCharge.rental_id == rental.id,
            RentCharge.charge_date == target,
        ))
        if existing:
            continue
        db.add(RentCharge(
            rental_id=rental.id,
            charge_date=target,
            amount=money(rental.daily_rate),
            paid_amount=Decimal("0.00"),
            currency=rental.currency,
            status="unpaid",
        ))
        created += 1
    if created:
        audit(db, "generate_charges", "rent_charge", None, f"{target.isoformat()}: {created} charge(s)")
    db.commit()
    return {"charge_date": target.isoformat(), "created": created, "active_rentals_checked": len(rentals)}


@router.post("/rentals/generate-monthly-charges", response_model=MonthlyChargesOut)
def generate_monthly_charges(year: int = Query(ge=2000, le=2100), month: int = Query(ge=1, le=12),
                             db: Session = Depends(get_db)):
    """One charge per active lease per day of the month. Leases starting or ending mid-month are
    prorated by only charging the days they cover. Safe to run repeatedly."""
    start, end = month_bounds(year, month)
    rentals = db.scalars(select(StallRental).where(
        StallRental.status == "active",
        StallRental.start_date <= end,
        (StallRental.end_date.is_(None)) | (StallRental.end_date >= start),
    )).all()
    created = sum(generate_charges_for_range(db, r, start, end) for r in rentals)
    if created:
        audit(db, "generate_charges", "rent_charge", None, f"{year}-{month:02d}: {created} charge(s) for {len(rentals)} lease(s)")
    db.commit()
    return MonthlyChargesOut(year=year, month=month, days_in_month=end.day, created=created,
                             active_rentals_checked=len(rentals))


@router.get("/rent-charges", response_model=list[RentChargeOut])
def list_rent_charges(status: str | None = None, rental_id: int | None = None,
                      date_from: date | None = None, date_to: date | None = None,
                      due_only: bool = False, limit: int = 300, db: Session = Depends(get_db)):
    stmt = select(RentCharge)
    if status and status != "all":
        stmt = stmt.where(RentCharge.status == status)
    if due_only:
        stmt = stmt.where(RentCharge.status.in_(("unpaid", "partial")))
    if rental_id:
        stmt = stmt.where(RentCharge.rental_id == rental_id)
    if date_from:
        stmt = stmt.where(RentCharge.charge_date >= date_from)
    if date_to:
        stmt = stmt.where(RentCharge.charge_date <= date_to)
    rows = db.scalars(stmt.order_by(RentCharge.charge_date.desc(), RentCharge.id.desc()).limit(limit)).all()
    lk = Lookup(db, rental_ids={r.rental_id for r in rows})
    return [serialize_charge(db, r, lk) for r in rows]


def _tender(db: Session, payload: RentPaymentCreate, amount: Decimal, currency: str):
    """Validate a split USD/KHR tender. Returns (tender_usd, tender_khr, rate, change_due)."""
    rate = exchange_rate_khr(db)
    if payload.tender_usd is None and payload.tender_khr is None:
        return None, None, rate, Decimal("0.00")
    usd, khr = money(payload.tender_usd), money(payload.tender_khr)
    received = to_currency(usd, khr, rate, currency)
    if received < amount:
        raise HTTPException(status_code=422, detail=(
            f"Tendered {currency} {received} (USD {usd} + KHR {khr:.0f} at {rate:.0f}) "
            f"does not cover the payment of {currency} {amount}"))
    return usd, khr, rate, money(received - amount)


def _record_payment(db: Session, charge: RentCharge, amount: Decimal, payload: RentPaymentCreate,
                    actor: User | None, now: datetime, receipt_no: str | None,
                    tender: tuple | None) -> RentPayment:
    payment = RentPayment(
        rental_id=charge.rental_id,
        charge_id=charge.id,
        received_by_user_id=actor.id if actor else None,
        amount=amount,
        currency=charge.currency,
        payment_method=payload.payment_method,
        reference=payload.reference,
        note=payload.note,
        paid_at=now,
        receipt_no=receipt_no,
        tender_usd=tender[0] if tender else None,
        tender_khr=tender[1] if tender else None,
        exchange_rate=tender[2] if tender else None,
    )
    db.add(payment)
    db.flush()
    if not payment.receipt_no:
        payment.receipt_no = f"R{now:%Y%m%d}-{payment.id:05d}"
    charge.paid_amount = money(charge.paid_amount) + amount
    charge.status = "paid" if charge.paid_amount >= charge.amount else "partial"
    return payment


@router.post("/rent-charges/{charge_id}/payments", response_model=RentPaymentOut, status_code=201)
def pay_rent_charge(charge_id: int, payload: RentPaymentCreate, db: Session = Depends(get_db)):
    charge = db.get(RentCharge, charge_id)
    if not charge:
        raise HTTPException(status_code=404, detail="Rent charge not found")
    due = money(charge.amount) - money(charge.paid_amount)
    amount = money(payload.amount)
    if due <= 0:
        raise HTTPException(status_code=409, detail="This charge is already fully paid")
    if amount > due:
        raise HTTPException(status_code=422, detail=f"Payment exceeds remaining balance of {due}")
    usd, khr, rate, _change = _tender(db, payload, amount, charge.currency)
    actor = get_user_by_username(db, current_username() or "")
    payment = _record_payment(db, charge, amount, payload, actor, datetime.utcnow(), None,
                              (usd, khr, rate) if usd is not None else None)
    audit(db, "payment", "rent_charge", charge.id,
          f"{payment.receipt_no}: {charge.currency} {amount} via {payload.payment_method}")
    db.commit()
    db.refresh(payment)
    return serialize_payment(db, payment)


@router.post("/rentals/{rental_id}/collect", response_model=RentCollectionOut, status_code=201)
def collect_rent(rental_id: int, payload: RentCollectionCreate, db: Session = Depends(get_db)):
    """POS collection across several charges of one rental. The amount is applied oldest charge
    first; each charge gets its own RentPayment row, all sharing one receipt number."""
    rental = db.get(StallRental, rental_id)
    if not rental:
        raise HTTPException(status_code=404, detail="Rental not found")
    charges = db.scalars(select(RentCharge).where(
        RentCharge.id.in_(set(payload.charge_ids))
    ).order_by(RentCharge.charge_date, RentCharge.id)).all()
    if len(charges) != len(set(payload.charge_ids)):
        raise HTTPException(status_code=404, detail="One or more rent charges were not found")
    if any(c.rental_id != rental_id for c in charges):
        raise HTTPException(status_code=422, detail="All charges must belong to this rental")
    due_charges = [c for c in charges if money(c.amount) - money(c.paid_amount) > 0]
    if not due_charges:
        raise HTTPException(status_code=409, detail="The selected charges are already fully paid")
    total_due = sum((money(c.amount) - money(c.paid_amount) for c in due_charges), Decimal("0.00"))
    amount = money(payload.amount)
    if amount > total_due:
        raise HTTPException(status_code=422, detail=f"Payment exceeds remaining balance of {total_due}")
    currency = rental.currency
    usd, khr, rate, change = _tender(db, payload, amount, currency)

    actor = get_user_by_username(db, current_username() or "")
    now = datetime.utcnow()
    receipt_no: str | None = None
    remaining = amount
    payments: list[RentPayment] = []
    for charge in due_charges:
        if remaining <= 0:
            break
        part = min(remaining, money(charge.amount) - money(charge.paid_amount))
        # The physical tender is stored once, on the first row, so totals are not double counted.
        payment = _record_payment(db, charge, part, payload, actor, now, receipt_no,
                                  (usd, khr, rate) if (usd is not None and not payments) else None)
        receipt_no = payment.receipt_no
        payments.append(payment)
        remaining -= part
    stall = db.get(Stall, rental.stall_id)
    audit(db, "payment", "rental", rental.id,
          f"{receipt_no}: {currency} {amount} over {len(payments)} charge(s) for "
          f"{stall.stall_code if stall else rental.stall_id} via {payload.payment_method}")
    db.commit()
    return RentCollectionOut(
        receipt_no=receipt_no or "",
        rental_id=rental.id,
        total_applied=amount,
        currency=currency,
        tender_usd=usd,
        tender_khr=khr,
        exchange_rate=rate,
        change_due=change,
        payments=[serialize_payment(db, p) for p in payments],
    )


@router.get("/rent-payments", response_model=list[RentPaymentOut])
def list_rent_payments(limit: int = 200, receipt_no: str | None = None, rental_id: int | None = None,
                       charge_from: date | None = None, charge_to: date | None = None,
                       db: Session = Depends(get_db)):
    """`charge_from`/`charge_to` keep payments whose charge falls in that date range (e.g. one billing month)."""
    stmt = select(RentPayment)
    if charge_from or charge_to:
        stmt = stmt.join(RentCharge, RentCharge.id == RentPayment.charge_id)
        if charge_from:
            stmt = stmt.where(RentCharge.charge_date >= charge_from)
        if charge_to:
            stmt = stmt.where(RentCharge.charge_date <= charge_to)
    if receipt_no:
        stmt = stmt.where(RentPayment.receipt_no == receipt_no)
    if rental_id:
        stmt = stmt.where(RentPayment.rental_id == rental_id)
    rows = db.scalars(stmt.order_by(RentPayment.paid_at.desc(), RentPayment.id.desc()).limit(limit)).all()
    lk = Lookup(db, rental_ids={p.rental_id for p in rows}, charge_ids={p.charge_id for p in rows},
                user_ids={p.received_by_user_id for p in rows})
    return [serialize_payment(db, p, lk) for p in rows]
