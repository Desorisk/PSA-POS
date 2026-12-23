"""Additive schema upgrades for databases created before a model change.

`Base.metadata.create_all` creates missing tables but never alters existing ones, and the
project has no Alembic revisions yet. Each statement here is additive and idempotent
(`ADD COLUMN IF NOT EXISTS`), so it is safe to run on every startup and on fresh volumes.
Never put renames or drops here; those need a reviewed migration.
"""
from sqlalchemy import text
from sqlalchemy.engine import Engine

UPGRADE_STATEMENTS = [
    "ALTER TABLE rent_payments ADD COLUMN IF NOT EXISTS charge_id INTEGER REFERENCES rent_charges(id)",
    "ALTER TABLE rent_payments ADD COLUMN IF NOT EXISTS receipt_no VARCHAR(40)",
    "ALTER TABLE rent_payments ADD COLUMN IF NOT EXISTS tender_usd NUMERIC(12, 2)",
    "ALTER TABLE rent_payments ADD COLUMN IF NOT EXISTS tender_khr NUMERIC(14, 2)",
    "ALTER TABLE rent_payments ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC(12, 2)",
    "ALTER TABLE rent_payments ADD COLUMN IF NOT EXISTS note VARCHAR(255)",
    "CREATE INDEX IF NOT EXISTS ix_rent_payments_charge_id ON rent_payments (charge_id)",
    "CREATE INDEX IF NOT EXISTS ix_rent_payments_receipt_no ON rent_payments (receipt_no)",
]


def ensure_schema(engine: Engine) -> None:
    if engine.dialect.name != "postgresql":
        return
    with engine.begin() as conn:
        for statement in UPGRADE_STATEMENTS:
            conn.execute(text(statement))
