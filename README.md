# PSA Market Management & POS

A full-stack market management and point-of-sale application for managing stalls, vendors, stall rentals, daily rent charges and collections, product inventory, sales checkout, and reporting.

## Requirements

- Docker Desktop with Docker Compose enabled (recommended)
- Git, if you are cloning this repository

The Docker setup runs the frontend, API, and PostgreSQL database together. You do not need to install Node.js or Python to use this setup.

## First-time setup

1. Clone the repository and open a terminal in the project folder.

   ```powershell
   git clone <repository-url>
   cd psa-market
   ```

   If you already have the project files, just open PowerShell in that folder.

2. Create your local environment file. Run this once:

   ```powershell
   Copy-Item .env.example .env
   ```

3. Start and build all services:

   ```powershell
   docker compose up --build
   ```

   Keep this terminal open while using the app. The first build may take a few minutes.

4. In a second terminal opened in the project folder, create the initial 200 stalls and default market settings:

   ```powershell
   docker compose exec backend python -m app.seed
   ```

   This seed command is safe to run again; existing stall codes and settings are not duplicated.

5. **Optional:** load realistic sample vendors, rentals, charges, products, and sales to explore every feature:

   ```powershell
   docker compose exec backend python -m app.demo_data
   ```

The backend creates the initial POS login on first startup. Sign in at <http://localhost:3000> with username `admin` and password `12341234`. Set `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `AUTH_SECRET` in `.env` before the first startup to choose different local credentials. The password is stored as a salted hash. If the admin account already exists in the database, changing `.env` does not reset its password.

## Open the application

- Frontend dashboard: <http://localhost:3000>
- API documentation: <http://localhost:8000/docs>
- API health check: <http://localhost:8000/health>

Docker Compose starts the database, backend, and frontend together; do not start them separately when using this setup.

## Features

- **Overview dashboard:** live occupancy, today's sales, outstanding rent, recent sales, audit activity, and one-click daily charge generation.
- **Stall management:** 200 stalls organized into 4 entrances × 5 rows (10 stalls each), cascading Entrance → Row → Stall code dropdowns, entrance/row filters, grid/table views, search and status filters, edit/delete, and active rental details.
- **Vendor management:** full CRUD, contact details, status, and occupied stall badges.
- **Rental management:** create and end rental agreements, generate daily rent charges for any date, record partial or full rent payments, and review payment history.
- **POS / Sales:** product catalogue with search/category/currency filters, cart with quantity controls, discounts, payment methods, tendered amount and change calculation, receipt printing, sale voiding with stock restoration.
- **Products & Inventory:** product CRUD, categories, stock adjustments, and a full stock movement audit trail.
- **Reports:** date-range sales and rent summaries, daily sales chart, currency breakdown, top products, occupancy, low-stock alerts, and CSV exports.
- **Settings & audit log:** editable market defaults (`market_name`, `daily_rent_usd`, `supported_currencies`, `default_currency`) and a searchable activity log.

All API routes except `/health` and `/api/v1/auth/login` require a bearer token.

## Run it again later

After the first-time setup, start the services from the project folder with:

```powershell
docker compose up
```

The seeded data stays in the PostgreSQL Docker volume when you stop the containers. You do not need to seed again unless the database volume is removed.

To stop the services, press **Ctrl+C** in the terminal running Compose. To stop containers from another terminal, use:

```powershell
docker compose down
```

To rebuild after changing dependencies or Docker configuration, use `docker compose up --build`.

> `docker compose down -v` deletes the database volume and its data. Only use it when you intentionally want to reset the local database.

## Troubleshooting

- **Docker command fails:** Start Docker Desktop and wait until its engine is running.
- **Port is already in use:** Stop the other app using port 3000, 8000, or 5432, then run Compose again.
- **Dashboard cannot reach the API:** Check that all three Compose services are running and open <http://localhost:8000/health>.
- **See service logs:** Run `docker compose logs -f`.
- **Start in the background:** Run `docker compose up -d`; then use `docker compose logs -f` to watch logs. Stop it with `docker compose down`.

## Project structure

```text
frontend/pages/       Next.js pages for login, dashboard, and all eight modules
frontend/components/  Shared auth guard, responsive app shell, and UI component library
frontend/lib/         Typed API client, TypeScript models, formatting & CSV helpers
backend/app/api/      Modular FastAPI routers (auth, stalls, vendors, rentals, products, pos, dashboard, reports, settings)
backend/app/core/     Auth, settings, and shared helpers
backend/app/models/   SQLAlchemy models
backend/app/schemas.py Pydantic request/response schemas
backend/app/seed.py   Idempotent base seed (stalls + settings + categories)
backend/app/demo_data.py Optional sample data for exploring the app
database/             Database notes
docker-compose.yml
.env.example          Template for local environment settings
AGENT.md              Detailed technical handover notes for AI agents / future maintenance
```

## Technology

- Frontend: Next.js 15 Pages Router, React 19, TypeScript, Tailwind CSS, lucide-react
- Backend: FastAPI, SQLAlchemy 2.0, Pydantic v2
- Database: PostgreSQL 16
- Migrations: Alembic configured, but local startup uses `create_all`
- Local orchestration: Docker Compose

## Security notes

This is a local development application. Change `AUTH_SECRET` before deployment, use HTTPS in production, add role-based access control and Alembic migrations, and review financial/payment controls before handling real money.
# PSA-POS
