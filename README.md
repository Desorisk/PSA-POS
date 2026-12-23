
# PSA Market Stall Rental Management

A full-stack system for managing a 200-stall market. It supports stall availability, vendor records, rental agreements, daily rent charges, rent payments, and rental reports.

## Requirements

- Docker Desktop with Docker Compose enabled (recommended)
- Git, if cloning this repository

Docker Compose runs the frontend, API, and PostgreSQL database. Node.js and Python do not need to be installed locally.

## First-time setup

1. Clone the repository and open a terminal in the project folder.

   ```powershell
   git clone <repository-url>
   cd psa-market
   ```

2. Create the local environment file:

   ```powershell
   Copy-Item .env.example .env
   ```

3. Start the services:

   ```powershell
   docker compose up --build
   ```

4. In a second terminal, create the initial stalls and market settings:

   ```powershell
   docker compose exec backend python -m app.seed
   ```

5. Optionally load sample vendors, rentals, rent charges, and payments:

   ```powershell
   docker compose exec backend python -m app.demo_data
   ```

Sign in at <http://localhost:3000> with username `admin` and password `12341234`. Set `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `AUTH_SECRET` in `.env` before first startup to choose different local credentials.

## Features

- **Overview:** stall occupancy, active rentals, outstanding rent, recent rental activity, and daily rent charge generation.
- **Stall management:** 200 stalls organized by entrance and row, with availability filters and rental details.
- **Vendor management:** vendor records, contact information, and current stall occupancy.
- **Rental management:** create and end rental agreements, generate daily rent charges, record partial or full payments, and review payment history.
- **Reports:** rent collection and stall occupancy summaries with date filters and CSV exports.
- **Settings and audit log:** market defaults and a searchable record of system activity.

## Open the application

- Frontend: <http://localhost:3000>
- API documentation: <http://localhost:8000/docs>
- API health check: <http://localhost:8000/health>

All API routes except `/health` and `/api/v1/auth/login` require authentication.

## Run it again later

```powershell
docker compose up
```

To stop the services, press **Ctrl+C** or run `docker compose down`. The database volume remains intact. `docker compose down -v` removes that data.

## Project structure

```text
frontend/pages/       Next.js pages for login, dashboard, stalls, vendors, rentals, reports, and settings
frontend/components/  Shared authentication, navigation, and UI components
frontend/lib/         API client, types, formatting, and stall layout helpers
backend/app/api/      FastAPI routes for authentication, stalls, vendors, rentals, dashboard, reports, and settings
backend/app/models/   SQLAlchemy data models
backend/app/seed.py   Initial stalls and market settings
backend/app/demo_data.py Sample vendor and rental records
database/             Database notes
docker-compose.yml
```
