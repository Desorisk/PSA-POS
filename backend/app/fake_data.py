"""Realistic fake market data for demos and testing.

Run with: docker compose exec backend python -m app.fake_data

Adds ~6 months of history ending this month: vendors, active and ended leases (some prorated,
a few in KHR), one rent charge per lease day through the end of the current month, and payments
that follow different payer habits (prompt monthly, daily, late, partial, delinquent) with cash
split tender and ABA / ACLEDA KHQR. Also marks a few stalls reserved / under maintenance.

Additive and deterministic: existing records are kept, only stalls that are available and have
never been rented are used, and it refuses to run twice (it checks for its own vendors).
"""
import random
from calendar import monthrange
from datetime import date, datetime, time, timedelta
from decimal import ROUND_UP, Decimal
from sqlalchemy import select
from app import models  # noqa: F401
from app.db.schema_upgrade import ensure_schema
from app.db.session import Base, SessionLocal, engine
from app.models import AuditLog, MarketSetting, RentCharge, RentPayment, Stall, StallRental, User, Vendor

SEED = 2026
HISTORY_MONTHS = 6
ENTRANCE_OCCUPANCY = {"North": 0.86, "South": 0.74, "East": 0.64, "West": 0.52}
PROFILES = [("prompt", 45), ("daily", 18), ("late", 20), ("partial", 9), ("delinquent", 8)]
METHODS = [("cash", 45), ("aba_khqr", 35), ("acleda_khqr", 20)]

FAMILY = ["Chan", "Meas", "Kim", "Keo", "Ros", "Nhem", "Chea", "Tep", "Heng", "Lim", "Ly", "Sok", "Pich", "Chhun",
          "Phan", "Seng", "Huot", "Mao", "Kong", "Yim", "Sar", "Touch", "Var", "Prum", "Hong", "Nuon", "Ouk", "Svay"]
GIVEN = ["Sokha", "Dara", "Bopha", "Vannak", "Channary", "Kosal", "Sreyneang", "Rithy", "Maly", "Piseth",
         "Sopheaktra", "Sreymom", "Vuthy", "Sophal", "Chenda", "Rachana", "Kanha", "Bunthoeun", "Leakena",
         "Visal", "Sothea", "Narin", "Thida", "Kimsan", "Makara", "Raksmey", "Sovann", "Davy", "Phalla", "Samnang",
         "Chantha", "Pheakdey", "Mony", "Sreypov", "Vibol", "Nita", "Ratanak", "Somaly", "Borey", "Chamroeun"]
TRADES = ["Organic Vegetables", "Fresh Fish", "Pork & Beef", "Tropical Fruits", "Rice & Grains", "Dried Fish & Prahok",
          "Khmer Noodles", "Num Banh Chok", "Coffee & Iced Tea", "Sugar Cane Juice", "Spices & Kroeung", "Clothing",
          "Silk & Krama", "Shoes & Sandals", "Phone Accessories", "Household Goods", "Cosmetics", "Flowers",
          "Bakery & Num Pang", "Grilled Chicken", "Herbs & Greens", "Eggs & Poultry", "Kitchenware", "Toys & Stationery"]
PHONE_PREFIX = ["012", "015", "017", "077", "078", "085", "089", "092", "096", "097", "098", "010", "011", "016"]


def pick(rng: random.Random, weighted):
    return rng.choices([k for k, _ in weighted], weights=[w for _, w in weighted])[0]


def add_months(d: date, n: int) -> date:
    y, m = divmod(d.month - 1 + n, 12)
    return date(d.year + y, m + 1, 1)


def month_end(d: date) -> date:
    return date(d.year, d.month, monthrange(d.year, d.month)[1])


def entrance_of(code: str) -> str:
    n = int(code[1:])
    return ["North", "South", "East", "West"][min((n - 1) // 50, 3)]


def main():
    Base.metadata.create_all(bind=engine)
    ensure_schema(engine)
    db = SessionLocal()
    rng = random.Random(SEED)
    try:
        if db.scalar(select(Vendor).where(Vendor.address.like("%· PSA fake data"))):
            print("Fake data already generated (vendors with '· PSA fake data' exist). Nothing to do.")
            return
        stalls = db.scalars(select(Stall).order_by(Stall.stall_code)).all()
        if not stalls:
            print("Run 'python -m app.seed' first.")
            return

        setting = {s.setting_key: s.setting_value for s in db.scalars(select(MarketSetting)).all()}
        usd_rate = Decimal(setting.get("daily_rent_usd", "5.00"))
        fx = Decimal(setting.get("exchange_rate_khr", "4100"))
        khr_rate = (usd_rate * fx).quantize(Decimal("1"))
        admin = db.scalar(select(User).order_by(User.id))
        admin_id = admin.id if admin else None

        today = date.today()
        now = datetime.utcnow()
        hist_start = add_months(today.replace(day=1), -(HISTORY_MONTHS - 1))
        bill_end = month_end(today)

        rented_ids = set(db.scalars(select(StallRental.stall_id)).all())
        free = [s for s in stalls if s.status == "available" and s.id not in rented_ids]
        by_entrance: dict[str, list[Stall]] = {}
        for s in free:
            by_entrance.setdefault(entrance_of(s.stall_code), []).append(s)

        # ---------- vendors
        used_names: set[str] = set(db.scalars(select(Vendor.name)).all())
        used_phones: set[str] = set()

        def new_vendor(status: str = "active") -> Vendor:
            while True:
                name = f"{rng.choice(GIVEN)} {rng.choice(FAMILY)}"
                if name not in used_names:
                    break
            used_names.add(name)
            while True:
                phone = f"{rng.choice(PHONE_PREFIX)} {rng.randint(100, 999)} {rng.randint(100, 999)}"
                if phone not in used_phones:
                    break
            used_phones.add(phone)
            v = Vendor(name=name, phone=phone, address=f"{rng.choice(TRADES)} · PSA fake data", status=status)
            db.add(v)
            return v

        counters = {"vendors": 0, "leases": 0, "ended": 0, "charges": 0, "payments": 0, "receipts": 0}
        audits: list[AuditLog] = []

        def make_lease(stall: Stall, vendor: Vendor, start: date, end: date | None, currency: str) -> StallRental:
            rate = khr_rate if currency == "KHR" else usd_rate
            r = StallRental(stall_id=stall.id, vendor_id=vendor.id, start_date=start, end_date=end,
                            daily_rate=rate, currency=currency, status="ended" if end and end < today else "active")
            db.add(r)
            db.flush()
            counters["leases"] += 1
            audits.append(AuditLog(user_id=admin_id, action="create", entity_type="rental", entity_id=str(r.id),
                                   details=f"{stall.stall_code} -> {vendor.name} ({currency} {rate}/day)",
                                   created_at=datetime.combine(max(start, hist_start), time(rng.randint(1, 9), rng.randint(0, 59)))))
            if r.status == "ended":
                counters["ended"] += 1
                audits.append(AuditLog(user_id=admin_id, action="end", entity_type="rental", entity_id=str(r.id),
                                       details=f"{stall.stall_code} ended {end.isoformat()}",
                                       created_at=datetime.combine(end, time(rng.randint(1, 9), rng.randint(0, 59)))))
            return r

        def make_charges(r: StallRental) -> list[RentCharge]:
            first = max(r.start_date, hist_start)
            last = min(r.end_date or bill_end, bill_end)
            rows = []
            d = first
            while d <= last:
                rows.append(RentCharge(rental_id=r.id, charge_date=d, amount=r.daily_rate,
                                       paid_amount=Decimal("0.00"), currency=r.currency, status="unpaid"))
                d += timedelta(days=1)
            db.add_all(rows)
            db.flush()
            counters["charges"] += len(rows)
            return rows

        def pay(r: StallRental, stall: Stall, charges: list[RentCharge], when: datetime, last_fraction: Decimal | None = None):
            """One receipt covering `charges` oldest first; optionally only part of the last one."""
            if not charges or when > now:
                return
            method = pick(rng, METHODS)
            amounts = [c.amount - c.paid_amount for c in charges]
            if last_fraction is not None:
                amounts[-1] = (amounts[-1] * last_fraction).quantize(Decimal("0.01"))
            total = sum(amounts)
            tender_usd = tender_khr = None
            if method == "cash":
                if r.currency == "KHR":
                    tender_usd, tender_khr = Decimal("0"), (total / 1000).quantize(Decimal("1"), ROUND_UP) * 1000
                else:
                    style = rng.random()
                    if style < 0.4:
                        tender_usd, tender_khr = total, Decimal("0")
                    elif style < 0.7:
                        step = Decimal(10) if total < 60 else Decimal(50)
                        tender_usd, tender_khr = (total / step).quantize(Decimal("1"), ROUND_UP) * step, Decimal("0")
                    else:  # dollars plus the remainder in riel
                        whole = total.quantize(Decimal("1"), rounding="ROUND_FLOOR")
                        rest = ((total - whole) * fx / 100).quantize(Decimal("1"), ROUND_UP) * 100
                        tender_usd, tender_khr = whole, rest
            reference = None if method == "cash" else f"{'ABA' if method == 'aba_khqr' else 'ACL'}-{rng.randrange(16**8):08X}"
            receipt = None
            for i, (c, amt) in enumerate(zip(charges, amounts)):
                p = RentPayment(rental_id=r.id, charge_id=c.id, received_by_user_id=admin_id, amount=amt, currency=r.currency,
                                payment_method=method, reference=reference, paid_at=when, receipt_no=receipt,
                                tender_usd=tender_usd if i == 0 else None, tender_khr=tender_khr if i == 0 else None,
                                exchange_rate=fx, note="Monthly rent" if len(charges) > 7 else None)
                db.add(p)
                if receipt is None:
                    db.flush()
                    receipt = p.receipt_no = f"R{when:%Y%m%d}-{p.id:05d}"
                c.paid_amount += amt
                c.status = "paid" if c.paid_amount >= c.amount else "partial"
                counters["payments"] += 1
            counters["receipts"] += 1
            if when >= now - timedelta(days=10):
                audits.append(AuditLog(user_id=admin_id, action="payment", entity_type="rental", entity_id=str(r.id),
                                       details=f"{receipt}: {r.currency} {total} over {len(charges)} charge(s) for {stall.stall_code}",
                                       created_at=when))

        def at(d: date) -> datetime:
            # 07:00-17:00 Phnom Penh time, stored as naive UTC like the API does.
            return datetime.combine(d, time(rng.randint(0, 9), rng.randint(0, 59), rng.randint(0, 59)))

        def settle(r: StallRental, stall: Stall, charges: list[RentCharge], profile: str):
            months: dict[date, list[RentCharge]] = {}
            for c in charges:
                months.setdefault(c.charge_date.replace(day=1), []).append(c)
            for m, rows in sorted(months.items()):
                age = (today.year - m.year) * 12 + today.month - m.month  # 0 = current month
                first_day = rows[0].charge_date
                if profile == "prompt":
                    pay(r, stall, rows, at(first_day + timedelta(days=rng.randint(0, 5))))
                elif profile == "daily":
                    for c in rows:
                        if c.charge_date < today or (c.charge_date == today and rng.random() < 0.5):
                            if rng.random() < 0.06 and c.charge_date < today - timedelta(days=3):
                                continue  # an occasional missed day
                            pay(r, stall, [c], at(c.charge_date + timedelta(days=rng.choice([0, 0, 0, 1]))))
                elif profile == "late":
                    pay(r, stall, rows, at(add_months(m, 1) + timedelta(days=rng.randint(4, 20))))
                elif profile == "partial":
                    half = rows[: len(rows) // 2]
                    pay(r, stall, half, at(first_day + timedelta(days=rng.randint(2, 8))), Decimal("0.5") if age == 0 else None)
                    rest = [c for c in rows if c.paid_amount < c.amount]
                    if age >= 1:
                        pay(r, stall, rest, at(add_months(m, 1) + timedelta(days=rng.randint(3, 15))))
                elif profile == "delinquent":
                    if age >= 3:
                        pay(r, stall, rows, at(add_months(m, 1) + timedelta(days=rng.randint(10, 28))))
                    elif age == 2 and rng.random() < 0.5:
                        pay(r, stall, rows[:10], at(add_months(m, 1) + timedelta(days=rng.randint(5, 20))))

        # ---------- current tenants
        for entrance, pool in by_entrance.items():
            rng.shuffle(pool)
            take = round(len(pool) * ENTRANCE_OCCUPANCY.get(entrance, 0.6))
            tenants, rest = pool[:take], pool[take:]
            for stall in tenants:
                vendor = new_vendor()
                counters["vendors"] += 1
                db.flush()
                currency = "KHR" if rng.random() < 0.05 else "USD"
                previous = rng.random() < 0.1
                if previous:  # an earlier tenant who left; the current one moved in later
                    old_vendor = new_vendor(status=rng.choice(["inactive", "active"]))
                    counters["vendors"] += 1
                    db.flush()
                    old_start = hist_start - timedelta(days=rng.randint(30, 300))
                    old_end = hist_start + timedelta(days=rng.randint(20, 80))
                    old = make_lease(stall, old_vendor, old_start, old_end, "USD")
                    settle(old, stall, make_charges(old), "prompt" if rng.random() < 0.7 else "late")
                    start = old_end + timedelta(days=rng.randint(3, 25))
                elif rng.random() < 0.62:  # long-standing tenant
                    start = hist_start - timedelta(days=rng.randint(15, 700))
                else:  # moved in during the history window, usually mid-month (prorated)
                    span = (today - hist_start).days
                    start = hist_start + timedelta(days=rng.randint(0, max(span - 3, 0)))
                start = min(start, today)
                end = None
                if rng.random() < 0.05:  # fixed-term lease ending later this month
                    end = min(bill_end, today + timedelta(days=rng.randint(2, 7)))
                lease = make_lease(stall, vendor, start, end, currency)
                settle(lease, stall, make_charges(lease), pick(rng, PROFILES))
                stall.status = "occupied"

            # ---------- vacancies: some had a tenant who left during the window
            for stall in rest[: max(1, len(rest) // 5)]:
                vendor = new_vendor(status="inactive")
                counters["vendors"] += 1
                db.flush()
                start = hist_start - timedelta(days=rng.randint(10, 200))
                end = hist_start + timedelta(days=rng.randint(15, 110))
                lease = make_lease(stall, vendor, start, min(end, today - timedelta(days=5)), "USD")
                settle(lease, stall, make_charges(lease), pick(rng, [("prompt", 50), ("late", 35), ("delinquent", 15)]))
            leftovers = rest[max(1, len(rest) // 5):]
            for stall in leftovers[:1]:
                stall.status = "reserved"
            for stall in leftovers[1:2]:
                stall.status = "maintenance"

        # A couple of registered vendors still waiting for a stall.
        for _ in range(4):
            new_vendor()
            counters["vendors"] += 1

        # Monthly billing runs, like the Invoices page would log them.
        m = hist_start
        while m <= today:
            audits.append(AuditLog(user_id=admin_id, action="generate_charges", entity_type="rent_charge", entity_id=None,
                                   details=f"{m:%Y-%m}: monthly billing (fake data)", created_at=datetime.combine(m, time(1, 5))))
            m = add_months(m, 1)
        db.add_all(audits)
        db.commit()

        occupied = sum(1 for s in stalls if s.status == "occupied")
        print(f"Fake data created for {hist_start:%Y-%m} .. {bill_end:%Y-%m}: "
              f"{counters['vendors']} vendors, {counters['leases']} leases ({counters['ended']} ended), "
              f"{counters['charges']} daily charges, {counters['payments']} payment rows on {counters['receipts']} receipts. "
              f"Occupancy now {occupied}/{len(stalls)}.")
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    main()
