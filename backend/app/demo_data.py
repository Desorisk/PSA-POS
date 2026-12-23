"""Optional idempotent sample data for exploring stall rentals locally.

Run with: docker compose exec backend python -m app.demo_data
Does not wipe existing records; skips items that already exist.
"""
from datetime import date, datetime, timedelta
from decimal import Decimal
from sqlalchemy import select
from app.db.session import Base, SessionLocal, engine
from app import models  # noqa: F401
from app.core.helpers import default_daily_rate
from app.models import RentCharge, RentPayment, Stall, StallRental, Vendor


def main():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        today = date.today()
        stalls = {s.stall_code: s for s in db.scalars(select(Stall)).all()}
        if not stalls:
            print("Run 'python -m app.seed' first.")
            return

        # Vendors
        vendor_data = [
            ("Sophea Food Stall", "+855 12 345 678", "North entrance, row A"),
            ("Dara Fresh Produce", "+855 77 889 900", "North entrance, row B"),
            ("Maly Beverage Corner", "+855 15 222 333", "South entrance, row A"),
        ]
        vendors = []
        for name, phone, address in vendor_data:
            v = db.scalar(select(Vendor).where(Vendor.name == name))
            if not v:
                v = Vendor(name=name, phone=phone, address=address, status="active")
                db.add(v)
                db.flush()
            vendors.append(v)

        # Rentals on available stalls, with daily charges and rent payments
        rate = default_daily_rate(db)  # the daily_rent_usd setting (USD 5.00 by default)
        rental_specs = [("A001", vendors[0], rate, "USD"), ("A002", vendors[1], rate, "USD")]
        for code, vendor, rate, currency in rental_specs:
            stall = stalls.get(code)
            if not stall or stall.status != "available":
                continue
            rental = StallRental(
                stall_id=stall.id, vendor_id=vendor.id, start_date=today - timedelta(days=2),
                daily_rate=rate, currency=currency, status="active",
            )
            stall.status = "occupied"
            db.add(rental)
            db.flush()
            for days_ago in (1, 0):
                cdate = today - timedelta(days=days_ago)
                charge = db.scalar(select(RentCharge).where(
                    RentCharge.rental_id == rental.id, RentCharge.charge_date == cdate
                ))
                if not charge:
                    charge = RentCharge(
                        rental_id=rental.id, charge_date=cdate, amount=rate,
                        paid_amount=rate if days_ago == 1 else Decimal("0.00"),
                        currency=currency, status="paid" if days_ago == 1 else "unpaid",
                    )
                    db.add(charge)
                    db.flush()
                    if days_ago == 1:
                        db.add(RentPayment(
                            rental_id=rental.id, amount=rate, currency=currency,
                            payment_method="cash", paid_at=datetime.utcnow() - timedelta(days=1),
                        ))

        db.commit()
        print("Demo data ensured: 3 vendors, 2 active rentals, and rent charges/payments.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
