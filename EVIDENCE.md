# EVIDENCE.md — Backend decision history

Evidence for the presentation and defence of the backend of MUIC Smart Parking
Locator (Team T04). Each decision lists the context, the options, the choice,
the reason, and where to verify it in the repo. Items marked **OPEN** still need
team confirmation.

## 1. Timeline

| Step | What happened | Evidence |
|---|---|---|
| 1 | Analysed README, frontend contract, DB schema and rules; wrote the plan | `PLAN.md` (gap table, phases, risks), `AGENTS.md` |
| 2 | Aligned plan to the README's mandatory backend file layout and Git workflow | `README.md` "Backend file plan", "How we work with Git"; `PLAN.md` §structure |
| 3 | Saved a checkpoint copy of the project before writing code | Session folder `files\checkpoint-before-backend` (58 files) |
| 4 | Implemented auth, zones, operator reports with 14 mocked tests | `backend/src/**`, `backend/tests/*.test.ts` |
| 5 | Started the DB in Docker; smoke-tested every endpoint against seeded data | `docker-compose.yml`, `backend/README.md` |
| 6 | Integrated with the frontend in real mode; verified in a browser | `frontend/.env.example`, `frontend/CONTRACT.md` |
| 7 | Added the demo-password script; tested out-of-order, admin and system-account cases live | `backend/src/db/seedDemoPasswords.ts` |
| 8 | Updated READMEs and contract docs | `README.md`, `backend/README.md`, `frontend/*.md` |

## 2. Architecture decisions

### D1. Three tiers: browser → API → PostgreSQL
- **Why:** the README's workflow plan forbids the frontend from touching the DB.
- **Evidence:** `README.md` "Workflow plan"; the frontend only calls `/api`.

### D2. Follow the README's backend file plan exactly
- **Options:** free-form structure vs. the README layout.
- **Choice:** routes (routes/controller/service), repositories, schemas, middleware, config, db, tests as listed.
- **Why:** the user said to stick to the README guideline; teammates expect that layout.
- **Evidence:** `README.md` layout tree equals `backend/src/` and `backend/tests/`.

### D3. Express + TypeScript (default, not mandated)
- **Why:** matches the README `.ts` file names and the TypeScript frontend; small, well-known stack.
- **Libraries:** `zod` (validation), `pg` (parameterised SQL), `argon2` (passwords), `jsonwebtoken`, `vitest` + `supertest`.

### D4. Business rules stay in the database
- **Options:** re-implement validation in the API vs. rely on the DB trigger.
- **Choice:** the API inserts into `availability_report` and reads back `status` and `rejection_reason`; freshness comes from `zone_availability(now())`.
- **Why:** one source of truth. The database owner already wrote and tested these rules, so the API cannot drift from them.
- **Evidence:** `database/02_rules.sql` (`trg_validate_availability_report`), `backend/src/repositories/reports.repository.ts`, `database/tests/test_data_rules.sql`.

### D5. Rejected reports return HTTP 201 with `verdict: "Rejected"`
- **Why:** a rejected report is still stored as an audit row (the table is append-only), and the frontend contract shows both verdicts in the report log. It is a valid business outcome, not a client error.
- **Evidence:** live test of out-of-order, future-time and unauthorised reports; `frontend/CONTRACT.md`.

## 3. Security decisions

### D6. JWT in an HttpOnly cookie (`parkly_session`)
- **Options:** token in the response body + localStorage vs. HttpOnly cookie.
- **Choice:** cookie (sameSite=lax), 8 hour lifetime; a Bearer header is also accepted. The token is not returned in the body.
- **Why:** JavaScript cannot read the cookie, which reduces XSS token theft. The frontend uses `credentials: include`.
- **Evidence:** `backend/src/routes/auth/auth.service.ts`, `app.ts` (CORS credentials from `CORS_ORIGIN`).

### D7. argon2 password hashing; placeholder hashes never validate
- **Why:** the seed users carry placeholder hashes. The API refuses them, so nobody can log in until a real hash is set.
- **Evidence:** `seedDemoPasswords.ts` sets hashes for dev only.

### D8. Uniform login failure (401 `INVALID_CREDENTIALS`)
- **Why:** no distinction between unknown email, wrong password and inactive account, which avoids account enumeration.

### D9. Users are re-loaded from the DB on every request
- **Why:** a deactivated user or changed role takes effect immediately; the token is not trusted for role.

### D10. The SYSTEM gateway account cannot log in
- **Why:** it is a machine account (simulated gateway), not a person. Verified live: login returns 401.

### D11. Role-based access
- DB `DRIVER` → `driver`; `OPERATOR`, `ADMIN`, `SYSTEM` → `operator`. Report routes need `operator` (drivers get 403). Zones need any logged-in user.
- **Why:** it matches the two user flows in the README and the roles in the contract.

### D12. Parameterised queries only, zod validation at the boundary
- **Why:** prevents SQL injection and malformed input. Errors use one envelope, `{error:{code,message,fields?}}`.

## 4. Contract gap decisions (frontend contract vs database)

| # | Gap | Decision | Why |
|---|---|---|---|
| G1 | Frontend wants `available: number`; a zone with no accepted report has none | Return `available: 0`, `observedAt: null` (UI shows Unknown); add `availabilityStatus`, `freshness`, `code` as additive fields | The frontend type guard requires a number; additive fields do not break it |
| G2 | Frontend sends a `source` (manual/simulated) | **OPEN.** The backend ignores it and stores `OPERATOR_MANUAL` | Operator submissions are manual by definition; a simulated source would need a separate path |
| G3 | Signup sends a licence plate, DB has a vehicle table | Create a `DRIVER`, affiliation `STUDENT`; create a vehicle only if a plate is given, with province/make/colour `Unknown`. **OPEN** | The DB requires fields the UI does not collect |
| G4 | Operator history scope | Own reports plus reports for assigned zones; ADMIN sees all. **OPEN** | An operator should see the rejected report they submitted even to a zone they are not assigned to. Verified live: ADMIN sees 122 reports, ADT operator 78, PHY operator only zone 2 |
| G5 | Profile editing | `PATCH /auth/me` updates name and first vehicle. **OPEN** | Matches the frontend profile page; email and role are not editable |
| G6 | `observedAt` | Optional, default now; must be an integer `available`. Range, future-time and order errors are the DB's verdict, not 422 | Keeps rule ownership in the DB (D4) |
| G7 | Ids | Returned as strings | The frontend contract uses string ids |

## 5. Environment and tooling decisions

- **DB port 5434 on this machine.** Local PostgreSQL 16 and 17 services hold 5432 and 5433. `docker-compose.yml` now reads `"${DB_PORT:-5432}:5432"`, so teammates keep the default 5432 and the change is backward compatible.
- **`--env-file-if-exists=.env`** in the npm scripts loads config without an extra dependency (Node 24).
- **Demo passwords by script, not committed.** `npm run seed:demo` sets `demo-pass-123` on the 35 mock users (SYSTEM excluded). The script is dev-only; no hashes or secrets are committed. `.env` is git-ignored in every folder.
- **Tests mock the repositories** (14 tests, no DB needed) so they run anywhere and in CI. Real-DB behaviour was verified by live smoke tests instead.

## 6. Verification evidence

| Check | Result |
|---|---|
| `backend`: `npm run lint`, `npm run build`, `npm test` | pass; 14 of 14 tests |
| `frontend`: `type-check`, `build`, `test` | pass; 9 of 9 tests; lint has 0 errors, 522 pre-existing warnings |
| Live API smoke test vs seeded PostgreSQL | login, me, logout, signup, PATCH, zones, accepted and rejected reports, history filters, 401/403/409 |
| Rejection cases | invalid count, future timestamp, unauthorised zone, older timestamp and same timestamp (out-of-order) |
| Role scoping | ADMIN 122 reports vs. ADT operator 78; PHY operator sees only zone 2 |
| SYSTEM account login | 401 |
| Browser run, real mode | operator login → submit → report log with accepted and rejected rows; driver signup → zones → zone detail → profile save persisted after reload; driver redirected from `/operator/*`; logout |

## 7. Known limitations and open items

- No login rate limiting yet; no OpenAPI file.
- The five **OPEN** items above (G2–G5, plus signup affiliation default) need confirmation from the team and a matching update to `frontend/CONTRACT.md`.
- Reservation, parking-session and payment flows are out of scope (README).
- Operator-to-driver spot updates are not implemented end-to-end in API mode. The backend currently accepts zone-wide availability counts only; it has no per-spot status/inventory endpoint. The current operator UI submits individual spot reports only in mock mode and disables that action against the API, so those reports cannot currently update a real driver's spot map. `GUIDE_SCOPE.md` and `WORKFLOW.md` describe the intended next workflow: persist accepted reports in the shared database, expose latest spot status together with reservation/session occupancy, and have the driver map refresh while visible (initially polling about every 10 seconds and immediately on return to the tab). Polling is not instant push; WebSocket/SSE is optional. This work also requires resolving the scope conflict: the current `PLAN.md`, `README.md`, and `AGENTS.md` still exclude reservation/session endpoints, while the newer guide/workflow describe them.
- The project folder was not a git repository during development, so there is no commit history. This file and `PLAN.md` are the record. Follow the README Git flow once it is pushed (branch `backend/...`, a PR, one reviewer).

## 8. Likely defence questions

- **Why not validate reports in the API?** D4: one source of truth, already tested in `database/tests/test_data_rules.sql`.
- **Why HTTP 201 for a rejected report?** D5: it is stored as an audit row and shown in the log.
- **How are passwords protected?** argon2 hashes, a uniform 401, no token in the body (D6–D8).
- **Can a driver call operator endpoints?** No, they get 403 (D11); this was checked in the browser and the API.
- **Is the data real?** No. All parking data is simulated; the UI labels it.
