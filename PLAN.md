# PLAN.md — Backend API

## Status (implementation started)

- [x] Phases 1–5 code: scaffold, auth, zones, operator reports, README, 14 mocked tests (`npm run lint`, `npm test` pass).
- [x] Smoke-tested against the seeded Docker PostgreSQL: login/me/logout, signup, PATCH, zones, accepted + rejected (invalid count, future time, unauthorised) reports, history filter, 401/403/409.
- [x] Phase 6 frontend integration (`VITE_USE_MOCK=false`), verified in the browser: operator login → submit report → report log (accepted + rejected verdicts); driver signup → zones (fresh/stale) → zone detail → profile save persisted after reload; driver redirected away from `/operator/*`.
- [x] Demo password script (`npm run seed:demo`), verified live.
- [x] Out-of-order rejection and ADMIN history scope verified live; SYSTEM account cannot log in.
- [x] Docs updated (root README, backend README, frontend CONTRACT/README/OPEN_QUESTIONS).
- [ ] Rate limiting; optional OpenAPI.
- [ ] Team decisions (see `frontend/OPEN_QUESTIONS.md`): vehicle storage, history scope, source dropdown, PATCH permissions.

## 1. Analysis

**State:** Frontend (Vue, with mock mode) and DB (schema, rules, seed, 31 SQL tests, docker-compose) exist. `backend/` is empty. The frontend expects a REST API per `frontend/CONTRACT.md`.

**Scope:** auth (signup/login/me/logout), zone availability (list/detail), operator reports (submit/history). Nothing else.

### Gaps between contract and database (decisions needed)

| # | Gap | Proposed resolution |
|---|---|---|
| 1 | Roles: API `driver`/`operator`; DB `DRIVER/OPERATOR/ADMIN/SYSTEM` | Map OPERATOR/ADMIN/SYSTEM → `operator`; DB role used for zone authorization |
| 2 | `app_user.affiliation` is NOT NULL; signup has none | Signup creates `DRIVER`, affiliation default `STUDENT` (or add column default) |
| 3 | `university_id`, `phone` optional; signup has `name` → `full_name` | Map directly |
| 4 | Vehicle is a separate table (plate + province + make/model/color NOT NULL); contract has flat `licensePlate`, `carModel` | Store in `vehicle`; need defaults for province/make/color (`''`/`Unknown`) or relax constraints; use the user's first vehicle for the API |
| 5 | No password/session storage; seed `password_hash` is placeholder | Backend hashes (argon2); add dev seed script setting real hashes for demo users; stateless signed cookie |
| 6 | Source values: contract `manual`/`simulated`; DB `OPERATOR_MANUAL`/`SENSOR_AGGREGATE_SIM`/`TEST_FIXTURE` | Map `OPERATOR_MANUAL`→`manual`, others→`simulated`; reports from API always `OPERATOR_MANUAL` |
| 7 | Report `verdict`/`reasonCode`: DB `report_status` enum | `ACCEPTED`→`Accepted`; `REJECTED_*`→`Rejected` with code = enum name, `reason` = `rejection_reason` |
| 8 | Zone `available`/`observedAt` may be null (UNKNOWN) | Pass nulls through; also expose `status`/`freshness` (additive) |
| 9 | Zone `id` string; DB int and `zone_code` | Use `String(zone_id)`; accept id (optionally code) in `GET /zones/{id}` |
| 10 | `GET /operator/reports` scope: own vs all zones | Own reports for OPERATOR; all for ADMIN (confirm) |
| 11 | Unauthorised submits still insert a row (`REJECTED_UNAUTHORISED`) | Return 403 for non-operators before insert; for operators on unassigned zone, insert + return Rejected (audit) |
| 12 | Report history item needs `createdAt` | Use `received_at` |
| 13 | `PATCH /auth/me` unconfirmed | Implement name + vehicle fields only |
| 14 | `observedAt`/`now`: freshness needs server time | Return `now` and `freshnessThresholdMinutes` (from `system_setting.freshness_threshold_minutes`) |

Confirm items 4, 10, 13 with the team (see `frontend/OPEN_QUESTIONS.md`) and record answers in `frontend/CONTRACT.md`.

## 2. Target API

Base `/api`, JSON, cookie auth.

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/auth/signup` | – | 201, sets cookie, returns `{user}` |
| POST | `/auth/login` | – | 200, sets cookie, `{user}`; 401 on bad creds / inactive |
| GET | `/auth/me` | any | `{user}` |
| PATCH | `/auth/me` | any | update name/plate/car |
| POST | `/auth/logout` | any | clears cookie, 204 |
| GET | `/zones` | any (driver+operator) | `{zones, now, freshnessThresholdMinutes}` from `zone_availability(now())` |
| GET | `/zones/:id` | any | `{zone, now, freshnessThresholdMinutes}`; 404 unknown |
| POST | `/operator/reports` | operator | body `{zoneId, available, observedAt, source}` → report (Accepted/Rejected) |
| GET | `/operator/reports` | operator | `page,pageSize,zoneId,status` → `{reports,page,pageSize,total}` |
| GET | `/health` | – | DB ping |

Error handling: zod failures → 422 with `fields`; duplicate email → 409; bad/missing auth → 401; wrong role → 403.

## 3. Structure and workflow (from README.md — mandatory)

Use the README "Backend file plan" layout exactly (see AGENTS.md for the tree). Mapping of work to files:

| Feature | Files |
|---|---|
| Config / DB | `src/config/env.ts`, `src/db/pool.ts` |
| Auth | `routes/auth/auth.{routes,controller,service}.ts`, `repositories/auth.repository.ts`, `schemas/auth.schema.ts`, `middleware/authenticate.ts`, `middleware/authorize.ts` |
| Zones | `routes/zones/zones.{routes,controller,service}.ts`, `repositories/zones.repository.ts`, `schemas/zones.schema.ts` |
| Reports | `routes/operatorReports/reports.{routes,controller,service}.ts`, `repositories/reports.repository.ts`, `schemas/reports.schema.ts` |
| Errors | `middleware/errorHandler.ts` |
| Wiring | `src/app.ts` (routes), `src/server.ts` (start) |
| Tests | `tests/auth.test.ts`, `tests/zones.test.ts`, `tests/reports.test.ts` |

Extras not in the README (health check, rate limiting, demo-password script, OpenAPI) are optional and must stay inside the existing folders or be agreed with the team first.

Git: one `backend/<task>` branch per phase below, commits prefixed `backend: `, PR with one teammate review, never push to `main`. Frontend integration: confirm the contract with the backend owner before wiring.

## 4. Phases (tasks)

### Phase 0 — Alignment (0.5 d)
- [ ] Resolve decisions 2, 4, 10, 13 with team; update `CONTRACT.md`.
- [ ] Decide auth mechanism (signed JWT in HttpOnly cookie recommended).

### Phase 1 — Scaffold (0.5 d)
- [ ] `backend/package.json`, `tsconfig.json`, eslint, vitest, `.env.example` (`DATABASE_URL`, `JWT_SECRET`, `PORT=8000`, `CORS_ORIGIN`, `COOKIE_SECURE`).
- [ ] `config/env.ts` (zod-validated), `db/pool.ts`, `app.ts`, `server.ts`, `middleware/errorHandler.ts`, `/health`.
- [ ] CORS (credentials, expose `Date`), helmet, JSON body limit, request logging.
- DoD: `npm run dev` serves `/api/health` against docker Postgres.

### Phase 2 — Auth (1 d)
- [ ] `auth.schema.ts`, repository (user by email, create user + optional vehicle in a transaction), service (argon2 hash/verify, role mapping), controller, routes.
- [ ] `authenticate` (cookie/bearer → user) and `authorize(role)` middleware.
- [ ] Dev script/seed to set real password hashes for demo driver + operator accounts (documented; not committed secrets).
- [ ] Rate-limit login/signup.
- DoD: signup→me→logout→me(401) works; inactive user can't log in.

### Phase 3 — Zones (0.5 d)
- [ ] Repository: `SELECT * FROM zone_availability(now())` + threshold setting.
- [ ] Mapper to contract shape (source mapping, nulls, string ids).
- [ ] `GET /zones`, `GET /zones/:id`.
- DoD: values match `v_zone_availability_now`; UNKNOWN/STALE zones return null/flags, never claim free/full.

### Phase 4 — Operator reports (1 d)
- [ ] `reports.schema.ts` (zoneId, integer `available`, ISO `observedAt`, source).
- [ ] Insert into `availability_report` (`reported_by` = session user, `source='OPERATOR_MANUAL'`, `is_simulated=true`) `RETURNING` status/reason; map to verdict.
- [ ] History query with pagination, `zoneId`, `status` filters, ordered by `received_at DESC`, plus total count.
- [ ] Concurrency relies on DB `FOR UPDATE` in trigger; no extra locking.
- DoD: all four rejection paths (unauthorised, invalid count, future, out-of-order) return Rejected with matching `reasonCode`.

### Phase 5 — Tests & docs (1 d)
- [ ] Integration tests (supertest) against a throwaway Postgres (docker-compose DB, each test in a rolled-back transaction or fresh schema load): `auth.test.ts`, `zones.test.ts`, `reports.test.ts`.
- [ ] Contract test: sample responses validate against frontend guards/types.
- [ ] `backend/README.md` (run, env, endpoints); update root README status and `frontend/OPEN_QUESTIONS.md`.
- [ ] Optional: OpenAPI spec (`docs/openapi.yaml`) generated from zod schemas.

### Phase 6 — Integration (0.5 d)
- [ ] Run frontend with `VITE_USE_MOCK=false`, `VITE_API_BASE_URL=http://localhost:8000/api`; walk both user flows end-to-end.
- [ ] Fix adapter mismatches in `frontend/src/services/apiAdapter.ts` only.
- [ ] Add backend job to CI (lint, build, test) if CI exists.

## 5. Risks
- Cookie auth across origins (SameSite/CORS) — test early in Phase 1/2.
- Seed password hashes are placeholders — demo logins need Phase 2 script.
- Duplicating DB rules in JS would drift; keep logic in SQL.
- Vehicle model mismatch may need a small schema migration (coordinate with DB owner; update `01_schema.sql` + tests).

## 6. Definition of done
Both user flows (driver: signup/login → zones → detail; operator: login → submit → history) work against the real API with `VITE_USE_MOCK=false`; backend lint/build/tests green; DB tests still pass; contract docs updated.
