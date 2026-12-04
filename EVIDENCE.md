# Development evidence

Records what we actually checked and decided for the MUIC Smart Parking Locator (Team T04).
Results marked **PENDING** have not been run yet; nothing below is a predicted result.

## Behaviour checks

Expected outcomes for Phase B were taken from `backend/GUIDE_SCOPE.md`, `frontend/WORKFLOW.md` and the
team's instructions of 3 Dec (e.g. "two drivers reserving the same spot at the same time: exactly one
wins"), and written into the test names before the tests were run. All database runs below used
PostgreSQL 16 in Docker (`muic-parking-db`, host port 5434) loaded from `database/01–04_*.sql` (from 4 Dec also `05_demo_fee_free_minutes.sql`).

### B1. Spot report validation (normal, rejected, boundary)

- Behaviour: only an active operator assigned to the zone (or an admin) can report a spot; future and
  out-of-order reports are rejected and kept for audit; rejected reports never change what drivers see.
- Expected outcome: assigned operator → `ACCEPTED`; driver, unassigned operator, deactivated operator,
  SYSTEM account outside its zone → `REJECTED_UNAUTHORISED`; admin → accepted in any zone; exactly
  2 min ahead → accepted, 2 min 1 s ahead → `REJECTED_FUTURE_TIMESTAMP`; older or same-time
  observation → `REJECTED_OUT_OF_ORDER` and the spot still shows the newer report; reports cannot be
  edited or deleted.
- Test: `database/tests/test_spots_sessions.sql` 03–10, 46; `database/tests/test_spots_edge_cases.sql`
  E01–E05, E24; `backend/tests/spotReports.test.ts`; live API checks (below).
- Actual result: **pass** (SQL, 7/7 unit tests, live API).

### B2. Freshness and Stale/Unknown never shown as Full (boundary, controlled clock)

- Expected outcome: a spot report exactly 10:00 old is fresh, 10:01 old is STALE; a never-reported
  spot is UNKNOWN; a zone is FULL only when every spot is fresh and none is free; no free spot plus
  some never-reported spots → UNKNOWN; plus some old spots → STALE; the threshold comes from
  `system_setting`; a fresh database starts UNKNOWN, not FULL. The frontend shows the server's status
  and "–" instead of a count for Stale/Unknown.
- Test: SQL 01–02, 11–20, E35–E36, E40, E45, E49; `backend/tests/zones.test.ts`;
  `frontend/src/services/freshness.test.ts`.
- Actual result: **pass**.
- Correction found on 3 Dec: the old frontend rule treated a report as stale only after 11 whole
  minutes (`floor(minutes) > 10`), while the DB says stale after 10:00. Between 10:00 and 11:00 the
  two disagreed. Fixed by using the DB status and aligning the fallback; rerun: tests pass.

### B3. One session per spot and per driver, including simultaneous requests (interaction)

- Expected outcome: a second driver cannot take a held spot (409 `SPOT_TAKEN`); a driver with an
  unfinished session cannot start another (409 `SESSION_EXISTS`); OCCUPIED, STALE, UNKNOWN and inactive
  spots cannot be chosen; the unique index blocks a second session even if the function is bypassed;
  **two drivers reserving the same spot at the same time → exactly one 201 and one 409, and exactly
  one open session in the database**; 20 drivers at once → 1 session, 19 × `SPOT_TAKEN`.
- Test: SQL 22–31, E26–E28, E37–E38; `backend/tests/sessions.test.ts`;
  `backend/tests/sessions.integration.test.ts` (real concurrent HTTP requests against a `parking_test` database).
- Actual result: **pass**. Integration test 5/5, repeated 5 times in a row with the same result.

### B4. Session lifecycle and operator release

- Expected outcome: an Occupied report does not end a session; an Available report observed _after_
  the session started closes it as `OPERATOR_RELEASED` with operator, time and report recorded; one
  observed _before_ or _exactly at_ the start does not; a rejected Available report (unauthorised or
  out-of-order) changes no session at all; Stop fixes the fee (1 h = ฿20, 1 h 1 s = ฿40, a stop time
  before the start is clamped to the start and costs ฿0 under the 4 Dec rule; see B11) and pressing Stop twice keeps the first stop time;
  operator release of a payment-pending session keeps the driver's fee; payment cannot be confirmed
  before Stop; driver confirmation records `DRIVER_SELF_CONFIRMED` and the declaration time; sessions
  cannot be deleted, restarted after Stop, or changed after completion; a spot keeps the history of
  consecutive sessions; the driver app returns to the zone list when an operator closed the session.
- Test: SQL 32–48, E06–E25, E30–E32; `backend/tests/sessions.test.ts`; integration tests 3–5;
  `frontend/src/stores/session.test.ts`; live API checks.
- Actual result: **pass**.

### B5. Demo data never releases a held spot

- Expected outcome: `simulate_spot_reports` (`npm run seed:spots`) gives free spots fresh simulated
  reports, skips spots held by a session, and its data goes stale after 10 minutes.
- Test: SQL 49–51, E46–E50; `npm run seed:spots` on the dev database.
- Actual result: **pass**; the script reported "ADT: 150 accepted, PHY: 90 accepted, 0 rejected".

### B6. Live API end-to-end run (real backend + seeded database)

- Steps (scripted HTTP calls as operator `wanchai.tho`, operator `somchai.boo` and two drivers):
  operator reports PHY A-07 Available → driver sees it → driver takes it → second driver 409 → same
  driver cannot take A-08 → only the holder sees "yours" → zone totals equal the map counts →
  Occupied report keeps the session → confirm before Stop 409 → Stop ฿20 → confirm → no session →
  A-07 now Occupied so 409 → operator Available releases a new session → rejected reports
  (wrong zone, 1 h old, 1 h ahead) change nothing → 422 for A-31 and for section L1 in Physics →
  403/401/404 access checks → report log filters.
- Actual result: **33/33 live checks pass** (35/35 after B8 added two checks).
- Contract check: every live response in this run (login, me, zones, zone detail, spot inventory,
  accepted and rejected spot reports, report log, all four session endpoints, error envelope) was
  validated with the frontend's own guards in `frontend/src/api/types.ts`: **15/15 pass**. This
  covers the responses tested, not every possible real response.
- Database audit after the run: 0 drivers or spots with more than one open session; 0 releases without
  an operator report; 0 releases by a report observed before the start, by a rejected report or by an
  Occupied report; 0 sessions started on a spot that was not Available; zone totals match the spot map.
- Manual browser testing by Milin Amornruttanadecha (3 Dec), with driver and operator accounts: first in
  mock mode, which revealed B8 and B9; after those fixes Milin switched the website to the real API
  (`VITE_USE_MOCK=false`), retested and found no further problems. The individual steps were not
  written down; a recorded walkthrough with a user/proxy is still planned (see User feedback).

### B7. Do the database tests actually catch mistakes? (mutation testing)

- Method: eleven deliberate bugs were planted one at a time in a copy of `04_spots_sessions.sql`, each
  loaded into a throwaway database, and both spot/session test files were run against it.

| Planted bug                                                   | Caught by |
| ------------------------------------------------------------- | --------- |
| Release also when observed exactly at the start (`<` → `<=`)  | E11b      |
| Zone FULL even when some spots were never reported            | 02, E40   |
| Same-time report accepted (`<=` → `<` in out-of-order check)  | 09        |
| Unique index on open sessions per spot removed                | 31        |
| Exactly 10:00 old counted as stale (`>` → `>=`)               | 11        |
| Stale/Unknown spots reservable                                | 24        |
| Occupied report releases the session                          | 32b, E09b |
| Rejected report releases the session                          | E07b      |
| Session no longer wins over a report                          | 27, E07b  |
| A finished session no longer counts as fresh information (B8) | 43b, E32  |
| Heartbeat also re-confirms spots held by a session (B9)       | E55       |

- Actual result: **11/11 caught**.
- Correction found while doing this: some checks combined "do X" and "nothing changed" in one SQL
  statement. One statement reads a single snapshot, so the "nothing changed" part could not see what X
  did — those checks (old 32, 37, E07, E09) would have passed even with a bug. Every such check was
  split into two statements (32a/b, 37a/b, E07a/b, E09a/b, …). The "rejected report releases the
  session" bug is only caught because of this fix.

### B8. Data is current right after every change (found by Milin testing the website, 3 Dec)

- Observation: as a driver, took a spot; as an operator, reported that spot Available. The driver
  app returned to the zone list (intended), but the zone showed **"Stale — Information is out of
  date"** instead of the current availability.
- Cause: (1) the website was running in mock mode (`VITE_USE_MOCK=true`), where the mock zone counts
  were saved once in browser storage with a fixed time, so after 10 minutes every zone turned Stale
  and reports/sessions never changed the counts; (2) in the database, a spot freed by a finished
  session fell back to its last operator report, which could be older than 10 minutes, so a spot the
  driver had just left showed as stale.
- Expected outcome (written before the fix): right after a session ends — driver payment or operator
  release — the spot is fresh Available and the zone total includes it; every report changes the
  zone total at once; data still goes stale when nothing new happens for 10 minutes.
- Fix: `spot_inventory` now treats the moment a session finished as the newest information for that
  spot (free at that moment); the mock API derives zones from spots exactly like the database and its
  unreported spots follow an always-current simulated baseline; screens also refresh immediately on
  window focus and (mock mode) when another tab changes the data.
- Tests: SQL 43b–43f, E32, E32b; `frontend/src/mock/api.flow.test.ts` (the exact scenario, payment,
  report counts, 10-minute ageing); live API checks "after the driver pays, A-07 is available
  immediately" and "zone list right after payment is current, not STALE"; mutation M10.
- Actual result: **pass** (SQL 31 + 59 + 58; frontend 27; backend 40; live 35/35; contract 15/15;
  mutation 10/10).
- **4 Dec verification rerun (no application-code changes):** The frontend B8 regression test
  (`cd frontend; npm test -- src/mock/api.flow.test.ts`) passed 4/4. The full
  `database/tests/test_spots_sessions.sql` (59 checks) and `database/tests/test_spots_edge_cases.sql`
  (64 checks) both reported `ALL TESTS PASSED` against a temporary database initialized from
  `database/01_schema.sql` through `database/04_spots_sessions.sql`.
- Real-API B8 scenario on that isolated database: an operator submitted PHY A-07 as Available with
  an observation time 9 min 59 sec before submission; a driver started a session, waited 3 seconds,
  stopped it and confirmed the demo payment. The API then returned A-07 as `available`; the PHY zone
  returned `LIMITED`, `available: 1`, `stale: 0`, `unknown: 89`. This verifies the spot remains
  available and the zone is not STALE after completion, even after the preceding report ages past
  the 10-minute threshold.
- Environment issue: the existing Docker `parking` database volume was older than the current SQL
  files; the first test attempt against it failed with `type "spot_report_status" does not exist`.
  No B8 assertion ran against that stale schema. To avoid changing or wiping existing data, the
  verification used a separate temporary database and role, both removed after the run; the
  container was stopped. The existing `parking` database was left untouched.

### B9. Spots used in earlier tests must not show "Old data" (found by Milin, 3 Dec)

- Observation: Physics A-02 and A-03, used earlier by two driver accounts, showed "Old data" while
  every other spot looked current (mock mode).
- Cause: untouched mock spots followed an always-current simulated baseline, but spots touched by a
  session or report kept their original time and turned stale after 10 minutes — two kinds of spots
  aged differently. With the real backend, all `seed:spots` data likewise turned stale 10 minutes
  after seeding, so any test longer than 10 minutes showed "Old data" everywhere.
- Expected outcome (written before the fix): every spot is equally current while the simulated feed
  runs; its state never changes because of the feed; spots held by a session are never touched;
  spots with no information stay Unknown; without the feed, data still turns Stale after 10 minutes.
- Fix: `refresh_spot_reports()` + `npm run seed:spots:watch` (simulated sensor heartbeat every 60 s
  for the real backend); in mock mode the same simulated feed keeps every spot's latest state current.
- Tests: SQL E51–E56; `frontend/src/mock/api.flow.test.ts` (A-02 and A-03 used by two accounts, then
  45 minutes later: available, not stale); 13-second watch run against the Docker database (two
  heartbeats, 240 accepted each, 0 rejected, both zones AVAILABLE, 0 stale); mutation M11 (heartbeat
  touching a held spot).
- Actual result: **pass** (SQL 31 + 59 + 64; frontend 27; backend 40; mutation 11/11).
- Note: the Docker database had been recreated during testing, which also removed `parking_test`;
  the integration test failed with "database parking_test does not exist" until it was recreated
  (`docker exec muic-parking-db createdb -U parking_admin parking_test`), then 40/40 passed.

### B10. Different accounts in one browser stay separate (found by Milin in multi-user demo testing, 4 Dec)

- Observation (Milin's report): "when we demo and use many accounts (like I login with many users
  simulating when many people using the website/app) and when one user chooses a parking lot the
  other also links to the same account and same parking lot." With several accounts logged in in
  different tabs of one browser (real API), choosing a spot as one driver made the other tabs show
  the same account and the same parking session.
- Cause: the API identified the user from the `parkly_session` cookie first. A browser keeps one
  cookie for all tabs, so each login replaced it and every tab acted as the last account that logged
  in. Login/signup did not return `token`, so the per-tab `sessionStorage` token was never used.
  Mock mode was not affected (its login is already per tab).
- Expected outcome (written before the fix): a request carrying a Bearer token is identified by that
  token even when the cookie belongs to another user; a request without a Bearer token still works
  with the cookie; login and signup return a `token` for the same user as the cookie; session routes
  keep acting only on the caller's own session.
- Fix: `auth.controller.ts` returns `token` from login/signup; `authenticate.ts` prefers the Bearer
  header over the cookie. The frontend already stored `token` per tab (`services/auth.ts`,
  `api/client.ts`), so no frontend code changed. Contract and backend README updated.
- Tests: `backend/tests/auth.test.ts` (token returned by login and signup; Bearer for user 7 with a
  cookie for user 8 → user 7, user 8 never loaded; cookie alone → user 8). Mutation: putting the
  cookie first again makes the new test fail.
- Actual result: backend lint, 36 unit tests and build **pass**; mutation caught. Manual retest by
  Milin (4 Dec) after the fix, logged in with several accounts at once: each account kept its own
  user data, and one driver choosing a spot no longer gave that spot or session to the other
  accounts — **pass**. The individual steps were not written down.

### B11. First 5 minutes free, then ฿20 per started hour (Milin, 4 Dec)

- Observation (Milin): a session stopped before 5 minutes had passed already cost ฿20; it should be ฿0.
- Decision (Milin, 4 Dec): the first 5 minutes are free; from 5 min 1 s the driver pays ฿20 per
  started hour, counted from the start of the session. The old rule was "฿20 per started hour,
  minimum one hour".
- Expected outcome (written before the change): 0 s, 4:59 and exactly 5:00 → ฿0; 5:01 → ฿20; exactly
  1:00:00 → ฿20; 1:00:01 → ฿40; 2:00:00 → ฿40; 2:00:01 → ฿60; 2:30:00 → ฿60; a stop time before the
  start is clamped to the start → ฿0; the free minutes and the hourly price come from `system_setting`;
  a ฿0 session still goes through Stop → confirm like any other; an operator release within 5 minutes
  records ฿0; the mock fee gives the same amounts.
- Change: `database/05_demo_fee_free_minutes.sql` adds the setting `demo_fee_free_minutes` = 5 and
  replaces `demo_fee()` (same signature, so `stop_session()` and the operator-release trigger use it
  unchanged); the mock fee in `frontend/src/mock/api.ts` follows the same rule.
- Test: new `database/tests/test_demo_fee.sql` (F01–F25b, 26 checks); `frontend/src/mock/fee.test.ts`
  (10 tests, same boundaries). Old checks that asserted the one-hour minimum were updated: 34 (release
  after 2½ min → ฿0), 45 (0 s → ฿0), E17 (stop before start → ฿0). The integration test now loads 05.
- Actual result (4 Dec, clean throwaway database with 01–05): SQL 31 + 59 + 64 + 26 **pass**; the new
  test failed before 05 was loaded (F01), as expected. Mutation: free limit `<=` → `<` caught by F03;
  free minutes cost ฿20 caught by F01; `ceil` → `floor` caught by F04 — **3/3 caught**. Backend lint,
  36 unit tests, build and integration 5/5 **pass**; frontend type-check, 37 tests, build **pass**,
  lint 0 errors (525 warnings, unchanged).
- Note: 05 was also applied to the dev database `parking`. There, `test_spots_edge_cases.sql` stops
  at E46 (seed:spots coverage), which passes on a clean database. This looks like leftover dev data
  rather than the fee change, but it has not been investigated.
- E46 investigation (expected before the check): on a clean database the suite should pass; with an
  existing open session on a seeded spot, the demo generator should skip that held spot, so E46's
  fixed expectation of 250 accepted reports may fail even when the generator behaves correctly.
- E46 investigation result (4 Dec): on a disposable database initialized from 01–05, the edge-case
  suite passed. After creating an active session on ADT L1-001, the same suite failed at E46 as
  expected; the session was still open afterward. The temporary database was removed. This
  reproduces one way the fixed-count test can fail on a populated database, but does not establish
  why the earlier dev-database run failed. Run this suite against a clean, isolated database.
- Manual check in the browser by Milin (4 Dec) around the 5-minute mark (Stop within 5 minutes
  shows ฿0, after 5 minutes ฿20): **pass**.

### B12. Rejected reports stay in the "All" report log (found by Milin, 4 Dec)
- Observation (Milin): in the operator report log, a rejected report appeared under "All" for a
  moment, then disappeared from "All" and was only visible under "Rejected".
- Cause: the log lists the newest 10 reports, and it also included the simulated sensor reports.
  `npm run seed:spots:watch` adds about 240 accepted simulated reports every 60 s, so an operator's
  report was pushed off page 1 of "All" within a minute. The screen shows a new report at the top
  straight after submitting, which is why it appeared briefly. "Rejected" still showed it because the
  simulated reports are all accepted.
- Expected outcome (written before the fix): the report log (All/Accepted/Rejected, and its total)
  lists only reports typed in by operators (`source = OPERATOR_MANUAL`), never simulated sensor
  reports; after an operator's rejected report and a full simulated heartbeat, "All" still shows the
  rejected report first; the visibility rule (own reports plus assigned zones, admin all) is unchanged;
  simulated reports still count for availability exactly as before.
- Fix: `backend/src/repositories/spotReports.repository.ts` lists only `source = 'OPERATOR_MANUAL'`
  (rows and total). No database rule changed; availability still uses every accepted report.
- Test: new case in `backend/tests/sessions.integration.test.ts` (real database): operator Wanchai
  submits a report 1 h in the future (rejected), then a full simulated heartbeat is inserted; "All"
  page 1 starts with the rejected report, `total` equals the operator-typed reports he can see, and
  "Rejected" also lists it first.
- Actual result (4 Dec): integration 6/6 **pass**; backend lint, 36 unit tests and build **pass**.
  Mutation: removing the filter makes the new test fail (`total` 245 instead of 7) — caught.
- Manual check in the browser by Milin (4 Dec): rejected reports now stay under "All" as well as
  "Rejected"; the report log works properly — **pass**. The individual steps were not written down.

### B13. "Reserved" only for the driver's own spot; home button shows the reserved spot (Milin, 4 Dec)
- Observation (Milin): napat took a spot; logged in as Milin, the spot map showed napat's spot as
  "Reserved", but other drivers should see "Occupied", and only napat should see "Reserved". Also,
  with a session open, "View my parking session" on the home screen opened My Parking, but it should
  open the spot map showing the reserved spot, with no new spot selectable (one spot per driver).
- Cause: the spot map labelled a spot held by someone else "Reserved" and the driver's own "Yours".
  The API was already correct: it only tells the holder `heldByYou`, never who else holds a spot.
- Expected outcome (written before the change): own held spot → "Reserved" (purple); a spot held by
  another driver → "Occupied", looking exactly like an Occupied report, so nothing reveals that it is
  a session; with an active session, the home button opens the spot map in the session's zone,
  section and page so the "Reserved" spot is visible; no spot can be selected there and Confirm is
  replaced by "Go to My Parking"; with payment pending the home button still opens Payment; without a
  session nothing changes. Server rules unchanged (`SESSION_EXISTS` still blocks a second session).
- Change (frontend only): `spotStatusText()` and `getSpotPageForId()` in
  `frontend/src/services/spotLayout.ts`; `frontend/src/views/Screens.vue` uses them, makes the map
  view-only while a session is open (`canChooseSpot`), adds the notice, the "Reserved by you" legend
  and the "Go to My Parking" button, and the spot map now also polls the session. WORKFLOW.md and
  CONTRACT.md updated. No backend or database change.
- Test: `frontend/src/services/spotLayout.test.ts` (Reserved for the holder, Occupied for others,
  other statuses unchanged; page of A-01, A-10, A-11, A-30, L2-014).
- Actual result (4 Dec): frontend type-check, 39 tests, build **pass**; lint 0 errors (529 warnings,
  formatting style; 525 before). Mutation: showing "Reserved" to other drivers again makes the new
  test fail — caught. The screen behaviour itself (view-only map, buttons, opening at the right page)
  has no automated test.
- Manual check in the browser with two driver accounts (Milin, 4 Dec): **failed** — both tabs showed
  the same reserved spot and one showed "An operator confirmed your car has left". Cause and fix in
  B14 (a tab without its own token followed the shared cookie); the B13 change itself was not the cause.
  Retest after B14 by Milin (4 Dec): "right now the reserve and occupied works perfectly" — **pass**.
  The individual steps were not written down.

### B14. A newly opened tab must not follow whoever logged in last (found by Milin, 4 Dec)
- Observation (Milin, while testing B13 with two accounts): both tabs showed the same reserved
  spot although only one account had chosen it, and the other tab then showed "An operator
  confirmed your car has left. Your parking session is closed."
- Cause: B10 only covered tabs where the login happened, because only login/signup returned the
  per-tab token. A tab opened afterwards (new tab or typed address) has no token, so the app asked
  `GET /auth/me` with the shared cookie, which belongs to whoever logged in last, and kept using the
  cookie for every request. When another tab logged in, that tab silently became the other account:
  it showed that account's reserved spot, and when the account it showed lost its session, the app
  took this for an operator release and showed the message.
- Expected outcome (written before the fix): `GET /auth/me` also returns a `token` for the same user;
  a tab that restores its login from the cookie keeps that token, so from then on it stays the same
  account even after other tabs log in as someone else; a tab that already has a token is
  unchanged; logout and 401 still clear the tab's token; no response reveals another user.
- Fix: `auth.controller.ts` `me` also returns `token`; `apiAdapter.restoreSession()` reads it and
  `services/auth.ts` `getCurrentUser()` saves it for the tab. CONTRACT.md updated (`GET /auth/me`).
- Test: `backend/tests/auth.test.ts` (cookie-only `/auth/me` returns a token for that user; with the
  cookie later belonging to another user, that token still gives the first user);
  `frontend/src/services/auth.test.ts` (a new tab saves the restored token; mock mode leaves the token
  alone; logout clears it).
- Actual result (4 Dec): backend lint, 37 unit tests, build **pass**; frontend type-check, 42 tests,
  build **pass**, lint 0 errors. Mutation: `me` without the token → backend test fails; not saving it
  → frontend test fails — both caught. Live check against the running backend: login as napat; a
  cookie-only `/auth/me` returned a token; after wanchai logged in with the same cookie, the cookie
  alone gave wanchai but the kept token still gave napat — **pass**.
- Manual retest in the browser with two driver accounts by Milin (4 Dec): the accounts stayed
  separate and "the reserve and occupied works perfectly" — **pass**. The individual steps were not
  written down.

### Cross-zone map with an unfinished session (4 Dec)

- Observation: with a Physics session open, selecting Adithayathon on the zone screen still offered
  only the reserved-spot shortcut, which returned to the Physics map. Reproduced through the real
  API using a disposable database.
- Expected outcome (written before the change and tests): an unfinished session allows a driver to
  open the selected zone's map without selecting or reserving another spot. The reserved-spot and
  payment shortcuts remain available, and a driver without a session can still select a spot.
- Checks (4 Dec): frontend type-check and `git diff --check` passed; the reservation screen tests
  passed (5/5), the full frontend suite passed (47/47), and the production build passed.
- Real-API browser check: in a disposable database with fresh simulated reports, Napat reserved PHY
  A-01, selected Adithayathon and opened its view-only map. Section and page navigation worked;
  available spots were disabled, and the reserved-spot shortcut returned to PHY A-01. With payment
  pending, the selected map remained view-only and its payment shortcut opened Payment. After
  self-confirming the demo payment, a spot could be selected again. The database had one completed
  test session; the temporary database was removed. No transfer was verified.

### Session and map edge-case walkthrough (4 Dec)

- Setup: real API and frontend against a disposable database initialized from 01–05, with all spots
  initially reported available by the simulated feed. The development database was not changed.
- **Map reload — issue found:** Napat reserved PHY B-12 and opened it through **View my reserved
  spot**. The map showed B-12 as Reserved on section B, group 2. Reloading `/spots` instead showed
  Adithayathon L1, although the notice still identified the PHY reservation. The reservation was
  not lost; the selected map location was. Expected: a reload should not silently switch car parks.
- **Another driver — pass:** Arisa saw Napat's B-12 as Occupied and disabled, while nearby free
  spots remained selectable.
- **Operator release — pass:** Wanchai reported B-12 Available; the report was accepted and closed
  Napat's session. When Napat's map regained focus, the app returned to the zone screen with the
  session-closed notice. Arisa's map then showed B-12 available.
- **Availability changes before confirmation — pass:** Arisa selected B-12 without confirming;
  Wanchai then reported it Occupied. On returning to Arisa's map the selection cleared, B-12 was
  disabled, and Confirm was disabled.
- A database inspection using a nonexistent `spot_id` column failed; a corrected status count
  showed one completed test session. The temporary database was removed.
- Reload fix expected outcome (before implementation and tests): refreshing a map retains its car
  park, section and group, whether it shows the reserved spot or another zone. No selected spot or
  session is restored from browser storage; current availability and sessions still come from the
  API. Invalid saved map locations must not produce an invalid page.
- Reload fix verification (4 Dec): frontend type-check passed; focused screen tests passed (9/9);
  the full frontend suite passed (51/51); build passed; lint reported 0 errors and 535 warnings;
  `git diff --check` passed. In a disposable real-API database, Napat reserved PHY B-12: refreshing
  its map kept section B, group 2 and the Reserved label. With the session still open, refreshing
  the view-only Adithayathon L3, group 2 map kept that location and disabled its spots. The temporary
  database was removed.

### Real-API demo-data browser walkthrough (4 Dec)

- Purpose and expected outcome: verify the actual website against the backend and PostgreSQL, not
  mock mode; zone totals should equal the available spots shown by the section maps, an operator
  report should update the driver's view, and completing a session should release its spot.
- Setup: created a disposable database and loaded `database/01_schema.sql` through
  `database/04_spots_sessions.sql`; ran `npm run seed:demo` and `npm run seed:spots:watch` (default
  simulated occupancy share: 60%). Started the backend and frontend together with
  `VITE_USE_MOCK=false`, `VITE_API_BASE_URL=http://localhost:8000/api`, and the simulated heartbeat
  at 60-second intervals. The existing `parking` database was not used or changed.
- Initial seed: 150 ADT and 90 PHY spot reports accepted, 0 rejected. Database totals were ADT
  57/150 available and PHY 28/90 available, with no stale or unknown spots. In the website, section
  counts matched those totals: ADT L1/L2/L3 = 21/18/18; PHY A/B/C = 10/9/9.
- Workflow: the PHY operator reported A-07 Available; the report log showed Accepted. After driver
  login, PHY increased from 28 to 29 available and row A increased from 10 to 11, with A-07 shown
  as available. The driver selected A-07, started a session, stopped, and confirmed the demo
  payment. The success screen showed the spot released; back on the zone list PHY remained 29/90,
  and the map still showed A-07 available. The database confirmed A-07 `AVAILABLE`, the session
  `COMPLETED` as `DRIVER_SELF_CONFIRMED`, and the zone had 0 stale / 0 unknown spots.
- Actual result: **pass for this seeded run**; the website, API, and database stayed in sync through
  report → session → completion. Counts are run-specific because the simulated seed randomizes
  occupancy around the configured share; this run does not prove a fixed per-spot layout across
  reseeds.
- Run note: opening the frontend at `http://127.0.0.1:3000` caused a CORS error because the backend
  was configured for `http://localhost:3000`. Using the documented `http://localhost:3000` origin
  worked; no application change was needed. The disposable database/role and all three services
  were removed/stopped after the walkthrough.

### User manual real-API check (4 Dec)

- Setup: the user recreated the local Docker database, confirmed PostgreSQL accepted connections
  and that `parking.spot_report_status` existed, then started the backend, frontend
  (`VITE_USE_MOCK=false`), and `seed:spots:watch`. Initial spot seeding returned ADT 150 accepted
  and PHY 90 accepted, with 0 rejected.
- Expected: a driver completing a session releases the spot; a future-dated report is rejected;
  an accepted Occupied report appears as Occupied on the driver's map.
- The user took PHY A-07 and confirmed the demo payment; on returning, it was not occupied, as
  expected after release. An operator's A-07 Occupied report with a future observation time was
  rejected as `REJECTED_FUTURE_TIMESTAMP`. Retrying with the observation time blank was accepted,
  and the user confirmed A-07 appeared Occupied on the driver map. The rejection's effect on
  stored or driver-visible data was not separately checked during this manual run.
- Real-API confirmation: browser developer tools showed `GET http://localhost:8000/api/zones/2/spots`
  returning `200 OK`. The user queried `spot_inventory(now())` in PostgreSQL and got
  `PHY | A-07 | OCCUPIED`, matching the driver view. These checks show that this flow used the
  backend and database, not frontend mock mode; the underlying parking data remains simulated.

### Post-pull checks and manual walkthrough (4 Dec)

- Scope: Aleksei and Copilot checked commit `a035b22` after the pull. The frontend used the real API
  (`VITE_USE_MOCK=false`); all availability was simulated and payment was self-confirmed, not verified.
- Automated checks: backend `npm run lint`, `npm test` and `npm run build` passed (37 unit tests;
  6 integration tests skipped in the first run). A separate `npm run test:integration` against a
  disposable `_test` database passed 6/6. Frontend `npm run type-check`, `npm test` and
  `npm run build` passed (42 tests); `npm run lint` passed with 0 errors and 529 warnings.
  All four SQL test files reported `ALL TESTS PASSED` against a clean disposable database loaded
  with `database/01_schema.sql` through `database/05_demo_fee_free_minutes.sql`.
- Isolated browser check: two mock drivers logged in in separate tabs. One held PHY A-01 and the
  other saw it as Occupied; after the first stopped and self-confirmed a 37-second session, the
  receipt showed ฿0 and the other map showed A-01 available. A PHY operator then reported A-01
  Occupied; the report was accepted and the other driver's map updated to Occupied. Temporary
  databases and test servers were removed or stopped after the run.
- Local environment issue and correction: the existing `parking` database had not loaded migration
  05 and `demo_fee` returned ฿20 for one minute. Aleksei applied 05 without wiping the database;
  subsequent queries returned ฿0 for one minute and ฿20 for 5 minutes 1 second. The initial local
  spot data was stale because the simulated feed was not running; after starting the feed, both
  zones showed fresh availability.
- Manual real-API check by Aleksei: a PHY A-01 session lasting 5 seconds ended with a ฿0 demo
  receipt and A-01 was selectable again. Operator Wanchai's A-01 Occupied report was accepted and
  the driver's map showed Occupied. A later A-02 session for Arisa showed **Reserved** to its holder;
  Aleksei reported that the other driver saw **Occupied**. The holder's home button opened the
  reserved spot map. A 2-minute-43-second session ended with a ฿0 demo receipt. The two-account
  check used separate browser windows; it was not a retest of the new-tab cookie restoration case.
- Rejected report check: Wanchai, assigned to PHY, reported ADT L1-001 Occupied. The report was
  rejected as unauthorised and appeared under both All and Rejected. A separate database query
  before and after the report showed L1-001 remained AVAILABLE. After more than one heartbeat
  interval, the rejected report remained visible under All.

### Reservation-screen test follow-up (4 Dec)

- Expected before the tests: with an active session, the home button opens the held spot's zone,
  section and page; the holder sees Reserved, another held spot appears Occupied, available spots
  cannot be selected, and Go to My Parking leads to the session. With payment pending, the home
  button opens payment. With no session, selecting an available spot still works.
- Component tests in `frontend/src/views/Screens.test.ts` use a jsdom environment and mocked store
  loads, not a live API. All three pass: the reserved spot's section and page are shown, selection is
  disabled while a session is open, payment-pending goes to payment, and an available spot remains
  selectable without a session. Removing the active-session selection guard made the first test
  fail; restoring it made all three pass.
- Dependency audit after installing the test environment: `npm audit` reported 4 development
  dependency advisories (3 moderate, 1 critical); `npm audit --omit=dev` reported none. The critical
  advisory concerns `cross-spawn` on Windows. The existing lockfile already contained the same
  `cross-spawn` and `minimatch` versions; exploitability was not independently assessed, and
  dependency remediation remains a separate follow-up.

### Check summary (3 Dec, after Phase B)

| Check                                       | Command                                               | Result                                                                     |
| ------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------- |
| Zone-count rules                            | `database/tests/test_data_rules.sql`                  | 31 PASS                                                                    |
| Spot/session rules                          | `database/tests/test_spots_sessions.sql`              | 59 PASS                                                                    |
| Spot/session edge cases                     | `database/tests/test_spots_edge_cases.sql`            | 64 PASS                                                                    |
| Mutation testing of `04_spots_sessions.sql` | 11 planted bugs                                       | 11 caught                                                                  |
| Backend type-check                          | `cd backend && npm run lint`                          | pass                                                                       |
| Backend tests (unit + real-DB integration)  | `cd backend && npm test` with `TEST_DATABASE_URL` set | 40 passed (35 unit + 5 integration)                                        |
| Integration repeated                        | `npm run test:integration` × 5                        | 5/5 runs pass                                                              |
| Live API end-to-end                         | scripted HTTP run (B6, B8)                            | 35/35 pass                                                                 |
| Frontend ⇄ API contract                     | live responses through frontend guards                | 15/15 pass                                                                 |
| Frontend type-check / tests / build         | `npm run type-check`, `npm test`, `npm run build`     | pass; 27 tests                                                             |
| Frontend lint                               | `npm run lint`                                        | 0 errors, 525 warnings (template formatting style; 506 before this change) |

Environment note: Docker Hub refused to download `postgres:16` on the dev PC (401 Unauthorized from
Docker Desktop's sign-in). The identical official image was pulled from the AWS public mirror
(`public.ecr.aws/docker/library/postgres:16`) and tagged `postgres:16`; `docker-compose.yml` is unchanged.

### Phase A checks (zone-count prototype, before 3 Dec)

| Check                                    | Result                                                                                                                                                                                                           |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `database/tests/test_data_rules.sql`     | 31 checks pass (count below 0 / above capacity, 1 → 0 spaces, late older report, same-time report, 10:00 fresh vs 10:01 stale, threshold from settings, authorisation, future time, append-only, recommendation) |
| Backend `lint`, `build`, `test`          | pass; 14 of 14 tests                                                                                                                                                                                             |
| Frontend `type-check`, `build`, `test`   | pass; 9 of 9 tests                                                                                                                                                                                               |
| Live API smoke test vs seeded PostgreSQL | login, me, logout, signup, PATCH, zones, accepted and rejected reports, history filters, 401/403/409                                                                                                             |
| Role scoping                             | ADMIN 122 reports vs. ADT operator 78; PHY operator sees only zone 2; SYSTEM account login 401                                                                                                                   |
| Browser run, real mode                   | operator login → submit → report log with accepted and rejected rows; driver signup → zones → zone detail → profile saved after reload; driver redirected from `/operator/*`                                     |

## Review decisions

### 3 Dec review of the whole repository (Claude Code, checked by the team)

- **Operator → driver workflow broken in real-API mode.** Commit `0f98c0e` replaced the zone-count
  operator form with a per-spot form whose submit button is disabled when `VITE_USE_MOCK=false`, so
  operators could not submit anything to the API. Decision: implement per-spot reports end to end
  (Phase B) rather than restore the old form.
- **Scope conflict** between `GUIDE_SCOPE.md`/`WORKFLOW.md` (sessions, payment) and README/AGENTS/PLAN
  ("out of scope"). Decision (team, 3 Dec): implement the guide's scope with rules in the database;
  all documents updated to match.
- **Freshness boundary mismatch** between frontend and DB (see B2). Decision: the frontend displays the
  database status.
- **Mock session store bug:** the old browser-only session store never set its owner, so sessions were
  not saved and could leak between accounts in one tab. Replaced by the API-backed store.
- **Recommendation message missing:** the zone detail showed nothing when no alternative existed.
  Now shows "No reliable alternative is known", and suggests another zone only when it is fresh and has space.

### Problems faced while developing and testing (3 Dec, Milin Amornruttanadecha)

| Problem                                                         | What happened                                                                                                                                       | How it was solved                                                                                                                                      |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Main workflow broken in real-API mode                           | The per-spot operator form could not submit to the API, so operators could not update anything                                                      | Implemented per-spot reports and sessions end to end (Phase B)                                                                                         |
| Docker could not download PostgreSQL                            | `docker compose up` failed: Docker Hub "401 Unauthorized" (Docker Desktop sign-in)                                                                  | Pulled the same official image from the AWS public mirror and tagged it `postgres:16`; `docker-compose.yml` unchanged; workaround documented in README |
| Port clash with the PC's own PostgreSQL 12                      | Port 5432 is taken by a local PostgreSQL 12, so a backend using `localhost:5432` talks to the wrong database                                        | Project DB runs in Docker on 5434; Milin changed `backend/.env.example` to use port 5434                                                               |
| Website tested in mock mode by mistake                          | `frontend/.env` had `VITE_USE_MOCK=true` (the old default), so the website did not use the backend or database                                      | Milin made the real API the default in `frontend/.env.example` (`VITE_USE_MOCK=false`); docs updated                                                   |
| Zone showed "Stale" right after a spot was released             | See B8                                                                                                                                              | Finished sessions count as fresh information; mock follows the DB rules                                                                                |
| Used spots showed "Old data"                                    | See B9                                                                                                                                              | Simulated sensor heartbeat (`npm run seed:spots:watch`)                                                                                                |
| Some SQL tests could never fail                                 | See B7                                                                                                                                              | Split into two statements; mutation testing                                                                                                            |
| Several demo accounts became the same user (4 Dec)              | Logged in with many accounts to simulate many people; one driver choosing a spot made the other accounts show the same account and the same session | See B10: login returns a per-tab token that the API prefers over the shared cookie; Milin retested with several accounts and they stay separate        |
| Integration test failed: "database parking_test does not exist" | The Docker database had been recreated (`down -v`), which also deletes `parking_test`                                                               | Recreated it with `createdb`; documented in backend README                                                                                             |

### Phase B design decisions

- **E1. Rules in SQL** (`04_spots_sessions.sql`), same reason as D4 below; the API maps DB error codes
  PS001–PS007 to HTTP. Evidence: `backend/src/routes/sessions/sessions.service.ts`.
- **E2. Concurrency guaranteed by the database:** row lock on the spot in `start_session` and in the
  report trigger, plus partial unique indexes. A TypeScript check-then-insert could let two requests
  through. Evidence: SQL check 31, integration test.
- **E3. Reserve = start** (one confirmation creates an ACTIVE session), matching the single UI action.
- **E4. Operator release only for observations after the session started.**
- **E5. Zone totals from spot reports**; FULL only with fresh data for every spot.
- **E6. Observation time defaults to the moment of submission:** the UI omits `observedAt` unless the
  operator enters a time, and the server stamps it. The old form pre-filled the page-load time, which
  became wrong (and could be rejected as out-of-order) if the page was left open.
- **E7. Payment wording:** "Session complete — you confirmed the demo payment", never "payment
  successful"; the DB column is `payment_declared_at`.
- **E8. Parking-session state is authoritative on the server:** a reload, another device, or an
  operator release is reflected by reading the API. Authentication tokens are stored per tab outside
  mock mode (B10 and B14).

### Phase A decisions (backend, kept from the earlier record)

- **D1.** Three tiers: browser → API → PostgreSQL; the frontend never touches the DB.
- **D2.** Follow the README backend file plan (routes/controller/service, repositories, schemas, middleware).
- **D3.** Express + TypeScript; `zod`, `pg`, `argon2`, `jsonwebtoken`, `vitest` + `supertest`.
- **D4.** Business rules stay in the database; the API inserts and reads back `status`/`rejection_reason`.
- **D5.** Rejected reports return HTTP 201 with `verdict: "Rejected"` (stored audit row, valid outcome).
- **D6.** JWT in an HttpOnly `parkly_session` cookie (sameSite=lax, 8 h); Bearer also accepted.
- **D7.** argon2 hashing; seed placeholder hashes never validate; `npm run seed:demo` sets dev passwords.
- **D8.** Uniform 401 `INVALID_CREDENTIALS` to avoid account enumeration.
- **D9.** Users re-loaded from the DB on every request, so deactivation/role changes apply at once.
- **D10.** The SYSTEM gateway account cannot log in.
- **D11.** Roles: `DRIVER` → `driver`; `OPERATOR`/`ADMIN`/`SYSTEM` → `operator`.
- **D12.** Parameterised queries; zod validation; one error envelope `{error:{code,message,fields?}}`.
- **Contract gaps G1–G7:** numeric `available` with `observedAt: null` for Unknown; source always
  `manual` for operator input; signup creates a `DRIVER`/`STUDENT` with optional vehicle (`Unknown`
  province/make/colour); history = own + assigned zones (ADMIN all); `PATCH /auth/me` for name and
  vehicle; optional `observedAt`; string ids. Open items for team confirmation: G3 (signup defaults),
  G4 (operator history scope), and G5 (profile fields). See `frontend/OPEN_QUESTIONS.md` for the
  history and profile questions.
- **Environment:** DB on host port 5434 on the dev PC (5432/5433 taken by local PostgreSQL);
  `docker-compose.yml` reads `${DB_PORT:-5432}`.

## Member contributions

_Each member writes their own entry. These are intentionally left for the members to complete._

### Milin Amornruttanadecha

- My technical contribution:
  - **Database (Phase A):** designed the `parking` schema, the report-validation trigger, the
    freshness/status function with a controlled clock (`zone_availability(p_now)`), the
    recommendation rule, the deterministic simulated seed (2 zones, 240 spots, 36 users) and the 31
    SQL tests that cover the instructor's checks; set up `docker-compose.yml`.
  - **Repository review (3 Dec):** ran every check and found that the operator → driver workflow was
    broken in real-API mode, that the documents contradicted each other about scope, and that the
    frontend and database disagreed on when data becomes stale.
  - **Per-spot reports and sessions (3 Dec), implemented with Claude Code from my specification:**
    `database/04_spots_sessions.sql` (append-only spot reports validated by a trigger, parking
    sessions with partial unique indexes, `spot_inventory`, `zone_spot_availability`, session
    functions, operator release, demo data generator); three SQL test files (154 checks); the six
    backend endpoints, the error mapping and `npm run seed:spots`; the real-database concurrency
    test; the frontend operator form, spot map, session, payment and receipt screens with 10 s
    polling; and the README/AGENTS/PLAN/EVIDENCE/CONTRACT updates.
  - **Configuration:** made the real API the default for the frontend (`frontend/.env.example`:
    `VITE_USE_MOCK=false`) and pointed `backend/.env.example` at the Docker database on port 5434.
  - **Manual testing:** tested the website as driver and operator; found the "Stale after release"
    (B8) and "Old data on used spots" (B9) problems, then retested after the fixes. On 4 Dec tested
    a multi-user demo with several accounts logged in at once and found that they all became the
    same user and shared one parking session (B10); retested after the fix and the accounts stay separate.
  - **Testing:** ran the database tests, mutation testing of the SQL rules (11/11 planted bugs caught),
    the integration test five times, a 33-step live API run, a frontend ⇄ API contract check and a
    database audit (B1–B7 above).
- References: `database/01_schema.sql`, `02_rules.sql`, `03_seed.sql`, `04_spots_sessions.sql`,
  `database/tests/*.sql`, `docker-compose.yml`; `backend/src/repositories/{zones,spotReports,sessions}.repository.ts`,
  `backend/src/routes/{zones,operatorReports,sessions}/`, `backend/tests/{zones,spotReports,sessions,sessions.integration}.test.ts`;
  `frontend/src/services/{apiAdapter,freshness,sessions}.ts`, `frontend/src/stores/{parking,session}.ts`,
  `frontend/src/views/Screens.vue`; commit `46617cb` (initial database) and the commits on branch
  `backend-spot-sessions`.
- What I inspected: I tested the website myself and found that after an operator released my
  driver's spot, the zone list showed "Stale" instead of current data; this led to the fix in B8
  (a finished session counts as fresh information; the mock follows the database rules). A second
  test showed spots I had used (A-02, A-03) as "Old data" while others looked current, which led to
  the simulated sensor heartbeat in B9.
  I also inspected the AI-written SQL tests. Mutation testing showed that four checks of the form
  "do X and check that nothing changed" ran in a single statement and could not see the effect of X,
  so they would pass even if the rule was broken (for example, a rejected report releasing a
  session). I had them split into separate statements and confirmed that the planted bug is now
  caught (B7).
- My decision and reason:
  - **Keep every rule in the database**, including session conflicts, so the zone list, the spot map
    and the API can never disagree, and so the rules can be tested with a controlled clock.
  - **An operator "Available" report ends a session only if it was observed after the session started**,
    because an older observation says nothing about the car that is parked there now.
  - **Zone totals are derived from spot reports, and a zone is FULL only if every spot is fresh**, so
    missing or old data is never shown as Full (instructor feedback: Unknown/Stale must differ from Full).
  - **Require a real-database concurrency test**, because tests with mocked repositories cannot show
    a race between two drivers.
  - **Run the project database in Docker on port 5434**, not on the PC's own PostgreSQL 12, so
    everyone tests against the same PostgreSQL 16 setup.
- Supporting evidence: B3 (exactly one winner out of 2 and out of 20 simultaneous drivers, repeated
  5×); B4 checks 37a/b, E11a/b, E12a/b (release boundary); B2 checks 17, 20, E40, E45; B7
  (11/11 planted bugs caught); database audit in B6; B8 and B9 (problems I found in the website and
  their regression tests); "Problems faced" table.

### Aleksei Petukhov
- My technical contribution:
  - Built the initial Express/TypeScript backend for authentication, zone availability, and
    operator zone-count reports: signup/login/logout/profile routes, `GET /zones`, and
    `POST/GET /operator/reports`.
  - Added the backend wiring and supporting middleware, PostgreSQL repositories, Zod schemas,
    and unit tests for authentication, zones, and reports.
- References: commit `5b73306` (`backend: add auth, zones and operator report API`);
  `backend/src/app.ts`; `backend/src/routes/{auth,zones,operatorReports}/`;
  `backend/src/repositories/{auth,reports,zones}.repository.ts`;
  `backend/tests/{auth,reports,zones}.test.ts`.
- What I inspected: I followed the request flow from routes through controllers and services to
  parameterized repository queries, and checked that authentication/role handling and API
  responses matched the intended frontend contract.
- My decision and reason: I implemented the team's decision to keep report validation and
  availability rules in PostgreSQL, with the API returning the database's result instead of
  duplicating those business rules in TypeScript. This keeps the driver-facing status consistent
  with the stored report and preserves rejected reports for the operator audit log.
- Supporting evidence: Phase A checks record backend lint, build and tests passing (14/14), plus
  a live API smoke test covering authentication, zones, accepted/rejected reports, history filters,
  and access/error responses. The backend unit tests are in
  `backend/tests/{auth,reports,zones}.test.ts`.

### Pinyada Suthisopha-aphorn

- My technical contribution: _to fill in_
- References: _commits / files_
- What I inspected: _to fill in_
- My decision and reason: _to fill in_
- Supporting evidence: _to fill in_

## AI use

- Tools used: Claude Code (Claude Opus 5.5) on 3 Dec; Copilot in VS Code on 4 Dec; _other tools used
  earlier: to fill in_.
- How they helped (3 Dec): reviewed the whole repository and ran all available checks; found the
  broken operator → driver path, the scope conflict and the freshness boundary mismatch; following
  the team's written specification, drafted `database/04_spots_sessions.sql`, its SQL tests, the
  spot-report and session endpoints with unit and integration tests, the frontend wiring, and these
  document updates; ran the database, integration, mutation, live API and contract checks (B1–B7).
  The team chose the scope, the database-first design, the release rule and the concurrency test.
  Milin Amornruttanadecha tested the website by hand and reported the problems fixed in B8 and B9.
- Where AI output was corrected: the first SQL tests contained checks that could not fail (single
  statement, single snapshot); found by mutation testing and fixed (B7). A false claim in an early
  PLAN.md draft (that the AI had proposed service-layer checks) was removed.

## User feedback

**PENDING.** Planned: a student driver (or a classmate as a clearly identified proxy) is shown three
simulated situations (fresh availability, a stale zone, an unknown zone) and asked which car park
they would drive to, then completes "take a spot and finish the session". Record: user role, task,
one concrete observation, and the change it led to (or why none).

- User role: _to fill in_
- Task attempted: _to fill in_
- Observation: _to fill in_
- Response: _to fill in_

## Checkpoint update

_To fill in from the checkpoint submission of 26 Nov._

## Final status

_Draft — update before the 6 Dec submission._

- What works: per-spot operator reports with DB validation (B1); driver zone list and spot map from
  spot reports with 10 s polling, Stale/Unknown never shown as Full (B2); parking sessions with
  conflict-safe reservation (B3), Stop, demo fee and self-confirmed demo payment, operator release
  (B4); demo data kept fresh by a simulated sensor (B5, B9); data current right after every change
  (B8); several accounts logged in at once stay separate (B10); verified end to end through the live
  API (B6), by mutation testing (B7) and by manual browser testing (Milin, 3 and 4 Dec).
- Not yet done: a recorded user/proxy walkthrough (User feedback), Pinyada's member entry, the
  checkpoint update.
- What user feedback revealed: _pending_.
- What we would improve next: _to fill in_ (e.g. push updates instead of polling, login rate limiting).
