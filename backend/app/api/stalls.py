from datetime import date
from decimal import Decimal
from fastapi import Depends, HTTPException
from sqlalchemy import select, func
from sqlalchemy.orm import Session, selectinload
from app.api.deps import router
from app.core.helpers import audit, money
from app.db.session import get_db
from app.models import RentCharge, Stall, StallRental
from app.schemas import StallCreate, StallOut, StallUpdate, CurrentRentalBrief


def _rent_state(db: Session, rental_ids: list[int]) -> dict[int, tuple[str | None, Decimal, int]]:
    """Per rental: (payment_state, outstanding, unpaid_count) over charges dated today or earlier."""
    if not rental_ids:
        return {}
    rows = db.execute(
        select(
            RentCharge.rental_id,
            func.count(RentCharge.id),
            func.coalesce(func.sum(RentCharge.amount - RentCharge.paid_amount), 0),
            func.count(RentCharge.id).filter(RentCharge.status == "unpaid"),
            func.count(RentCharge.id).filter(RentCharge.status == "partial"),
        )
        .where(RentCharge.rental_id.in_(rental_ids), RentCharge.charge_date <= date.today())
        .group_by(RentCharge.rental_id)
    ).all()
    result: dict[int, tuple[str | None, Decimal, int]] = {}
    for rental_id, total, outstanding, unpaid, partial in rows:
        state = None
        if total:
            state = "unpaid" if unpaid else "partial" if partial else "paid"
        result[rental_id] = (state, money(max(Decimal(outstanding), Decimal("0.00"))), unpaid + partial)
    return result


def serialize_stalls(db: Session, stalls: list[Stall]) -> list[StallOut]:
    ids = [s.id for s in stalls]
    active_rentals = db.scalars(
        select(StallRental)
        .options(selectinload(StallRental.vendor))
        .where(StallRental.stall_id.in_(ids), StallRental.status == "active")
        .order_by(StallRental.start_date)
    ).all() if ids else []
    by_stall = {r.stall_id: r for r in active_rentals}  # latest start wins
    states = _rent_state(db, [r.id for r in active_rentals])
    out = []
    for stall in stalls:
        active = by_stall.get(stall.id)
        current = None
        state, outstanding, unpaid = None, Decimal("0.00"), 0
        if active and active.vendor:
            current = CurrentRentalBrief(
                id=active.id,
                vendor_id=active.vendor_id,
                vendor_name=active.vendor.name,
                start_date=active.start_date,
                end_date=active.end_date,
                daily_rate=active.daily_rate,
                currency=active.currency,
            )
            state, outstanding, unpaid = states.get(active.id, (None, Decimal("0.00"), 0))
        out.append(StallOut(
            id=stall.id,
            stall_code=stall.stall_code,
            name=stall.name,
            location_note=stall.location_note,
            status=stall.status,
            current_rental=current,
            payment_state=state,
            outstanding_amount=outstanding,
            unpaid_charges=unpaid,
        ))
    return out


def serialize_stall(db: Session, stall: Stall) -> StallOut:
    return serialize_stalls(db, [stall])[0]


@router.get("/stalls", response_model=list[StallOut])
def list_stalls(status: str | None = None, q: str | None = None, skip: int = 0, limit: int = 500,
                db: Session = Depends(get_db)):
    stmt = select(Stall)
    if status and status != "all":
        stmt = stmt.where(Stall.status == status)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where((Stall.stall_code.ilike(like)) | (Stall.name.ilike(like)) | (Stall.location_note.ilike(like)))
    stalls = db.scalars(stmt.order_by(Stall.stall_code).offset(skip).limit(limit)).all()
    return serialize_stalls(db, list(stalls))


@router.get("/stalls/{stall_id}", response_model=StallOut)
def get_stall(stall_id: int, db: Session = Depends(get_db)):
    stall = db.get(Stall, stall_id)
    if not stall:
        raise HTTPException(status_code=404, detail="Stall not found")
    return serialize_stall(db, stall)


@router.post("/stalls", response_model=StallOut, status_code=201)
def create_stall(payload: StallCreate, db: Session = Depends(get_db)):
    code = payload.stall_code.strip().upper()
    if db.scalar(select(Stall).where(Stall.stall_code == code)):
        raise HTTPException(status_code=409, detail=f"Stall code '{code}' already exists")
    stall = Stall(stall_code=code, name=payload.name, location_note=payload.location_note, status=payload.status)
    db.add(stall)
    db.flush()
    audit(db, "create", "stall", stall.id, code)
    db.commit()
    db.refresh(stall)
    return serialize_stall(db, stall)


@router.patch("/stalls/{stall_id}", response_model=StallOut)
def update_stall(stall_id: int, payload: StallUpdate, db: Session = Depends(get_db)):
    stall = db.get(Stall, stall_id)
    if not stall:
        raise HTTPException(status_code=404, detail="Stall not found")
    data = payload.model_dump(exclude_unset=True)
    if "status" in data and data["status"] == "available":
        active = db.scalar(select(StallRental.id).where(StallRental.stall_id == stall_id, StallRental.status == "active"))
        if active:
            raise HTTPException(status_code=409, detail="End the active rental before marking this stall available")
    for key, value in data.items():
        setattr(stall, key, value)
    audit(db, "update", "stall", stall.id, ", ".join(data.keys()))
    db.commit()
    db.refresh(stall)
    return serialize_stall(db, stall)


@router.delete("/stalls/{stall_id}", status_code=204)
def delete_stall(stall_id: int, db: Session = Depends(get_db)):
    stall = db.get(Stall, stall_id)
    if not stall:
        raise HTTPException(status_code=404, detail="Stall not found")
    if db.scalar(select(func.count(StallRental.id)).where(StallRental.stall_id == stall_id)):
        raise HTTPException(status_code=409, detail="Cannot delete a stall with rental history")
    audit(db, "delete", "stall", stall.id, stall.stall_code)
    db.delete(stall)
    db.commit()
