from fastapi import Depends, HTTPException
from sqlalchemy import select, func
from sqlalchemy.orm import Session, selectinload
from app.api.deps import router
from app.core.helpers import audit
from app.db.session import get_db
from app.models import Vendor, Stall, StallRental
from app.schemas import VendorCreate, VendorOut, VendorUpdate


def serialize_vendor(db: Session, vendor: Vendor) -> VendorOut:
    rentals = db.scalars(
        select(StallRental)
        .options(selectinload(StallRental.stall))
        .where(StallRental.vendor_id == vendor.id)
    ).all()
    active_stalls = sorted(r.stall.stall_code for r in rentals if r.status == "active" and r.stall)
    return VendorOut(
        id=vendor.id,
        name=vendor.name,
        phone=vendor.phone,
        address=vendor.address,
        status=vendor.status,
        active_stalls=active_stalls,
        total_rentals=len(rentals),
    )


@router.get("/vendors", response_model=list[VendorOut])
def list_vendors(q: str | None = None, status: str | None = None, db: Session = Depends(get_db)):
    stmt = select(Vendor)
    if status and status != "all":
        stmt = stmt.where(Vendor.status == status)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where((Vendor.name.ilike(like)) | (Vendor.phone.ilike(like)) | (Vendor.address.ilike(like)))
    vendors = db.scalars(stmt.order_by(Vendor.name)).all()
    return [serialize_vendor(db, v) for v in vendors]


@router.get("/vendors/{vendor_id}", response_model=VendorOut)
def get_vendor(vendor_id: int, db: Session = Depends(get_db)):
    vendor = db.get(Vendor, vendor_id)
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")
    return serialize_vendor(db, vendor)


@router.post("/vendors", response_model=VendorOut, status_code=201)
def create_vendor(payload: VendorCreate, db: Session = Depends(get_db)):
    vendor = Vendor(**payload.model_dump())
    db.add(vendor)
    db.flush()
    audit(db, "create", "vendor", vendor.id, vendor.name)
    db.commit()
    db.refresh(vendor)
    return serialize_vendor(db, vendor)


@router.patch("/vendors/{vendor_id}", response_model=VendorOut)
def update_vendor(vendor_id: int, payload: VendorUpdate, db: Session = Depends(get_db)):
    vendor = db.get(Vendor, vendor_id)
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")
    data = payload.model_dump(exclude_unset=True)
    for key, value in data.items():
        setattr(vendor, key, value)
    audit(db, "update", "vendor", vendor.id, ", ".join(data.keys()))
    db.commit()
    db.refresh(vendor)
    return serialize_vendor(db, vendor)


@router.delete("/vendors/{vendor_id}", status_code=204)
def delete_vendor(vendor_id: int, db: Session = Depends(get_db)):
    vendor = db.get(Vendor, vendor_id)
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")
    if db.scalar(select(func.count(StallRental.id)).where(StallRental.vendor_id == vendor_id)):
        raise HTTPException(status_code=409, detail="Cannot delete a vendor with rental history")
    audit(db, "delete", "vendor", vendor.id, vendor.name)
    db.delete(vendor)
    db.commit()
