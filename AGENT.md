# PSA Market project guide

This file is the current handover and working guide for contributors and coding agents. Confirm behavior in source before relying on older descriptions or assumptions. Repository documentation is `README.md` and `database/README.md`.

## Purpose and current scope

PSA Market is a local full-stack web application for managing a market with stalls, vendors, rental agreements, daily and monthly rent charges, POS rent collection (USD/KHR split tender, Cash / ABA KHQR / ACLEDA KHQR, printable receipts), reports, settings, and an audit log. The implemented product is stall rental management. There is no product catalogue, inventory, or goods checkout. "POS" means the rent collection drawer (`components/PosDrawer.tsx`); `/api/v1/pos/access` is only an authenticated session check. The KHQR card is a visual preview, not a live bank integration.

The intended seed data contains 200 stalls, A001 through A200. `frontend/lib/stallLayout.ts` defines the four entrances and five rows per entrance. `location_note` is still a database/API field and is used in stall search; do not assume it is removed.

## Technology and local runtime

- Frontend: Next.js 15.2.3 Pages Router, React 19, TypeScript 5.8, Tailwind CSS 3, lucide-react (`frontend/`).
- API: FastAPI 0.115.12, SQLAlchemy 2.0.38, Pydantic settings, psycopg 3 (`backend/`). Python packages are pinned in `backend/requirements.txt`.
- Database: PostgreSQL 16 Alpine.
- Runtime: Docker Compose services `db`, `backend`, and `frontend`; host ports 5432, 8000, and 3000.
- Frontend source is bind-mounted; `node_modules` and `.next` are container volumes. Backend source is bind-mounted and uvicorn runs with reload.

### First run (PowerShell, repository root)

```powershell
Copy-Item .env.example .env   # only if .env does not already exist
# Set local values in .env as needed, especially AUTH_SECRET.
docker compose up --build
docker compose exec backend python -m app.seed
# Optional sample data:
docker compose exec backend python -m app.demo_data
# Optional large realistic dataset (6 months, ~160 leases, ~23k charges); additive, runs once:
docker compose exec backend python -m app.fake_data
```

Open `http://localhost:3000`; API docs are at `http://localhost:8000/docs` and health is `http://localhost:8000/health`. The default local credentials are `admin` / `12341234`, configurable by `ADMIN_USERNAME` and `ADMIN_PASSWORD` before initial startup. `AUTH_SECRET` should be replaced with a long random value outside disposable local development. Stop with Ctrl+C or `docker compose down`; this keeps the database volume. `docker compose down -v` removes the database volume and its data.

`docker-compose.yml` defaults: database `psa_market`, user `psa_user`, local password `change_this_local_password`, API URL `http://localhost:8000`. `.env` is ignored by Git; `.env.example` is the safe configuration template. Do not copy secrets into documentation or commit `.env`.

Useful commands:

```powershell
docker compose up -d
docker compose logs -f
docker compose exec backend python -m app.seed
docker compose exec backend python -m app.demo_data
docker compose down
```

## Repository map

```text
backend/
  Dockerfile                 Python 3.12 API image; uvicorn app.main:app --reload
  requirements.txt           Python dependencies
  alembic.ini                Alembic configuration (no migration revisions are currently present)
  alembic/env.py             Alembic environment
  app/main.py                FastAPI setup, CORS, startup table/admin initialization, health route
  app/schemas.py             Pydantic request/response schemas
  app/seed.py                Idempotent initial market data
  app/demo_data.py           Optional sample data
  app/core/config.py         Environment-backed settings
  app/core/auth.py           Password hashing, signed tokens, current user dependency/context
  app/core/helpers.py        Currency/money/settings/audit helper functions
  app/db/session.py          SQLAlchemy engine, Base, sessions, get_db
  app/db/schema_upgrade.py   Idempotent additive ALTERs run at startup and by seed
  app/models/models.py       ORM models and constraints
  app/api/deps.py            Protected /api/v1 router
  app/api/auth.py            Public login plus protected identity/session check
  app/api/stalls.py          Stall CRUD
  app/api/vendors.py         Vendor CRUD
  app/api/rentals.py         Rentals, charges, payments
  app/api/dashboard.py       Dashboard aggregates
  app/api/reports.py         Rent and stall status summary; /reports/forecast (one month), /reports/forecast/range (up to 36 months), POST /reports/forecast/retrain
  app/ml/forecaster.py       Loads the newest ML/artifacts model (highest vN), builds per-entrance features, forecasts month by month (each forecast feeds the next month's lags; open months never use partial collections); serves the 3-month-average baseline when the bundle says recommended_status=baseline_fallback
  app/ml/training.py         Rebuilds training rows from closed months, backtests Ridge/Lasso candidates vs the baseline, saves the next vN; retrains automatically once per month on the first forecast request
  app/api/settings.py        Market settings and audit log
  app/api/__init__.py        Imports route modules to register endpoints
  app/api/routes.py          Compatibility re-export
  ML/artifacts/              Model versions psa_collection_forecaster_vN.joblib (v1 uploaded: Lasso alpha=10, scikit-learn 1.6.1; later versions trained by the app)
frontend/
  Dockerfile                 Node 22 image; npm run dev
  package.json               Scripts and dependencies
  pages/                     Login, dashboard, stalls, vendors, rentals, reports, settings
  components/                Shared UI, auth guard, application shell, PosDrawer, Receipt
  lib/preferences.tsx        Khmer/English dictionary (t()) and dark/light theme, persisted in localStorage
  lib/api.ts                 Fetch wrapper, auth token and formatting/CSV helpers
  lib/types.ts               Frontend API data types
  lib/stallLayout.ts         Entrance/row/stall code mapping
  app/globals.css            Tailwind directives and shared/print styles
  app/layout.tsx             Root document layout
  tsconfig.json              Strict TypeScript configuration
  tailwind.config.ts         Tailwind content and theme configuration
database/README.md           Database schema and migration notes
docker-compose.yml           Local three-service stack
README.md                    User-facing setup and feature overview
AGENT.md                     This contributor/agent guide
```

## Application architecture and behavior

### Backend

`app.main` creates the FastAPI application, allows CORS from localhost ports 3000, exposes `/health`, includes the public login router, then includes the authenticated API router. On startup it calls SQLAlchemy `Base.metadata.create_all` and inserts an administrator user if the configured admin email does not exist. The configured username is represented internally by an email of `<username>@psa.local`.

`app.api.deps.router` applies `Depends(require_user)` to protected routes. Login is public at `POST /api/v1/auth/login`. Tokens are stateless HMAC signed bearer tokens with a 12-hour expiry. Passwords use PBKDF2 hashing. `require_user` is intentionally async and propagates username context used by `audit()` from route handlers. Preserve this behavior when changing auth or auditing.

### Frontend

The Next.js Pages Router pages are `login.tsx`, `index.tsx`, `stalls.tsx`, `vendors.tsx`, `rentals.tsx`, `reports.tsx`, and `settings.tsx`. Billing pages added on top of the same API (no backend changes): `leases.tsx` (Leases & Contracts: per-cycle billable days, proration, printable contract), `invoices.tsx` (one invoice per lease per month, USD/KHR, Pay Now/Receipt), `pos.tsx` (full-page POS checkout: pending queue + ABA/ACLEDA KHQR simulated scan or cash split tender, via `POST /rentals/{id}/collect`) and `analytics.tsx` (Insights: 6-month trend, receivables aging, top debtors, entrance performance, method mix, generated insights). Shared logic is in `lib/billing.ts` (cycles, `LSE-`/`INV-` numbers, `buildInvoices`) and `components/Billing.tsx` (`useCycle` keeps `?month=YYYY-MM`, `useBilling`, `CycleSelect`). `RentalForm` now lives in `components/RentalForm.tsx`. Lease/invoice numbers are derived display IDs, not stored columns. `_app.tsx` installs the toast provider. `AuthGuard` checks `/api/v1/auth/me`; `AppShell` provides navigation and the shared page shell. `components/ui.tsx` contains reusable controls and feedback components. Call the API through `lib/api.ts` so bearer auth, API errors, 401 redirects, and no-store fetch behavior stay consistent.

The UI uses a light mint/white theme: `#f7faf8` canvas, white cards with `#e2e8f0` borders, a white fixed sidebar with a `#e8f5ef` active pill and admin profile/logout at the bottom. The top bar has breadcrumb, Live pill, notification bell (overdue alerts from `/dashboard`), dark/light toggle and `ខ្មែរ | EN` switch. Dark mode is the `dark` class on `<html>` (set before paint in `pages/_document.tsx`); `globals.css` remaps the shared slate/white utilities under `html.dark`. Shared components (`Btn`, `Th`, `Field`, `StatCard`, `CardHeader`, `Modal`, `Tabs`, `StatusBadge`...) translate plain-string labels through `t()` using the English text as the key; add new phrases to `lib/preferences.tsx`. `PosProvider` lives in `_app.tsx`, so any page can call `usePos().openPos({ stallId, chargeId, onDone })`. Receipts print alone via `body.print-receipt` print rules. Use the shared `Page`, `Card`, buttons, fields, tables, modal, toast, empty, loading, and error components where appropriate. Keep frontend request/response types aligned with `backend/app/schemas.py` and actual route outputs. `downloadCSV` is available for report exports. Currency formatting displays KHR with zero decimal places and other currencies with two.

### Stall layout

`frontend/lib/stallLayout.ts` owns the derived mapping:

| Entrance | Codes | Rows |
| --- | --- | --- |
| North | A001-A050 | A001-A010 through A041-A050 |
| South | A051-A100 | A051-A060 through A091-A100 |
| East | A101-A150 | A101-A110 through A141-A150 |
| West | A151-A200 | A151-A160 through A191-A200 |

Use the existing helper functions for entrance and row labels rather than duplicating range logic. Stall assignment in rental forms should offer available stalls, while editing an existing record must retain its current selection if the stall is no longer available.

## Database model and business rules

The current ORM defines eight tables/models: `User`, `Vendor`, `Stall`, `StallRental`, `RentCharge`, `RentPayment`, `MarketSetting`, and `AuditLog`. Rentals link vendors and stalls; charges link rentals; rent payments link rentals and optionally users; audit entries link users. Money is `Numeric(12,2)` with a currency code. Rental daily rate defaults to the `daily_rent_usd` setting (USD 5.00); `exchange_rate_khr` (default 4100) drives split tender and KHR display. Seed upgrades an untouched legacy `3.00` to `5.00` only if no audit entry shows an admin saved it. Seed data supplies market defaults and the supported currency configuration; inspect `seed.py` for the exact current keys and values.

Statuses in use: stall `available`, `occupied`, `reserved`, `maintenance`; vendor `active`, `inactive`; rental `active`, `ended`; charge `unpaid`, `partial`, `paid`.

- Use `helpers.money()` for decimal quantization and `validate_currency()` for configured currencies. Avoid float arithmetic for money.
- A rental can only be created for an available stall and active vendor; creation marks the stall occupied. Ending the active rental frees the stall.
- Rental rates cannot be negative; end dates cannot precede start dates.
- Daily charge generation applies to rentals active on the target date, and `(rental_id, charge_date)` is unique. The operation is idempotent.
- A payment applies to one charge, cannot exceed its due balance, and updates `paid_amount` and charge status. Payment history is retained.
- RentPayment has nullable `charge_id`, `receipt_no`, `tender_usd`, `tender_khr`, `exchange_rate`, `note` (added by `app/db/schema_upgrade.py`). Payments recorded before that have NULLs; `serialize_payment()` falls back to matching rental + payment date and derives `R{YYYYMMDD}-{id}` as the receipt number. Payment methods: `cash`, `aba_khqr`, `acleda_khqr` (legacy `card`/`khqr`/`transfer` still accepted).
- Split tender: when `tender_usd`/`tender_khr` are sent, their value at `exchange_rate_khr` must cover the amount; change is returned. `POST /rentals/{id}/collect` applies one amount across several charges oldest-first in one transaction, one RentPayment row per charge sharing a receipt number; tender is stored on the first row only.
- Monthly generation creates one charge per active lease per covered day, prorating leases that start/end mid-month. Outstanding/unpaid/overdue totals only count charges dated today or earlier. Ending a lease deletes unpaid charges dated after the end date that have no payment.
- Stall and vendor deletion are rejected when rental history exists. Preserve historical finance records.
- Audit mutations via `helpers.audit()`.
- List endpoints serialize through `rentals.Lookup` (bulk IN-queries) and `rental_charge_stats()`; avoid per-row `db.get()` in loops, because the identity map is weak and every call re-queries (this made month lists take 30s+ with the fake dataset).
- Startup `create_all` does not alter existing columns; additive columns go in `app/db/schema_upgrade.py` (`ADD COLUMN IF NOT EXISTS`). There are no checked-in Alembic revision files yet; renames/drops need a reviewed migration. Avoid casual rename/drop operations.

## API routes

All routes below are under `/api/v1`. Bearer authentication is required except for login. Query options listed are implemented by the route; check schema/source for payload fields.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/auth/login` (public) | Authenticate configured admin and return access token/user |
| GET | `/auth/me` | Current authenticated user |
| GET | `/pos/access` | Authenticated session/access check only; not a POS checkout API |
| GET | `/dashboard` | Totals, `month` strategy (optional `year`, `month`), `entrances`, `alerts`, recent payments and activity |
| GET | `/stalls` | List/filter by `status`, `q`, `skip`, `limit`; includes `payment_state`, `outstanding_amount`, `unpaid_charges` |
| GET | `/stalls/{stall_id}` | Stall detail |
| POST | `/stalls` | Create stall |
| PATCH | `/stalls/{stall_id}` | Update stall |
| DELETE | `/stalls/{stall_id}` | Delete if there is no rental history |
| GET | `/vendors` | List/filter by `q`, `status` |
| GET | `/vendors/{vendor_id}` | Vendor detail |
| POST | `/vendors` | Create vendor |
| PATCH | `/vendors/{vendor_id}` | Update vendor |
| DELETE | `/vendors/{vendor_id}` | Delete if there is no rental history |
| GET | `/rentals` | List/filter by `status`, `q`, `stall_id`, `vendor_id` |
| GET | `/rentals/{rental_id}` | Rental detail |
| POST | `/rentals` | Create a rental agreement; `daily_rate` defaults to the setting; `generate_month_charges` prorates the first month |
| PATCH | `/rentals/{rental_id}` | Update rental; ending through status also ends agreement |
| POST | `/rentals/{rental_id}/end` | End active agreement, optionally supplying `end_date` |
| POST | `/rentals/generate-daily-charges` | Generate charges; optional `charge_date` query parameter |
| POST | `/rentals/generate-monthly-charges` | Idempotent month billing; required `year`, `month` query parameters |
| POST | `/rentals/{rental_id}/collect` | POS collection across several charges with one receipt |
| GET | `/rent-charges` | List/filter by `status`, `rental_id`, `date_from`, `date_to`, `due_only`, `limit` |
| POST | `/rent-charges/{charge_id}/payments` | Record partial or full payment; optional split tender, method, reference |
| GET | `/rent-payments` | Payment history; optional `limit`, `receipt_no`, `rental_id`, `charge_from`, `charge_to` (charge date range) |
| GET | `/reports/summary` | Rent totals, daily and monthly series, occupancy, entrances, payment methods, stall status; optional date range |
| GET | `/settings` | List settings |
| PUT | `/settings/{key}` | Create/update a setting with validation and audit |
| GET | `/audit-logs` | List audit activity; optional `action`, `limit` |

## Working conventions

- Keep changes scoped to the requested feature and follow existing naming and router/schema patterns.
- Keep API schemas, SQLAlchemy models, frontend types, and UI behavior in sync.
- Preserve validation, transaction commits, friendly HTTP errors, and audit coverage when modifying mutations.
- Treat `.env` and live database contents as local user data; never overwrite them as part of ordinary code edits.
- Prefer existing shared UI and API helpers over duplicate implementations.
- Do not describe a feature as implemented unless the current source contains its routes and UI.

## Verification commands

Run these when the change warrants verification or the user asks for it; do not imply they were run if they were not.

```powershell
# API health and OpenAPI paths
Invoke-RestMethod http://localhost:8000/health
(Invoke-RestMethod http://localhost:8000/openapi.json).paths.PSObject.Properties.Name

# Frontend typecheck and production build inside the running container
docker compose exec frontend npx tsc --noEmit
docker compose exec frontend npm run build

# Routes served by the frontend
@('/','/login','/stalls','/vendors','/rentals','/reports','/settings') | ForEach-Object { (Invoke-WebRequest "http://localhost:3000$_" -UseBasicParsing).StatusCode }
```

Building inside the dev container can leave `.next` state interfering with the running dev server. If the server serves stale chunks after a build, restart the frontend container and hard refresh the browser; only clear the `.next` volume if a restart does not fix it.

## Known limitations and future work

- No product, inventory, sales, checkout, or receipt workflows are present in the current source.
- Alembic is installed/configured but there are no revision files; `create_all` is currently used for local startup.
- Auth supports only the configured administrator login. Role values exist on users, but role-based access and user administration are not implemented.
- Tokens are stateless; clearing the browser token does not revoke a token server-side.
- DateTime fields use naive UTC timestamps and date logic uses server-local `date.today()`; timezone-aware handling should be planned as a schema/business change.
- Large lists are bounded inconsistently and are not generally paginated for scale.
- This local management app is not a payment gateway or a complete production financial control system.
