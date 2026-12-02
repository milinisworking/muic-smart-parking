# AGENTS.md — MUIC Smart Parking Locator (Team T04)

Guidance for AI coding agents. Current focus: **implement the backend API in `backend/`**. See [PLAN.md](PLAN.md).

## Architecture

```
Vue frontend (frontend/) ⇄ Backend API (backend/) ⇄ PostgreSQL 16 (database/, schema `parking`)
```

- The frontend never talks to PostgreSQL. Only the backend does.
- Data is **simulated/mock**. Never claim it is real MUIC availability.
- `backend/` is empty (`.gitkeep`). **Follow the README.md "Backend file plan" exactly** (file names, folders, responsibilities). Do not add top-level folders or rename files without team agreement.

```
backend/ package.json tsconfig.json .env.example README.md
  src/ app.ts server.ts
    config/env.ts            db/pool.ts
    middleware/ authenticate.ts authorize.ts errorHandler.ts
    routes/auth/            auth.routes.ts auth.controller.ts auth.service.ts
    routes/zones/           zones.routes.ts zones.controller.ts zones.service.ts
    routes/operatorReports/ reports.routes.ts reports.controller.ts reports.service.ts
    repositories/ auth.repository.ts zones.repository.ts reports.repository.ts
    schemas/ auth.schema.ts zones.schema.ts reports.schema.ts
  tests/ auth.test.ts zones.test.ts reports.test.ts
```

`app.ts` wires route groups; `server.ts` starts the API; routes define endpoints; services hold application rules; repositories read/write PostgreSQL; schemas validate input; middleware handles login, permissions, errors.

## Sources of truth (read before coding)

| Topic | File |
|---|---|
| Provisional API contract | `frontend/CONTRACT.md` |
| Adapter that consumes the API (paths, envelopes) | `frontend/src/services/apiAdapter.ts`, `frontend/src/api/types.ts` |
| Open questions to confirm | `frontend/OPEN_QUESTIONS.md` |
| Schema, enums | `database/01_schema.sql` |
| Business rules (report validation, freshness, status) | `database/02_rules.sql` |
| Seed/mock data, DB tests | `database/03_seed.sql`, `database/tests/test_data_rules.sql` |

## Stack (backend)

TypeScript (required by the README plan: `package.json`, `tsconfig.json`). Library picks are not fixed by the README; default suggestion: Express, `pg`, `zod`, `argon2`, `vitest` + `supertest`.
Layering: `routes → controller → service → repository → pg`. Keep SQL only in `repositories/`.

## Non-negotiable rules

1. **Business rules live in the DB** (`trg_validate_availability_report`, `zone_availability()`). Do NOT re-implement validation, freshness, or FULL/LIMITED/STALE logic in JS. Insert the report, read back `status`/`rejection_reason`, and map it. Read zones via `zone_availability(now())`.
2. `availability_report` is append-only. Never UPDATE/DELETE it. Rejected reports are still inserted (audit) and returned to the operator with `verdict: "Rejected"`; they are never shown to drivers.
3. Always use parameterized queries. No string-built SQL.
4. Never store/log plaintext passwords or return `password_hash`. Seed hashes are placeholders — do not treat as valid.
5. The server role is authoritative; derive it from the DB (`DRIVER`→`driver`, `OPERATOR`/`ADMIN`/`SYSTEM`→`operator` for the frontend) and enforce it with middleware, not client input.
6. Do not commit `.env`; secrets come from env vars validated in `config/env.ts`.
7. Reservation/session/payment endpoints are out of scope.
8. Keep response shapes exactly as `frontend/CONTRACT.md` unless the contract file is updated in the same change.

## Conventions

- JSON in/out, camelCase fields; IDs are strings in the API (DB ints → `String(id)`).
- Timestamps are ISO-8601 UTC.
- Error body: `{ "error": { "code", "message", "fields"?: {name: string} } }`; statuses 401/403/409/422/5xx.
- Base path `/api`. Default port 8000 (frontend example `http://localhost:8000/api`). Enable CORS with credentials for the frontend origin (`http://localhost:3000`) and expose the `Date` header.
- Auth: HttpOnly, SameSite cookie session (signed JWT or server session); optionally also return `token`.

## Commands

```bash
docker compose up -d                       # Postgres with schema+seed on :5432
docker compose down -v                     # wipe DB
psql $DATABASE_URL -f database/tests/test_data_rules.sql   # DB rule tests
cd frontend && npm install && npm run type-check && npm run lint && npm test
cd backend  && npm install && npm run dev | build | lint | test   # once scaffolded
```

## Workflow

- Per README "How we work with Git": `main` always works and nobody pushes to it; one branch per task named `backend/...` (e.g. `backend/zones-endpoint`); commit messages say what changed, prefixed `backend: ` (e.g. `backend: add operator update endpoint`); open a PR and have one teammate review before merging.
- Endpoints/response shapes in `frontend/CONTRACT.md` must be confirmed with the backend owner before integration.
- Run backend lint + tests before finishing. For frontend integration, run with `VITE_USE_MOCK=false` and `VITE_API_BASE_URL` set.
- If you change an endpoint shape, update `frontend/CONTRACT.md` and tell the frontend owner (adapter lives in one file).
