# Database notes

The SQLAlchemy models in `backend/app/models/models.py` define the initial schema.
The FastAPI startup hook creates tables for local development. For production, use
Alembic migrations rather than `create_all`.

Money uses `NUMERIC(12,2)` and each amount carries a currency code. Daily rent is
a snapshot on the rental agreement and defaults to USD 3.00.
