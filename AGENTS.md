# AGENTS.md — MUIC Smart Parking Locator (Team T04)

Instructions for AI coding assistants. Product details are in [README.md](README.md); plan and
progress in [PLAN.md](PLAN.md); checks and decisions in [EVIDENCE.md](EVIDENCE.md).

## Project context

Parkly: drivers see **simulated** per-spot availability for two car parks (ADT, PHY), hold a spot in
a parking session and finish it with a manual demo payment; operators report individual spots.

```
Vue frontend (frontend/) ⇄ Express/TypeScript API (backend/) ⇄ PostgreSQL 16 (database/, schema `parking`)
```

- The frontend never talks to PostgreSQL. Only the backend does.
- Data is simulated/mock. Never claim it is real MUIC availability or that a payment was verified.

## Relevant files

| Topic | File |
|---|---|
| API contract (paths, shapes, errors) | `frontend/CONTRACT.md` |
| Frontend adapter for that contract (only place with endpoint paths) | `frontend/src/services/apiAdapter.ts`, `frontend/src/api/types.ts` |
| Screen-by-screen workflow | `frontend/WORKFLOW.md`, `frontend/src/views/Screens.vue` |
| Expanded scope and its decisions | `backend/GUIDE_SCOPE.md` |
| Schema, enums | `database/01_schema.sql` |
| Zone-count rules (validation, freshness, recommendation) | `database/02_rules.sql` |
| Spot reports, sessions, spot inventory, zone totals from spots | `database/04_spots_sessions.sql` |
| Demo fee (first 5 min free, then ฿20 per started hour) | `database/05_demo_fee_free_minutes.sql` |
| Seed/mock data | `database/03_seed.sql` |
| DB tests (controlled clock) | `database/tests/test_data_rules.sql`, `test_spots_sessions.sql`, `test_spots_edge_cases.sql`, `test_demo_fee.sql` |
| Backend layering | `backend/src/routes/**` → `*.service.ts` → `backend/src/repositories/*` → pg |
| Backend tests | `backend/tests/*.test.ts` (mocked repos), `backend/tests/sessions.integration.test.ts` (real DB) |

## Change boundaries

1. **Business rules live in the database** (`trg_validate_availability_report`, `trg_validate_spot_report`,
   `spot_inventory()`, `zone_spot_availability()`, `start_session()`/`stop_session()`/`confirm_session_payment()`).
   Do NOT re-implement validation, freshness, FULL/LIMITED/STALE/UNKNOWN or session conflicts in
   TypeScript. Insert/call, read back the result, and map it. The frontend displays the server's
   `availabilityStatus`; its own freshness rule is only a mock-mode fallback.
2. `availability_report` and `spot_report` are append-only; `parking_session` rows are never deleted.
   Rejected reports are stored and returned with `verdict: "Rejected"`; they never affect drivers.
3. Parameterized queries only. SQL only in `backend/src/repositories/` (and the two dev seed scripts in `src/db/`).
4. Never store/log plaintext passwords or return `password_hash`. Seed hashes are placeholders.
5. The server role is authoritative (`DRIVER`→`driver`; `OPERATOR`/`ADMIN`/`SYSTEM`→`operator`),
   enforced with `authorize()` middleware. Session routes act only on the caller's own session.
   Never expose another driver's identity (spot inventory only returns `heldByYou`).
6. Do not commit `.env`; secrets come from env vars validated in `config/env.ts`.
7. Out of scope: real payment providers or transfer verification, sensors/camera counting,
   navigation, push/WebSocket (polling every 10 s is the agreed mechanism), public hosting.
8. Keep response shapes exactly as `frontend/CONTRACT.md`. If a shape changes, update the contract,
   `apiAdapter.ts` and `types.ts` in the same change and tell the frontend owner.
9. Schema changes go in a numbered `database/0N_*.sql` file plus a SQL test; do not edit the seed's
   deterministic data without the database owner.
10. Ask the team before adding top-level folders, renaming files, removing agreed behaviour,
    or changing the freshness threshold / fee / session rules.

## Commands

```bash
DB_PORT=5434 docker compose up -d          # Postgres 16 with database/01–05 loaded (port 5434 on the dev PC)
docker compose down -v                     # wipe DB (next up reloads the SQL files)
docker exec -i muic-parking-db psql -U parking_admin -d parking -v ON_ERROR_STOP=1 < database/tests/test_data_rules.sql
docker exec -i muic-parking-db psql -U parking_admin -d parking -v ON_ERROR_STOP=1 < database/tests/test_spots_sessions.sql
docker exec -i muic-parking-db psql -U parking_admin -d parking -v ON_ERROR_STOP=1 < database/tests/test_spots_edge_cases.sql
docker exec -i muic-parking-db psql -U parking_admin -d parking -v ON_ERROR_STOP=1 < database/tests/test_demo_fee.sql
cd backend  && npm install && npm run lint && npm test && npm run build
cd backend  && npm run test:integration    # needs TEST_DATABASE_URL to a *_test database
cd backend  && npm run seed:demo && npm run dev   # plus npm run seed:spots:watch in another terminal
cd frontend && npm install && npm run type-check && npm run lint && npm test && npm run build
cd frontend && npm run dev                 # with VITE_USE_MOCK=false for the real API
```

## Working and review expectations

- Follow PLAN.md; record a plan change there before implementing it. Work in small steps and run
  the relevant checks after each step.
- Git: `main` always works and nobody pushes to it; one branch per task (`db/...`, `backend/...`,
  `frontend/...`); commit messages prefixed with the area (`backend: add spot report endpoint`);
  open a PR and have one teammate review before merging.
- Write the expected outcome of a check in EVIDENCE.md before generating test code; inspect the
  assertions; when an action is rejected, check that stored data did not change.
- In SQL tests, never perform an action and check its effect in the same statement (one snapshot);
  use two statements. Mutation-test new rules (plant a bug, confirm a test fails).
- Report results honestly: list every check run with its result, say which checks could not be run
  and why, and flag uncertainty for human review. Never fill EVIDENCE.md member entries or user
  feedback on someone's behalf.
- For frontend integration, run with `VITE_USE_MOCK=false` and `VITE_API_BASE_URL` set.
