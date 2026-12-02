# Backend API — MUIC Smart Parking Locator

TypeScript / Express API between the Vue frontend and PostgreSQL. All parking data is simulated.
Business rules (report validation, freshness, FULL/LIMITED/STALE) live in the database (`database/02_rules.sql`); this API only authenticates, maps and returns them.

## Run

```bash
docker compose up -d            # from repo root: PostgreSQL with schema + seed
                                # if host port 5432 is taken: DB_PORT=5434 docker compose up -d
cd backend
cp .env.example .env            # set JWT_SECRET (>= 32 chars) and DATABASE_URL (match the DB port)
npm install
npm run dev                     # http://localhost:8000/api
npm run lint                    # type-check
npm test                        # unit/integration tests (repositories mocked, no DB needed)
npm run build && npm start
```

Frontend: set `VITE_USE_MOCK=false` and `VITE_API_BASE_URL=http://localhost:8000/api`.

## Endpoints (base `/api`)

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/health` | – | liveness |
| POST | `/auth/signup` | – | creates a DRIVER, sets HttpOnly cookie `parkly_session`, 201 `{user}` |
| POST | `/auth/login` | – | `{user}`; 401 `INVALID_CREDENTIALS` |
| GET / PATCH | `/auth/me` | session | PATCH updates name, licensePlate, carModel |
| POST | `/auth/logout` | – | clears cookie, 204 |
| GET | `/zones`, `/zones/:id` | session | `{zones, now, freshnessThresholdMinutes}` from `zone_availability(now())` |
| POST | `/operator/reports` | operator | 201 `{report}` with verdict `Accepted`/`Rejected` decided by the DB trigger |
| GET | `/operator/reports` | operator | `page, pageSize, zoneId, status` → `{reports, page, pageSize, total}` |

Sessions are a signed JWT in an HttpOnly cookie; `Authorization: Bearer <jwt>` is also accepted.
Errors: `{ "error": { "code", "message", "fields"? } }` with 401/403/404/409/422/500.

## Mapping notes

- DB roles `OPERATOR`/`ADMIN`/`SYSTEM` → API role `operator`; `DRIVER` → `driver`.
- Report source `OPERATOR_MANUAL` → `manual`; other sources → `simulated`; no report → `unknown`.
- A zone with no accepted report returns `available: 0`, `observedAt: null` (frontend shows Unknown); extra fields `code`, `freshness`, `availabilityStatus` are additive.
- Signup vehicle fields are stored in `vehicle` with `Unknown` for province/make/color.
- Operator reports submitted through the API are always stored as `OPERATOR_MANUAL` (`manual`); the request `source` value is accepted but ignored.
- Operator history: own reports plus reports for assigned zones; ADMIN sees all.

## Demo logins

After loading the seed, run `npm run seed:demo` (in `backend/`) to give every seeded mock user (except the SYSTEM gateway) the password `demo-pass-123` (override with `DEMO_PASSWORD`). Examples: operator `somchai.boo@muic-parking.mock` (ADT), `wanchai.tho@muic-parking.mock` (PHY), admin `kittipong.sae@muic-parking.mock`, driver `napat.sri@student.muic-parking.mock`. Development only — never run against real users. You can also sign up a new driver.
