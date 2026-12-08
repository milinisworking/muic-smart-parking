# Implementation plan

## First workflow

An operator reports a single spot (e.g. PHY `A-07`) as Available or Occupied → the database
validates and stores the report → the driver's zone list and spot map (polling every 10 s) show the
spot's latest fresh status → the driver confirms a free spot, which becomes their parking session
and is unavailable to everyone else → the driver stops the session, sees the demo fee, pays in their
own banking app and confirms in Parkly (or an operator reports the spot Available after the car
left) → the spot is released and the driver is back on the home screen.

## Steps

### Phase A — zone-count prototype (done before 3 Dec)

1. Database: schema, validation trigger, `zone_availability(p_now)`, recommendation, seed and 31 SQL
   tests (`database/01–03`, `tests/test_data_rules.sql`). Check: SQL tests.
2. Backend: auth (argon2, JWT cookie), `GET /zones`, `POST/GET /operator/reports`; 14 mocked tests.
   Check: lint, unit tests, live smoke test against the seeded DB.
3. Frontend: Vue screens for login/signup, zones, zone detail, profile, operator update/log, with
   mock mode; integration with `VITE_USE_MOCK=false`. Check: type-check, unit tests, browser walk-through.

### Phase B — per-spot reports and sessions (`backend/GUIDE_SCOPE.md`, decided 3 Dec)

4. `database/04_spots_sessions.sql`: append-only `spot_report` with a validation trigger
   (authorised operator, not future, not out-of-order); `parking_session` with partial unique
   indexes (one unfinished session per driver and per spot); `spot_inventory(p_now)`;
   `zone_spot_availability(p_now)`; `start_session` / `stop_session` / `confirm_session_payment`;
   an Available report closes an open session only if observed after it started;
   `simulate_spot_reports` for demo data.
   Check: `database/tests/test_spots_sessions.sql` (controlled clock).
5. Backend endpoints: `GET /zones/:id/spots`, `POST/GET /operator/spot-reports`,
   `GET /sessions/current`, `POST /sessions`, `POST /sessions/current/stop`,
   `POST /sessions/current/confirm-payment`; `GET /zones` totals from spot reports; DB error codes
   mapped to 403/404/409. Check: lint + unit tests with mocked repositories.
6. Backend integration test against a real `*_test` database: two drivers reserve the same spot at
   the same time → exactly one 201 and one 409; one driver reserves two spots at once → one session;
   operator Available report ends the session. Check: `npm run test:integration`.
7. `npm run seed:spots` dev script. Check: run it, then the map shows fresh spots.
8. Frontend: operator spot form → API (observation time defaults to submit time); spot map,
   session, payment and success screens → API; polling every 10 s (stops while the tab is hidden);
   use the server's zone status so Stale/Unknown are never shown as Full; "no reliable alternative"
   message. Check: type-check, lint, unit tests, build; browser walk-through with two accounts.
9. Docs: README, AGENTS, PLAN, EVIDENCE, CONTRACT, backend/database/frontend READMEs.

## Plan review

- **Rules stay in the database** (team instruction, as in Phase A): spot validation, freshness,
  zone status and session conflicts are SQL, so the zone list, spot map and session rules cannot
  drift apart and can be tested with a controlled clock. The API only maps results.
- **Concurrency:** confirmed that a check-then-insert in TypeScript is not enough; the plan uses a
  row lock on the spot plus partial unique indexes as the final guarantee, and a real-database
  test, because mocked unit tests cannot show a race.
- **Reserve and start are one step:** the UI has a single "Confirm Parking Spot" action, so a
  separate reservation state was dropped to keep the lifecycle small (ACTIVE → PAYMENT_PENDING → COMPLETED).
- **Operator release only for observations after the session started:** an older observation says
  nothing about the current car, so it must not end the session.
- **Zone totals from spot reports**, not from zone-wide counts, so the two views never disagree.
  Zone-count reports and their tests are kept but no longer used by the UI.
- **Stale/Unknown never Full:** a zone is FULL only if every spot has fresh information.

## Progress and revisions

| Step | Status |
|---|---|
| 1–3 | Done (see EVIDENCE.md, Phase A). |
| 3 Dec review | Found that the last frontend commit replaced the working zone-count operator form with a per-spot form disabled against the API, so the operator → driver workflow was broken in real mode; and that the frontend recomputed freshness with a 1-minute-later boundary than the DB. Both addressed by Phase B / step 8. |
| 4 | Done. 59 + 58 SQL checks pass; 10/10 planted bugs caught by mutation testing (EVIDENCE B7). Revised after Milin's website test (EVIDENCE B8): a finished session now counts as fresh "spot is free" information. Docker Hub 401 worked around with the AWS mirror of the same image. |
| 5 | Done: backend lint clean, unit tests pass (see EVIDENCE.md). |
| 6 | Done. 5/5 integration tests (incl. 20 simultaneous drivers), repeated 5 times. |
| 7 | Done (240 spots reported, 0 rejected). Added `seed:spots:watch` heartbeat after Milin's second website test (EVIDENCE B9). |
| 8 | Done: type-check, lint (0 errors), unit tests, build; live API run 35/35 and frontend-guard contract check 15/15. Manual browser testing by Milin found two problems (EVIDENCE B8, B9), fixed and retested. |
| 9 | Done. |
| 4 Dec fix | Several accounts in one browser (demo with many users) all became the last account that logged in, because the login cookie is shared by every tab. Login/signup now also return the token, which the frontend keeps per tab and the API prefers over the cookie (EVIDENCE B10). Milin retested with several accounts: they stay separate. |
| 4 Dec fee change | Decided by Milin after demo testing: the first 5 minutes are free (฿0), then ฿20 per started hour (5:01 → ฿20, 1:00:01 → ฿40, 2:00:01 → ฿60). Implemented as `database/05_demo_fee_free_minutes.sql` (new setting `demo_fee_free_minutes` = 5, replaces `demo_fee()`), its SQL test, the mock fee and the docs (EVIDENCE B11). |
| 4 Dec report log | Milin found that rejected reports vanished from "All": the simulated sensor heartbeat flooded the log. The operator report log now lists only reports typed in by operators; simulated reports still drive availability (EVIDENCE B12). |
| 4 Dec spot map | Decided by Milin after manual testing: on the spot map the driver's own held spot reads "Reserved" and a spot held by another driver reads "Occupied" (before: "Yours" / "Reserved"). With an open session, the home button opens the spot map at the driver's reserved spot instead of My Parking; there no other spot can be chosen (one session per driver) and a button leads to My Parking to stop and pay (EVIDENCE B13). |
| 4 Dec tab identity | Milin's B13 test showed a newly opened tab still followed the shared cookie (whoever logged in last). `GET /auth/me` now also returns the token, which the tab keeps, so every tab stays the account it opened with (EVIDENCE B14). |
| 3 Dec spot-report proposal | Pinyada proposed operator reports for individual spots instead of zone counts (`backend/GUIDE_SCOPE.md`, `0f98c0e`); the team agreed the expanded scope on 3 Dec and Milin implemented it (`09bd8d7`, `eeb8585`, `097a88f`) (EVIDENCE B22). |
| 4 Dec operator permissions | Pinyada added `GET /operator/spot-reports/permissions`; the operator form warns about a building the operator is not assigned to, while the server still enforces it (`4a4cb2c`, EVIDENCE B15). |
| 4 Dec repeated reports | Pinyada: reporting the status a spot already has asks for confirmation first; repeated reports stay allowed (`4a4cb2c`, EVIDENCE B16). |
| 8 Dec parked count | Pinyada: zone cards show parked cars out of capacity (e.g. 90/90 when full) instead of free spaces; stale counts are shown in gray as last-known data (`57745f7`, EVIDENCE B17). |
| 8 Dec polling display | Pinyada: zone cards stay visible during the 10 s background refresh instead of clearing (`57745f7`, EVIDENCE B18). |
| 8 Dec final checks | Every README test command rerun on the final code: SQL 31 + 59 + 64 + 26, backend 45, frontend 48, all pass (EVIDENCE "Final check summary"). |

Remaining work: none planned before submission. The checkpoint update, proxy user sessions, member
entries and final status are recorded in EVIDENCE.md; unfinished behaviour is listed in its Final status.
