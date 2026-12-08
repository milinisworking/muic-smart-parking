# MUIC Smart Parking Locator — "Parkly" (Team T04)

A small prototype that lets campus drivers see **simulated** parking-spot availability for two
MUIC car parks, take a free spot, and finish the session, while parking operators report the
status of individual spots. **All parking data is simulated or typed in by operators. The app does
not measure real availability at MUIC and does not process real payments.**

## Team and purpose

| Member                    | Student ID   | GitHub                                              | Main part                                                                                                                                                                                                                                                                         |
| ------------------------- | ------------ | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Milin Amornruttanadecha   | 6480303      | [milinisworking](https://github.com/milinisworking) | Repository setup and PR merging; database (schema, data rules, mock data, DB tests); per-spot reports and parking sessions (DB rules, API, frontend wiring) with AI assistance; demo fee rule and multi-account fixes; testing (SQL, mutation, integration, manual browser tests) |
| Aleksei Petukhov          | _to fill in_ | _to fill in_                                        | _to fill in_                                                                                                                                                                                                                                                                      |
| Pinyada Suthisopha-aphorn | 6580511      | [pinyadasu](https://github.com/pinyadasu)           | Scope and workflow planning; Figma design; Vue frontend scaffold, screens, spot-map navigation, and operator-report UX; supporting backend report-permission endpoint                                                                                                             |

- **Final presentation:** December 4, 2026.
- **Final submission:** December 8, 2026.

- **Intended users:** student/staff drivers looking for a space at the Aditayathorn building car park
  (ADT, 150 spaces on L1–L3) or the Physics open lot (PHY, 90 spaces in rows A–C); security staff
  (operators) who walk the car parks.
- **Problem:** drivers circle full car parks because they cannot tell from outside which one has
  space, or whether information they see is current.

## Core workflow and scope

```text
Operator reports spot L2-014 "Available"  →  stored in PostgreSQL (validated by DB rules)
   →  driver's map refreshes (every 10 s) and shows L2-014 available, zone totals update
   →  driver confirms L2-014  →  active parking session (spot held for nobody else)
   →  driver presses Stop → demo fee → pays in own banking app → confirms in Parkly  →  spot released
      (or: operator reports the spot Available after the car left → session closed by operator)
```

- **Feature 1 — Operator spot reports:** an operator picks building, section, spot number and
  Available/Occupied (observation time defaults to the moment of submission). The database accepts
  or rejects the report and keeps every report for audit; the log shows the verdict and reason.
- **Feature 2 — Driver availability and spot sessions:** drivers compare the two zones (counts,
  Available / Full / Stale / Unknown, age of the data), open a zone, choose a fresh available spot
  on the map and hold it in a parking session until they finish it or an operator releases it.
- **Important behaviour rules** (enforced in the database, see `database/README.md`):
  - Only active operators assigned to the zone (or admins) can report; drivers cannot.
  - A report from the future (> 2 min) or not newer than the latest accepted report for that spot
    is rejected (a late, older report never overwrites a newer one).
  - A spot report older than **10 minutes** is stale. Stale or never-reported spots are not
    counted, cannot be chosen, and a zone is never shown as **Full** unless every spot has fresh
    information. Stale/Unknown are shown separately from Full.
  - At most one unfinished session per driver and per spot, also under simultaneous requests.
  - A session ends only when the driver confirms payment or an operator reports the spot
    Available (observed after the session started). Closing the browser or time passing does not end it.
  - Demo fee: the first 5 minutes are free (฿0); after that the driver pays ฿20 per started hour,
    counted from the start of the session (5:01 → ฿20, 1:00:01 → ฿40). The fee is a demo amount;
    nothing is charged.
  - Another zone is suggested only if its data is fresh and shows free spaces; otherwise the UI
    says "No reliable alternative is known".
- **Simulations and exclusions:** spot data is simulated (`npm run seed:spots`) or entered manually;
  no sensors, campus feeds or real-time claims. Payment is a static QR plus the driver's own
  confirmation — the app never verifies a transfer or an amount. No navigation to the space, no
  camera counting, no crowd reports, no public hosting.

## Setup, run and test

- **Runtime versions:** Node.js ≥ 22.9 (tested with 22.14) and npm 10; Docker Desktop with the
  `postgres:16` image (or PostgreSQL ≥ 14 installed locally).
- **Dependencies:** backend — Express 4, pg, zod, argon2, jsonwebtoken, cookie-parser, cors;
  vitest + supertest for tests. Frontend — Vue 3, Vue Router, Pinia, axios, Tailwind CSS, Vite;
  vitest, vue-tsc, ESLint. Exact versions are in each `package.json` / `package-lock.json`.

### Install and run (database → backend → frontend)

The app runs only on your own computer (it is not hosted). You need **Docker Desktop running**
and **four terminals**, all opened in the project folder. Commands are for PowerShell on Windows;
on macOS/Linux use `cp` instead of `Copy-Item` and `DB_PORT=5434 docker compose up -d`.

**First time only** (any terminal): create the three `.env` files from the examples and install packages.

```powershell
Copy-Item .env.example .env                    # database password (never commit .env)
Copy-Item backend/.env.example backend/.env    # then set JWT_SECRET to a long random string
Copy-Item frontend/.env.example frontend/.env  # real API by default (VITE_USE_MOCK=false)
cd backend;  npm install; cd ..
cd frontend; npm install; cd ..
```

**Terminal 1 — database** (PostgreSQL 16 in Docker on `localhost:5434`, loaded with
`database/01–05_*.sql`; runs in the background, so this terminal is free afterwards):

```powershell
$env:DB_PORT='5434'; docker compose up -d
docker ps                                      # muic-parking-db should be "Up"
```

**Terminal 2 — backend API** (`http://localhost:8000/api`; leave it running):

```powershell
cd backend
npm run seed:demo                              # first time only: password "demo-pass-123" for the test accounts
npm run dev
```

**Terminal 3 — simulated spot data** (keeps spot data fresh every 60 s; leave it running.
Without it all spots turn Stale 10 minutes after the last report; stop it to demonstrate Stale):

```powershell
cd backend
npm run seed:spots:watch
```

**Terminal 4 — frontend** (leave it running):

```powershell
cd frontend
npm run dev                                    # then open http://localhost:3000
```

Log in with a test account from the table below. To be a driver and an operator at the same time,
use two browser profiles or an incognito window.

**To stop:** press `Ctrl+C` in terminals 2–4, then `docker compose down` (keeps the data) or
`docker compose down -v` (wipes it; the next `up` reloads `database/01–05_*.sql`).

**If something fails:**

- Backend or seed script says `ECONNREFUSED ... 5434`: Docker Desktop is not running, or Terminal 1
  was not run. Start Docker Desktop and run Terminal 1 again.
- Port 5434 is already used on your computer: pick another port for `DB_PORT` and change the port in
  `DATABASE_URL` in `backend/.env` to match.
- If `docker compose up` fails with "401 Unauthorized" from Docker Hub: sign in to Docker Desktop again, or pull the
  same official image from the AWS mirror: `docker pull public.ecr.aws/docker/library/postgres:16` then
  `docker tag public.ecr.aws/docker/library/postgres:16 postgres:16`.

### Test

```bash
# database rules (each file runs in a transaction and rolls back)
docker exec -i muic-parking-db psql -U parking_admin -d parking -v ON_ERROR_STOP=1 < database/tests/test_data_rules.sql
docker exec -i muic-parking-db psql -U parking_admin -d parking -v ON_ERROR_STOP=1 < database/tests/test_spots_sessions.sql
docker exec -i muic-parking-db psql -U parking_admin -d parking -v ON_ERROR_STOP=1 < database/tests/test_spots_edge_cases.sql
docker exec -i muic-parking-db psql -U parking_admin -d parking -v ON_ERROR_STOP=1 < database/tests/test_demo_fee.sql

cd backend && npm run lint && npm test     # unit tests, no database needed
# concurrency test against a throwaway *_test database (see backend/README.md):
docker exec muic-parking-db createdb -U parking_admin parking_test
TEST_DATABASE_URL=postgresql://parking_admin:change_me_locally@localhost:5434/parking_test npm run test:integration

cd ../frontend && npm run type-check && npm run lint && npm test && npm run build
```

### Sample data and test accounts (development only, all fictional)

| Role              | Email                                 | Password        |
| ----------------- | ------------------------------------- | --------------- |
| Operator (ADT)    | `somchai.boo@muic-parking.mock`       | `demo-pass-123` |
| Operator (PHY)    | `wanchai.tho@muic-parking.mock`       | `demo-pass-123` |
| Admin (all zones) | `kittipong.sae@muic-parking.mock`     | `demo-pass-123` |
| Driver            | `napat.sri@student.muic-parking.mock` | `demo-pass-123` |

Passwords exist only after `npm run seed:demo`. You can also sign up as a new driver. In frontend
mock mode (`VITE_USE_MOCK=true`, no backend) the operator login is `operator1@gmail.com` / `123456789`.

## Repository layout

```
database/   PostgreSQL schema, rules, mock seed, spot/session rules, SQL tests  → database/README.md
backend/    Express + TypeScript API                                             → backend/README.md
frontend/   Parkly Vue frontend (driver + operator)                              → frontend/README.md
docs/       Diagrams (operator-zone-permission-flow.svg)
AGENTS.md   instructions for AI assistants · PLAN.md plan and progress · EVIDENCE.md checks and decisions
```

The frontend never talks to PostgreSQL: `Browser ⇄ Backend API ⇄ PostgreSQL`. The API contract is
`frontend/CONTRACT.md`; screen-by-screen flows are in `frontend/WORKFLOW.md`.

### Backend file plan

```text
backend/
├── package.json  tsconfig.json  vitest.config.ts  .env.example  README.md
├── src/
│   ├── app.ts                      wires the route groups
│   ├── server.ts                   starts the API
│   ├── config/env.ts               validated environment
│   ├── db/pool.ts                  PostgreSQL pool + transactions
│   ├── db/seedDemoPasswords.ts     npm run seed:demo (dev only)
│   ├── db/seedSpotReports.ts       npm run seed:spots (dev only)
│   ├── middleware/                 authenticate.ts, authorize.ts, errorHandler.ts, asyncHandler.ts
│   ├── routes/
│   │   ├── auth/                   auth.routes.ts, auth.controller.ts, auth.service.ts
│   │   ├── zones/                  zones.routes.ts, zones.controller.ts, zones.service.ts (+ /zones/:id/spots)
│   │   ├── operatorReports/        reports.* (zone counts), spotReports.* (per-spot reports)
│   │   └── sessions/               sessions.routes.ts, sessions.controller.ts, sessions.service.ts
│   ├── repositories/               auth, zones, reports, spotReports, sessions (all SQL lives here)
│   └── schemas/                    auth, zones, reports, spotReports, sessions (zod input checks)
└── tests/                          auth, zones, reports, spotReports, sessions (unit) + sessions.integration
```

Routes define endpoints, services hold application rules, repositories read/write PostgreSQL,
schemas validate input, middleware handles login, permissions and errors. Business rules
(validation, freshness, status, session conflicts) are in the database, not in TypeScript.

## How we work with Git

- `main` always works. Nobody pushes directly to it.
- Make a branch per task: `db/...`, `backend/...`, `frontend/...`
- Open a Pull Request and ask one teammate to review it before merging.
- Commit messages say what changed, e.g. `db: reject out-of-order reports`.

```bash
git checkout main && git pull
git checkout -b backend/operator-update-endpoint
# ...work...
git add . && git commit -m "backend: add operator update endpoint"
git push -u origin backend/operator-update-endpoint   # then open a PR on GitHub
```

## Reused work and limitations

- **Reused:** npm libraries listed above (unchanged); Vite + Vue project scaffolding; Tailwind CSS.
  The UI design is the team's own Figma design. The payment QR image in `frontend/public/` is a
  static placeholder. Everything in `database/`, `backend/src` and `frontend/src` was written by the
  team with AI assistance (see EVIDENCE.md "AI use").
- **Known limitations:**
  - All availability is simulated or manual; accuracy against real cars is not validated.
  - Updates reach drivers by polling every 10 s, not instantly.
  - Payment is a self-declaration with a static QR; nothing is verified.
  - Spot data goes stale 10 minutes after the last information. Keep `npm run seed:spots:watch` running
    during a demo (a simulated sensor re-confirming each spot's state), or run `npm run seed:spots` shortly before.
  - No login rate limiting; no OpenAPI document; the app is designed for a phone-width screen.
