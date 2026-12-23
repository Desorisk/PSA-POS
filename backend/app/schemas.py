from datetime import date, datetime
from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field

Money = Decimal


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------- Auth ----------
class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=1, max_length=200)


class LoginOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    username: str
    full_name: str | None = None
    role: str | None = None


class MeOut(BaseModel):
    username: str
    full_name: str | None = None
    role: str | None = None


# ---------- Stalls ----------
class CurrentRentalBrief(ORMModel):
    id: int
    vendor_id: int
    vendor_name: str
    start_date: date
    end_date: date | None
    daily_rate: Money
    currency: str


class StallOut(ORMModel):
    id: int
    stall_code: str
    name: str | None
    location_note: str | None
    status: str
    current_rental: CurrentRentalBrief | None = None
    # Rent state of the active rental for charges dated today or earlier.
    payment_state: str | None = None  # paid | partial | unpaid | None (no charges yet)
    outstanding_amount: Money = Decimal("0.00")
    unpaid_charges: int = 0


class StallCreate(BaseModel):
    stall_code: str = Field(min_length=1, max_length=20)
    name: str | None = Field(default=None, max_length=100)
    location_note: str | None = Field(default=None, max_length=255)
    status: str = Field(default="available", pattern="^(available|occupied|reserved|maintenance)$")


class StallUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=100)
    location_note: str | None = Field(default=None, max_length=255)
    status: str | None = Field(default=None, pattern="^(available|occupied|reserved|maintenance)$")


# ---------- Vendors ----------
class VendorCreate(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    phone: str | None = Field(default=None, max_length=30)
    address: str | None = Field(default=None, max_length=255)


class VendorUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    phone: str | None = Field(default=None, max_length=30)
    address: str | None = Field(default=None, max_length=255)
    status: str | None = Field(default=None, pattern="^(active|inactive)$")


class VendorOut(ORMModel):
    id: int
    name: str
    phone: str | None
    address: str | None
    status: str
    active_stalls: list[str] = Field(default_factory=list)
    total_rentals: int = 0


# ---------- Rentals ----------
class RentalCreate(BaseModel):
    stall_id: int
    vendor_id: int
    start_date: date
    end_date: date | None = None
    # None uses the daily_rent_usd market setting (default 5.00).
    daily_rate: Money | None = None
    currency: str = Field(default="USD", min_length=3, max_length=3)
    note: str | None = Field(default=None, max_length=255)
    # Create charges from start_date to the end of that month (prorated first month).
    generate_month_charges: bool = False


class RentalUpdate(BaseModel):
    end_date: date | None = None
    daily_rate: Money | None = None
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    status: str | None = Field(default=None, pattern="^(active|ended)$")


class RentalOut(ORMModel):
    id: int
    stall_id: int
    vendor_id: int
    start_date: date
    end_date: date | None
    daily_rate: Money
    currency: str
    status: str
    stall_code: str | None = None
    vendor_name: str | None = None
    outstanding_amount: Money = Decimal("0.00")
    total_charges: int = 0


class EndRentalIn(BaseModel):
    end_date: date | None = None


# ---------- Rent charges & payments ----------
class RentChargeOut(BaseModel):
    id: int
    rental_id: int
    charge_date: date
    amount: Money
    paid_amount: Money
    due_amount: Money
    currency: str
    status: str
    stall_id: int | None = None
    stall_code: str | None = None
    vendor_id: int | None = None
    vendor_name: str | None = None


PAYMENT_METHOD_PATTERN = "^(cash|aba_khqr|acleda_khqr|card|khqr|transfer)$"


class RentPaymentCreate(BaseModel):
    amount: Money = Field(gt=0)
    payment_method: str = Field(default="cash", pattern=PAYMENT_METHOD_PATTERN)
    reference: str | None = Field(default=None, max_length=100)
    # Optional split tender. When given, USD + KHR (at exchange_rate_khr) must cover amount.
    tender_usd: Money | None = Field(default=None, ge=0)
    tender_khr: Money | None = Field(default=None, ge=0)
    note: str | None = Field(default=None, max_length=255)


class RentCollectionCreate(RentPaymentCreate):
    """Collect one amount against several charges of one rental, oldest first, in one transaction."""
    charge_ids: list[int] = Field(min_length=1, max_length=400)


class MonthlyChargesOut(BaseModel):
    year: int
    month: int
    days_in_month: int
    created: int
    active_rentals_checked: int


class RentPaymentOut(BaseModel):
    id: int
    rental_id: int
    charge_id: int | None = None
    received_by_user_id: int | None = None
    amount: Money
    currency: str
    payment_method: str
    reference: str | None
    paid_at: datetime
    charge_date: date | None = None
    stall_code: str | None = None
    vendor_name: str | None = None
    received_by: str | None = None
    received_by_username: str | None = None
    receipt_no: str | None = None
    tender_usd: Money | None = None
    tender_khr: Money | None = None
    exchange_rate: Money | None = None
    note: str | None = None


class RentCollectionOut(BaseModel):
    receipt_no: str
    rental_id: int
    total_applied: Money
    currency: str
    tender_usd: Money | None = None
    tender_khr: Money | None = None
    exchange_rate: Money
    change_due: Money = Decimal("0.00")
    payments: list[RentPaymentOut]


# ---------- Settings & audit ----------
class SettingOut(ORMModel):
    id: int
    setting_key: str
    setting_value: str
    description: str | None


class SettingUpdate(BaseModel):
    setting_value: str = Field(min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=255)


class AuditLogOut(BaseModel):
    id: int
    user_id: int | None
    username: str | None = None
    action: str
    entity_type: str
    entity_id: str | None
    details: str | None
    created_at: datetime
