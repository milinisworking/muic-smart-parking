# MUIC Smart Parking Locator (Team T04)

The repository includes a Vue frontend for driver-facing parking availability
and operator reports, a TypeScript/Express backend API, plus a PostgreSQL
schema and data rules. The frontend can run against the backend
(`VITE_USE_MOCK=false`) or against browser mock fixtures.

> In development, `VITE_USE_MOCK=true` uses browser fixtures. Mock data is not
> live parking information; the UI labels manual or simulated API snapshots.

## Team

| Member | Part |
|---|---|
| Milin Amornruttanadecha | Database (schema, data rules, mock data, DB tests) |
| Aleksei Petukhov | _to fill in_ |
| Pinyada Suthisopha-aphorn | figma design, front-end |

## Repository layout

```
muic-smart-parking/
├── database/          PostgreSQL schema, rules, mock seed data, tests  ← see database/README.md
├── backend/           Express + TypeScript API  ← see backend/README.md
├── frontend/          Parkly Vue frontend (driver + operator workflows)
├── docs/              Reports, diagrams, user-feedback notes
├── docker-compose.yml Local PostgreSQL with the mock data pre-loaded
└── .env.example       Copy to .env for local settings (never commit .env)
```

## Workflow plan and file ownership

The application is intended to work as:

```text
Browser (frontend) ⇄ Backend API ⇄ PostgreSQL (database)
```

The frontend must not connect directly to PostgreSQL. The backend receives
requests from the browser, checks the user and business rules, reads or writes
the database, then returns a response for the page to display.

### Main user flows

```text
Driver:   Sign up / log in → view parking zones → view zone details → edit profile
Operator: Log in → submit an availability report → view report history
```

Where each role lands after login (`http://localhost:3000`):

| Role | Lands on | Can access | Blocked from |
|---|---|---|---|
| Not logged in | `/login` | login, signup | everything else |
| Driver | `/zones` | zone list, zone details, profile | `/operator/*` (redirected to `/zones`) |
| Operator / admin | `/operator/update` | submit report, report log | driver pages (redirected to `/operator/update`) |

Drivers sign up in the app; operators and admins are seeded accounts. To try
both roles, use two browser profiles (or an incognito window) because a
login replaces the current session.

Reservation, parking-session, and payment flows are out of scope until matching
backend endpoints are designed and implemented.

### Backend file plan

The backend follows this folder and file structure (implemented; see
[backend/README.md](backend/README.md) for endpoints and setup):

```text
backend/
├── package.json
├── tsconfig.json
├── .env.example
├── README.md
├── src/
│   ├── app.ts
│   ├── server.ts
│   ├── config/
│   │   └── env.ts
│   ├── db/
│   │   └── pool.ts
│   ├── middleware/
│   │   ├── authenticate.ts
│   │   ├── authorize.ts
│   │   └── errorHandler.ts
│   ├── routes/
│   │   ├── auth/
│   │   │   ├── auth.routes.ts
│   │   │   ├── auth.controller.ts
│   │   │   └── auth.service.ts
│   │   ├── zones/
│   │   │   ├── zones.routes.ts
│   │   │   ├── zones.controller.ts
│   │   │   └── zones.service.ts
│   │   └── operatorReports/
│   │       ├── reports.routes.ts
│   │       ├── reports.controller.ts
│   │       └── reports.service.ts
│   ├── repositories/
│   │   ├── auth.repository.ts
│   │   ├── zones.repository.ts
│   │   └── reports.repository.ts
│   └── schemas/
│       ├── auth.schema.ts
│       ├── zones.schema.ts
│       └── reports.schema.ts
└── tests/
    ├── auth.test.ts
    ├── zones.test.ts
    └── reports.test.ts
```

`app.ts` connects the route groups. `server.ts` starts the API. The `routes/`
files define API endpoints, `services/` contain application rules,
`repositories/` read and write PostgreSQL data, `schemas/` validate incoming
data, and `middleware/` handles login, permissions, and errors.

The frontend's API contract is in `frontend/CONTRACT.md`; the backend implements
it and the contract should be kept in sync with `backend/README.md`. Remaining
open decisions are listed in `PLAN.md`.

## Getting started

### Run everything (database → backend → frontend)

```bash
cp .env.example .env                 # root: database password
docker compose up -d                 # PostgreSQL on localhost:5432
                                     # port taken? DB_PORT=5434 docker compose up -d
cd backend
cp .env.example .env                 # set JWT_SECRET; DATABASE_URL port must match the DB port
npm install
npm run seed:demo                    # dev only: demo password "demo-pass-123" for seeded users
npm run dev                          # API on http://localhost:8000/api
```

Then, in another terminal, run the frontend (below) with `VITE_USE_MOCK=false`.
Demo logins: operator `somchai.boo@muic-parking.mock`, admin
`kittipong.sae@muic-parking.mock`, driver `napat.sri@student.muic-parking.mock`
(all with `demo-pass-123`), or sign up as a new driver.
On PowerShell use `$env:DB_PORT='5434'; docker compose up -d` and `copy` instead of `cp`.

### Run the frontend

```bash
cd frontend
npm install
npm run type-check
npm run lint
npm test
npm run build
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Configure `frontend/.env`
from [frontend/.env.example](frontend/.env.example) to point to the backend API
(see [backend/README.md](backend/README.md) to run it, including `npm run seed:demo`
for demo logins). Mock mode is available with `VITE_USE_MOCK=true`.
See [frontend/README.md](frontend/README.md) and
[frontend/OPEN_QUESTIONS.md](frontend/OPEN_QUESTIONS.md).

### Database setup (optional)

```bash
git clone https://github.com/<owner>/muic-smart-parking.git
cd muic-smart-parking
cp .env.example .env
docker compose up -d        # database ready on localhost:5432 (override with DB_PORT)
```

No Docker? See `database/README.md`, option B.

## How we work with Git

* `main` always works. Nobody pushes directly to it.
* Make a branch per task: `db/...`, `backend/...`, `frontend/...`
* Open a Pull Request and ask one teammate to review it before merging.
* Commit messages say what changed, e.g. `db: reject out-of-order reports`.

```bash
git checkout main && git pull
git checkout -b backend/operator-update-endpoint
# ...work...
git add . && git commit -m "backend: add operator update endpoint"
git push -u origin backend/operator-update-endpoint   # then open a PR on GitHub
```
