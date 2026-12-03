# Backend API — MUIC Smart Parking Locator

TypeScript / Express API between the Vue frontend and PostgreSQL. **All parking data is simulated.**
Business rules live in the database (`database/02_rules.sql`, `database/04_spots_sessions.sql`):
report validation, freshness, zone status, session conflicts and the demo fee. This API authenticates,
validates input shape, calls the database and maps results to the contract in `frontend/CONTRACT.md`.

## Run

Requires Node.js **22.9 or newer** (the scripts use `--env-file-if-exists`) and the project database.

```bash
# from the repo root: PostgreSQL 16 with schema + rules + seed (+ 04_spots_sessions.sql, 05_demo_fee_free_minutes.sql)
DB_PORT=5434 docker compose up -d          # PowerShell: $env:DB_PORT='5434'; docker compose up -d
cd backend
cp .env.example .env                        # set JWT_SECRET (>= 32 chars); DATABASE_URL port must match DB_PORT
npm install
npm run seed:demo                           # dev only: password "demo-pass-123" for seeded users
npm run seed:spots                          # dev only: fresh simulated report for every free spot (fresh for 10 min)
npm run seed:spots:watch                    # same, then re-confirms every spot's state every 60 s while running
npm run dev                                 # http://localhost:8000/api
npm run lint                                # type-check
npm test                                    # unit tests (repositories mocked, no DB needed)
npm run build && npm start
```

Frontend: set `VITE_USE_MOCK=false` and `VITE_API_BASE_URL=http://localhost:8000/api`.

### Integration test (real database)

`tests/sessions.integration.test.ts` checks that two drivers reserving the same spot at the same moment
produce exactly one session. It **rebuilds** the schema of the database it is given, so it only runs
against a database whose name ends in `_test`:

```bash
docker exec muic-parking-db createdb -U parking_admin parking_test     # once
# add to backend/.env (or export in the shell):
# TEST_DATABASE_URL=postgresql://parking_admin:change_me_locally@localhost:5434/parking_test
npm run test:integration
```

Without `TEST_DATABASE_URL` the test is reported as skipped by `npm test`.

## Endpoints (base `/api`)

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/health` | – | liveness |
| POST | `/auth/signup` | – | creates a DRIVER, sets HttpOnly cookie `parkly_session`, 201 `{user}` |
| POST | `/auth/login` | – | `{user}`; 401 `INVALID_CREDENTIALS` |
| GET / PATCH | `/auth/me` | session | PATCH updates name, licensePlate, carModel |
| POST | `/auth/logout` | – | clears cookie, 204 |
| GET | `/zones`, `/zones/:id` | session | zone totals from `zone_spot_availability(now())` |
| GET | `/zones/:id/spots` | session | per-spot status from `spot_inventory(now())`, session state applied |
| POST | `/operator/spot-reports` | operator | 201 `{report}`; verdict by the DB trigger; an accepted Available report can close a session |
| GET | `/operator/spot-reports` | operator | `page, pageSize, zoneId, status` → `{reports, page, pageSize, total}` |
| GET | `/sessions/current` | driver | `{session}` or `{session: null}` |
| POST | `/sessions` | driver | `{zoneId, spotId}` → 201 `{session}`; 409 `SPOT_UNAVAILABLE` / `SPOT_TAKEN` / `SESSION_EXISTS` |
| POST | `/sessions/current/stop` | driver | → `payment_pending` with the demo fee |
| POST | `/sessions/current/confirm-payment` | driver | records the driver's manual declaration → `completed` |
| POST / GET | `/operator/reports` | operator | older zone-wide count reports (kept; not used by the current UI) |

Login/signup set a signed JWT in an HttpOnly cookie and also return it as `token`. A request's
`Authorization: Bearer <jwt>` wins over the cookie: the frontend keeps the token per browser tab, so
several demo accounts can be logged in in different tabs without the last login taking over the others.
Errors: `{ "error": { "code", "message", "fields"? } }` with 401/403/404/409/422/500.

## How the session rules reach HTTP

The database functions `start_session`, `stop_session` and `confirm_session_payment` raise custom
SQLSTATE codes; `repositories/sessions.repository.ts` turns them into `SessionRuleError` and
`routes/sessions/sessions.service.ts` maps them:

| SQLSTATE | HTTP | Code |
|---|---|---|
| PS001 | 403 | `FORBIDDEN` (not an active driver) |
| PS002 | 404 | `SPOT_NOT_FOUND` |
| PS003 | 409 | `SPOT_UNAVAILABLE` (not a fresh Available spot) |
| PS004 | 409 | `SPOT_TAKEN` (another session holds it) |
| PS005 | 409 | `SESSION_EXISTS` (driver already has an unfinished session) |
| PS006 | 404 | `NO_ACTIVE_SESSION` |
| PS007 | 409 | `SESSION_NOT_STOPPED` |

## Mapping notes

- DB roles `OPERATOR`/`ADMIN`/`SYSTEM` → API role `operator`; `DRIVER` → `driver`.
- Zone `source` is `simulated` when any spot has a report, otherwise `unknown`. Spot reports from the API are stored as `OPERATOR_MANUAL` (`manual`); `seed:spots` stores `SENSOR_AGGREGATE_SIM`.
- A zone with no spot reports returns `available: 0`, `observedAt: null`, `availabilityStatus: UNKNOWN`.
- Signup vehicle fields are stored in `vehicle` with `Unknown` for province/make/color.
- Report history: own reports plus reports for assigned zones; ADMIN sees all.

## Demo logins

After loading the seed, run `npm run seed:demo` to give every seeded mock user (except the SYSTEM gateway) the
password `demo-pass-123` (override with `DEMO_PASSWORD`). Examples: operator `somchai.boo@muic-parking.mock`
(ADT), `wanchai.tho@muic-parking.mock` (PHY), admin `kittipong.sae@muic-parking.mock`, driver
`napat.sri@student.muic-parking.mock`. Development only — never run against real users.

`npm run seed:spots` (optionally `SPOT_OCCUPIED_SHARE=0.6`) gives every free spot a fresh simulated report
so the map is not all Unknown. Reports go stale after 10 minutes. `npm run seed:spots:watch` keeps them
fresh: after the first run it calls `refresh_spot_reports()` every 60 s (`SPOT_REFRESH_SECONDS`), a simulated
sensor heartbeat that re-confirms each spot's latest state without changing it and skips spots held by a
session. Stop it to demonstrate Stale data.
