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
  before the start is clamped to the minimum fee; fee rule changed on 4 Dec, see B11) and pressing Stop twice keeps the first stop time;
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
- Contract check: every live response (login, me, zones, zone detail, spot inventory, accepted and
  rejected spot reports, report log, all four session endpoints, error envelope) was validated with the
  frontend's own guards in `frontend/src/api/types.ts`: **15/15 pass**, so the frontend will not reject
  any real response as invalid.
- Database audit after the run: 0 drivers or spots with more than one open session; 0 releases without
  an operator report; 0 releases by a report observed before the start, by a rejected report or by an
  Occupied report; 0 sessions started on a spot that was not Available; zone totals match the spot map.
- Manual browser testing by Milin Amornruttanadecha (3 Dec), with driver and operator accounts: first in
  mock mode, which revealed B8 and B9; after those fixes Milin switched the website to the real API
  (`VITE_USE_MOCK=false`), retested and found no further problems. The individual steps were not
  written down; a recorded walkthrough with a user/proxy is still planned (see User feedback).

### B7. Do the tests actually catch mistakes? Checking the AI's work (mutation testing; Milin, 3–4 Dec)

- Why this check: most of the Phase B code and tests were written by Claude Code from my
  specification. A passing test only means something if it would **fail** when the rule is broken,
  so I did not accept the AI's tests or its "all tests pass" reports at face value. Before
  implementation I wrote these constraints into `AGENTS.md` (commit `43766e1`) so the AI had to
  follow them, and I checked its work against them:
  - business rules (validation, freshness, Full/Stale/Unknown, session conflicts) live only in the
    database and must not be re-implemented in TypeScript;
  - the expected outcome of a check is written in EVIDENCE.md **before** the test code is generated;
  - in SQL tests, an action and the check of its effect must be two statements, never one;
  - every new rule is mutation-tested: plant a bug, confirm that a test fails;
  - results are reported honestly, including checks that could not be run; data is never claimed to
    be real and a payment is never claimed to be verified.
- Method: deliberate bugs were planted one at a time in a copy of `04_spots_sessions.sql`; each copy
  was loaded into a throwaway database and both spot/session test files were run against it. The
  first nine bugs were planted on 3 Dec; two more were added after the B8 and B9 fixes. The runs were
  carried out by Claude Code following the rule above; I reviewed each result and which check caught
  the bug.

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
- **AI test error found by this check:** some of the AI-written checks combined "do X" and "check that
  nothing changed" in one SQL statement. One statement reads a single snapshot of the database, so
  the "nothing changed" part could not see what X did — those checks (old 32, 37, E07, E09) passed
  even when the rule was broken. In the first run the planted "rejected report releases the session"
  bug went **unnoticed**. Every such check was split into two statements (32a/b, 37a/b, E07a/b,
  E09a/b, …), and the same bug is now caught by E07b. Without this check the test suite would have
  reported success for a broken rule.
- **The same rule for every later fix (4 Dec):** each fix from my browser testing also got a planted
  bug before I accepted it.

| Fix | Planted bug | Result |
|---|---|---|
| B10 per-tab accounts | read the cookie before the Bearer token again | new `auth.test.ts` case fails — caught |
| B11 demo fee | free limit `<=` → `<`; free minutes cost ฿20; `ceil` → `floor` | F03, F01, F04 fail — 3/3 caught |
| B12 report log | remove the operator-only filter | integration test fails (`total` 245 instead of 7) — caught |
| B13 Reserved label | show "Reserved" to other drivers again | `spotLayout.test.ts` fails — caught |
| B14 new tab identity | `/auth/me` without the token; frontend not saving it | backend and frontend tests fail — 2/2 caught |

- **Problems in AI-written code that only my rechecking found** (the automated tests passed in every
  case, so these would have gone unnoticed if I had trusted them):

| What the AI had produced | How I found it | Result |
|---|---|---|
| SQL checks that could never fail (one snapshot) | mutation testing (above) | split into two statements; bug now caught |
| Frontend called data stale after 11 whole minutes, database after 10:00 | comparing frontend and database rules in the 3 Dec review | frontend shows the server status (B2) |
| A spot freed by a finished session showed "Stale" | my browser test as driver + operator | finished session counts as fresh information (B8) |
| The B9 sensor heartbeat (an AI fix) flooded the report log, so rejected reports vanished from "All" | my browser test as operator | log lists only operator reports (B12) |
| The B10 per-tab fix was incomplete: newly opened tabs still followed the shared cookie | my two-account retest of B13 **failed** | `/auth/me` returns the token (B14); retest passed |

- Interpretation: the automated tests are trustworthy for the rules listed above because each one has
  been shown to fail when its rule is broken. Mutation testing only covers the bugs we thought of, so
  it does not prove the absence of other bugs, and the screen behaviour in B13 (view-only map,
  buttons) has no automated test.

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

### B15. Operator sees zone-permission guidance in the report form (Pinyada, 4 Dec)

- Observation: an operator could select a building outside their assignment and only discover the
  permission problem after submitting, even though the backend correctly rejected the report.
- Change: added `GET /operator/spot-reports/permissions` to provide active reportable zone IDs to the
  frontend (assigned zones for operators; all active zones for admins). The form warns when the
  selected building is not assigned and shows the server's rejection if the operator submits anyway.
  The existing backend authorization remains authoritative.
- Test: `frontend/src/views/Screens.test.ts` checks the warning, disabled submit when there are no
  assignments, and the rejected result when an unassigned building is submitted;
  `backend/tests/spotReports.test.ts` checks operator and admin permission responses.
- Actual result: tests are included in commit `4a4cb2c` (`frontend: add operator permission and
duplicate report flows`). This is a permission-feedback UX check; it does not repeat B1's
  database/API authorization-rule checks.

### B16. Confirm repeated reports of the same spot status (Pinyada, 4 Dec)

- Observation: the operator could submit the same status already shown for a spot without any
  indication that it was a repeated report.
- Decision: keep repeated reports allowed, since an operator may intentionally re-confirm a status,
  but ask for confirmation first and identify the spot and current status.
- Test: `frontend/src/views/Screens.test.ts` checks that cancelling prevents submission, confirming
  allows it, and changing to a different status does not show the confirmation.
- Actual result: frontend tests were added in commit `4a4cb2c`; the confirmation is a UX safeguard,
  not a new backend rule.

### B17. Show parked cars, not free spaces, in the zone summary (Pinyada, 8 Dec)

- Observation: the zone summary used `available/capacity` (so a full Physics lot appeared as
  `0/90`), while the intended display is cars parked / total spaces (`90/90` when full and `0/90`
  when empty).
- Change: the zones API now includes `parked`, counting spots whose latest known report is
  `OCCUPIED` (including stale occupied reports) plus spots held by active sessions. Unreported spots
  are not guessed to be occupied. The frontend shows the count in muted gray when the zone is
  Stale/Unknown and labels it as last-known data; availability and reservation logic still use the
  existing server status and `available` values. Mock mode and the API/workflow docs were aligned.
- Tests: `frontend/src/services/freshness.test.ts` covers 0/90, 50/90 and 90/90, including a stale
  last-known count; `frontend/src/views/Screens.test.ts` checks the zone list/detail display and gray
  stale count; `backend/tests/zones.test.ts` checks the API DTO. The parked-count SQL was also run
  against the configured database.
- Actual result (8 Dec): frontend test suite **48/48 pass** (rerun 8 Dec, see Final check summary); backend suite, including integration
  tests, **45/45 pass**; frontend type-check/build and backend type-check/build **pass**. The direct
  database query returned ADT 89/150 and Physics 90/90 at the time checked. This is a last-known
  simulated count, not a claim about real parking occupancy.

### B18. Keep the zone screen visible during 10-second polling (Pinyada, 8 Dec)

- Observation: while trying the site, the zones view appeared to clear/reload on the 10-second
  refresh. The existing poll is intentional, but the loading state hid already-loaded cards on
  every poll.
- Change: only show the initial loading state when there is no cached zone data. Keep loaded cards
  visible during background refreshes; if refresh fails, retain the last data and show a small
  warning instead of replacing the screen with an error state.
- Test: `frontend/src/stores/parking.test.ts` verifies cached zones remain visible while a refresh is
  pending or fails; `frontend/src/views/Screens.test.ts` continues to cover the zone screen.
- Actual result (8 Dec): full frontend suite **48/48 pass** (rerun 8 Dec, see Final check summary), including the polling regression tests;
  frontend type-check and production build **pass**. The running site and API health endpoints
  returned HTTP 200 and `{"status":"ok"}` after the changes. No separate post-fix user study was
  conducted.

### B19. Match the spot map layout and labels to the seeded buildings (Pinyada, 3 Dec)

- Requirement: the parking map needed stable, recognizable spot IDs that match the project's
  building layout instead of treating every zone as one generic list.
- Change: added the frontend layout helper for Adithayathon (L1–L3, 50 spots per floor at the
  150-space capacity) and Physics (A–C, 30 spots per section), with three-digit L-level codes
  (`L1-001`) and two-digit Physics codes (`A-01`). The map groups ten spots per page and places
  five on each side of the center lane.
- Test: `frontend/src/services/spotLayout.test.ts` checks section sizes, first/last spot codes,
  and pillar numbering across groups. These are display/layout rules; they do not represent
  physical sensor data or independently validate live occupancy.
- Actual result: the 3 Dec frontend suite in the check summary passed with **27 tests**.

### B20. Preserve optional context on an operator spot report (Pinyada, 4 Dec)

- Requirement: an operator needed a way to explain the context behind a spot-status report, and
  that context should remain visible alongside the report in the log.
- Change: added an optional, 500-character note to the report form and report-history display.
  In mock mode it is returned with the report; in API mode the frontend keeps the note in this
  browser because the API contract does not persist notes. It is therefore not shared with other
  browsers or stored by the backend.
- Test: `frontend/src/mock/api.flow.test.ts` checks trimming the note and retaining it in mock
  report history. The feature was added in commit `2653e53`.
- Actual result: the test was part of the 4 Dec frontend suite, recorded as **42 tests passed**.

### B21. Do not assign mock operator access from the email text alone (Pinyada, 2 Dec)

- Problem in the mock login behavior: an email containing the word "operator" could be treated as
  an operator account, even without being the configured demo operator.
- Change: mock mode now grants the operator role only to the configured demo email with its
  matching password; other valid demo logins are drivers. Email matching is case-insensitive,
  whitespace is trimmed, and an empty password is rejected.
- Test: `frontend/src/mock/api.test.ts` checks the configured credentials, wrong password,
  ordinary driver email, case normalization, and missing password.
- Actual result: these tests were included in the 3 Dec frontend suite, recorded as **27 tests
  passed**.

### B22. Replace ambiguous zone-count operator reports with spot-specific reports (Pinyada proposal; team decision, 3 Dec)

- Problem: at the checkpoint, the website accepted 250 available spaces even though the two zones
  had 240 spaces in total. Also, a zone-level number such as 5 did not tell drivers which individual
  spaces were available.
- Proposal and decision: Pinyada proposed replacing the count-based operator workflow with reports
  for individual spots, so each availability update identifies a specific existing space. The other
  group members had no objection; the team agreed to the expanded spot/session scope on 3 Dec.
- Implementation (from the git history): Milin implemented the spot reports, sessions and their
  rules with Claude Code — database `09bd8d7`, backend `eeb8585`, frontend connection to the API
  `097a88f` (3 Dec; see B1–B7). Pinyada wrote the proposal (`backend/GUIDE_SCOPE.md`, `0f98c0e`) and
  the building-specific spot IDs and map layout (`frontend/src/services/spotLayout.ts`, B19). Zone
  totals are derived from individual spot reports, and operators report a spot by its ID.
- Evidence: `database/04_spots_sessions.sql`, `backend/src/routes/operatorReports/spotReports.*`,
  `frontend/src/services/spotLayout.ts`, and commits `09bd8d7`, `eeb8585` and `097a88f`.

### Manual walkthrough of the main workflow (Milin, 8 Dec)

- Behaviour checked: the full driver/operator workflow in the browser against the real API and
  database (`VITE_USE_MOCK=false`), using the seeded test accounts.
- Expected outcome: an operator's accepted report becomes visible to drivers; a driver can hold one
  spot, which other drivers see as Occupied; stopping within the first 5 minutes costs ฿0 (B11); after
  the payment is confirmed the spot is free again.
- Steps and what I saw:
  1. Operator prasert reports Physics A-07 Available → accepted.
  2. Driver napat opens Physics on the spot map → A-07 shows Available.
  3. Napat takes A-07 → the session appears in My Parking.
  4. A second driver views A-07 → shows Occupied.
  5. Napat presses Stop after 2 minutes → fee shown: ฿0.
  6. Napat confirms the payment → session complete with a ฿0 fee.
  7. A-07 on the map afterwards → shows Available.
- Actual result: **pass**; every step showed the expected result.

### Final check summary (8 Dec)

Every check in the README "Test" section was run on 8 Dec on the code at commit `d5d4122` (`main`).
The SQL tests ran in a fresh throwaway database loaded from `database/01–05_*.sql` (removed
afterwards), so old development data could not affect them; the integration test rebuilds its own
`parking_test` database from the same files.

| Check | Command | Result |
|---|---|---|
| Zone-count rules | `database/tests/test_data_rules.sql` | 31 checks, ALL TESTS PASSED |
| Spot/session rules | `database/tests/test_spots_sessions.sql` | 59 checks, ALL TESTS PASSED |
| Spot/session edge cases | `database/tests/test_spots_edge_cases.sql` | 64 checks, ALL TESTS PASSED |
| Demo fee | `database/tests/test_demo_fee.sql` | 26 checks, ALL TESTS PASSED |
| Backend type-check | `cd backend && npm run lint` | pass |
| Backend unit + integration | `npm test` with `TEST_DATABASE_URL` set to `parking_test` | 45 passed (39 unit + 6 integration) |
| Backend build | `npm run build` | pass |
| Frontend type-check | `cd frontend && npm run type-check` | pass |
| Frontend tests | `npm test` | 48 passed (12 files) |
| Frontend lint | `npm run lint` | 0 errors, 497 warnings (formatting style) |
| Frontend build | `npm run build` | pass |

Correction: B17, B18 and the 8 Dec follow-up checks had recorded the frontend suite as 62 tests. The
committed code has 48 frontend tests, and all 48 pass; the records below now say 48.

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

### Pinyada follow-up checks (8 Dec)

| Check                                                 | Result                                                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Operator permission/repeated-status UX (B15–B16)      | Covered by frontend screen tests and backend permission endpoint tests in commit `4a4cb2c` |
| Parked-count display and stale last-known count (B17) | Frontend tests pass; backend zone DTO tests pass; database query returns the new count     |
| Background zone refresh (B18)                         | Cached zones stay visible while refresh is pending or fails; regression tests pass         |
| Frontend full suite, type-check, build                | 48 tests pass; type-check and build pass                                                   |
| Backend full suite, type-check, build                 | 45 tests pass, including 6 integration tests; type-check and build pass                    |
| Live process health after refresh fix                 | Frontend HTTP 200; backend health endpoint `{"status":"ok"}`                               |

### Phase A checks (zone-count prototype, before 3 Dec)

| Check                                    | Result                                                                                                                                                                                                           |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `database/tests/test_data_rules.sql`     | 31 checks pass (count below 0 / above capacity, 1 → 0 spaces, late older report, same-time report, 10:00 fresh vs 10:01 stale, threshold from settings, authorisation, future time, append-only, recommendation) |
| Backend `lint`, `build`, `test`          | pass; 14 of 14 tests                                                                                                                                                                                             |
| Frontend `type-check`, `build`, `test`   | pass; 9 of 9 tests                                                                                                                                                                                               |
| Live API smoke test vs seeded PostgreSQL | login, me, logout, signup, PATCH, zones, accepted and rejected reports, history filters, 401/403/409                                                                                                             |
| Role scoping                             | ADMIN 122 reports vs. ADT operator 78; PHY operator sees only zone 2; SYSTEM account login 401                                                                                                                   |
| Browser run, real mode                   | operator login → submit → report log with accepted and rejected rows; driver signup → zones → zone detail → profile saved after reload; driver redirected from `/operator/*`                                     |

Phase A is the earlier zone-count prototype, before the team expanded the workflow to per-spot
reports and parking sessions in Phase B. These are historical baseline checks, not a separate phase
that still needs to be run again. The plan documents Phase A and Phase B; it does not define a
Phase C.

## Review decisions

### 3 Dec review of the whole repository (Claude Code, checked by the team)

- **Operator → driver workflow broken in real-API mode.** Commit `0f98c0e` replaced the zone-count
  operator form with a per-spot form whose submit button is disabled when `VITE_USE_MOCK=false`, so
  operators could not submit anything to the API. Decision: implement per-spot reports end to end
  (Phase B) rather than restore the old form.
- **Scope conflict** between `GUIDE_SCOPE.md`/`WORKFLOW.md` (sessions, payment) and README/AGENTS/PLAN
  ("out of scope"). Decision (team, 3 Dec): implement the guide's scope with rules in the database;
  all documents updated to match.
- Pinyada's 3 Dec `GUIDE_SCOPE.md` was an initial proposal, not a record that the final scope was
  decided by Pinyada alone. It spelled out the per-spot driver/operator workflow, seeded-building
  spot labels, and demo-only boundaries (no sensors or real payment verification); the team
  reviewed the conflict and agreed the expanded session/payment workflow together.
- **Freshness boundary mismatch** between frontend and DB (see B2). Decision: the frontend displays the
  database status.
- **Mock session store bug:** the old browser-only session store never set its owner, so sessions were
  not saved and could leak between accounts in one tab. Replaced by the API-backed store.
- **Recommendation message missing:** the zone detail showed nothing when no alternative existed.
  Now shows "No reliable alternative is known", and suggests another zone only when it is fresh and has space.

### Problems faced while developing and testing (3–4 Dec, Milin Amornruttanadecha)

| Problem                                                                      | What happened                                                                                                                                       | How it was solved                                                                                                                                      |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Main workflow broken in real-API mode                                        | The per-spot operator form could not submit to the API, so operators could not update anything                                                      | Implemented per-spot reports and sessions end to end (Phase B)                                                                                         |
| Docker could not download PostgreSQL                                         | `docker compose up` failed: Docker Hub "401 Unauthorized" (Docker Desktop sign-in)                                                                  | Pulled the same official image from the AWS public mirror and tagged it `postgres:16`; `docker-compose.yml` unchanged; workaround documented in README |
| Port clash with the PC's own PostgreSQL 12                                   | Port 5432 is taken by a local PostgreSQL 12, so a backend using `localhost:5432` talks to the wrong database                                        | Project DB runs in Docker on 5434; Milin changed `backend/.env.example` to use port 5434                                                               |
| Website tested in mock mode by mistake                                       | `frontend/.env` had `VITE_USE_MOCK=true` (the old default), so the website did not use the backend or database                                      | Milin made the real API the default in `frontend/.env.example` (`VITE_USE_MOCK=false`); docs updated                                                   |
| Zone showed "Stale" right after a spot was released                          | See B8                                                                                                                                              | Finished sessions count as fresh information; mock follows the DB rules                                                                                |
| Used spots showed "Old data"                                                 | See B9                                                                                                                                              | Simulated sensor heartbeat (`npm run seed:spots:watch`)                                                                                                |
| Some SQL tests could never fail                                              | See B7                                                                                                                                              | Split into two statements; mutation testing                                                                                                            |
| Several demo accounts became the same user (4 Dec)                           | Logged in with many accounts to simulate many people; one driver choosing a spot made the other accounts show the same account and the same session | See B10: login returns a per-tab token that the API prefers over the shared cookie; Milin retested with several accounts and they stay separate        |
| Integration test failed: "database parking_test does not exist"              | The Docker database had been recreated (`down -v`), which also deletes `parking_test`                                                               | Recreated it with `createdb`; documented in backend README                                                                                             |
| B11: ฿20 charged before 5 minutes (4 Dec)                                    | The old rule charged a minimum of one hour                                                                                                          | See B11: first 5 min free, then ฿20 per started hour; Milin retested at the 5-minute mark                                                              |
| B12: rejected report vanished from "All" (4 Dec)                             | The simulated sensor added ~240 reports a minute and pushed it off page 1                                                                           | See B12: the log lists only operator-typed reports; Milin retested                                                                                     |
| B13: other drivers saw "Reserved"; home button opened the wrong page (4 Dec) | Wrong label mapping and navigation in the spot map                                                                                                  | See B13: Reserved only for the holder, Occupied for others; map view-only with a session                                                               |
| B14: two accounts linked again in new tabs (4 Dec)                           | A tab opened after login had no token and followed the shared cookie                                                                                | See B14: `GET /auth/me` returns the token; Milin retested with two accounts: pass                                                                      |
| Docker Desktop not running on demo day (4 Dec)                               | Backend and seed script failed with `ECONNREFUSED` on port 5434                                                                                     | Started Docker Desktop, then `docker compose up -d`; no code change                                                                                    |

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
- **E8. Session state only on the server:** no browser storage outside mock mode, so a reload, another
  device, or an operator release is always reflected.

### 4 Dec operator-report UX decisions (Pinyada)

- **Show permission guidance before submission:** use the authenticated user's reportable-zone list
  to warn about an unassigned building, while keeping server-side authorization authoritative.
- **Do not silently block intentional repeated reports:** ask the operator to confirm when the
  selected spot already has the chosen status; allow the report if they confirm because it can be an
  intentional re-observation.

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
  vehicle; optional `observedAt`; string ids. Open items: G3–G5 still to be confirmed by the team.
- **Environment:** DB on host port 5434 on the dev PC (5432/5433 taken by local PostgreSQL);
  `docker-compose.yml` reads `${DB_PORT:-5432}`.

### 8 Dec frontend UX decisions (Pinyada)

- **Parked count instead of available count:** the zone summary communicates the number of cars
  reported parked out of capacity. Keep last-known Occupied reports visible in gray when data is
  Stale/Unknown, rather than hiding them or presenting them as current; never infer parked cars for
  spots that have no report.
- **Polling without a visual reset:** retain the current zone cards while polling in the background.
  Polling remains in place for cross-user updates, but a refresh should not make the screen look as
  if it navigated or reloaded.
- These are presentation and interaction decisions only. They do not change the database's
  freshness, Full/Stale/Unknown, or reservation rules documented in B1–B14.

## Member contributions

Member contributions and supporting evidence:

### Milin Amornruttanadecha

#### My work items and problems evidenced in the project

| #   | Date             | Type                                       | Problem or task                                                                                                                                                                                                           | What I did / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --- | ---------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 25 Nov – 4 Dec   | Repository and team integration            | The team needed a shared repository and a consistent project structure so everyone could work on the same codebase.                                                                                                       | Created the shared GitHub repository (`milinisworking/muic-smart-parking`) and the initial project structure. I opened and merged my own pull requests #2–#6, #13 and #14, and resolved a merge conflict between `main` and my fee branch on 4 Dec (`826b7bc`), making sure both sets of changes were kept.                                                                                                                                                                                                                    |
| 2   | 25 Nov (Phase A) | Database development                       | The project needed a database to store parking information, validate operator reports and calculate whether parking information was still reliable.                                                                       | Designed the initial `parking` database schema, report-validation trigger, freshness and availability functions, recommendation rule and simulated test data. I also created 31 SQL checks based on instructor feedback and configured `docker-compose.yml`. See commit `46617cb`.                                                                                                                                                                                                                               |
| 3   | 3 Dec            | Repository review and workflow planning    | The existing operator-to-driver workflow was not working properly when the website used the real backend API. There were also conflicting project documents describing which features were included in the project.       | Reviewed the repository using Claude Code and ran the existing checks. I found that the operator form could not submit reports in real-API mode, the project documents disagreed about the required scope, and the frontend and database used different rules for stale information. I proposed implementing the complete spot-report and parking-session workflow instead of returning to the old zone-count form. The team agreed on the expanded scope.                                                       |
| 4   | 3 Dec            | Database, backend and frontend development | The original workflow mainly showed the number of available spaces. It did not provide the complete process for drivers to choose a specific parking spot, start a parking session and finish parking.                    | Prepared the technical requirements and used Claude Code to implement the expanded workflow. This included database rules for individual parking spots and sessions, backend API endpoints, and connecting the frontend screens to the real API. The implementation is documented in commits `09bd8d7`, `eeb8585` and `097a88f`.                                                                                                                                                                                 |
| 5   | 3–4 Dec          | Browser testing and bug fixing             | During testing with driver and operator accounts, I found several problems that were not covered by the original tests, including incorrect parking status, accounts sharing the same session and incorrect parking fees. | Tested the website myself and reported the problems. I then used Claude Code to implement the fixes and retested them. These included B8–B14: refreshing parking availability after a session ends, keeping simulated spot information current, separating accounts using per-tab authentication tokens, correcting the fee calculation, fixing the operator report log, and correcting Reserved/Occupied labels and navigation.                                                                                 |
| 6   | 4 Dec            | Parking fee rule                           | The original fee calculation charged ฿20 even when a driver parked for less than five minutes. This was not the intended behaviour.                                                                                       | Decided to make the first five minutes free, followed by ฿20 for each started hour. Updated the database fee function and the frontend mock calculation to use the same rule. Added 26 SQL checks and 10 frontend fee tests to verify the calculation, including the exact five-minute and hourly boundaries. See B11 and commit `fc8ec43`.                                                                                                                                                                      |
| 7   | 3–4 Dec          | Testing and verification                   | Passing tests alone did not always prove that the database rules were working correctly. Some tests could pass even when an actual bug was present.                                                                       | Checked the SQL tests with mutation testing, run with Claude Code: incorrect rules were deliberately planted to see whether the tests could detect them. I found that some tests were checking both an action and its expected result in the same SQL statement, so they could not properly detect changes made by that action. These checks were split into separate statements and the tests were rerun. The final mutation checks caught all 11 planted database bugs and all 3 planted fee-calculation bugs. |
| 8   | 3 Dec            | Environment and integration                | The development computer already had PostgreSQL 12 using port 5432, and Docker Hub initially refused to download the PostgreSQL image. This made it difficult to run the project using the intended database setup.       | Set up the project database using PostgreSQL 16 in Docker on port 5434 to avoid conflicting with the computer's existing database. When Docker Hub returned a 401 Unauthorized error, I downloaded the same official image from the AWS public mirror instead. I also updated `backend/.env.example` to use the correct port.                                                                                                                                                                                    |
| 9 | 3–4 Dec | Documentation and API contract | Every change to the API or the rules had to reach the frontend owner and the AI assistant, or the frontend and backend would drift apart. | Wrote `database/README.md` (how the database rules work and how to run the tests) and the project rules in `AGENTS.md` (rules stay in the database, reports are append-only, never claim real data or verified payments). Updated `frontend/CONTRACT.md` in the same commit as every API change (`bdda682`, `fc8ec43`, `cb079c5`, `7841201`), so the frontend always had the current request and response shapes. |
| 10 | 4 and 8 Dec | Manual walkthrough and proxy user feedback | The workflow needed a written manual check and feedback from someone outside the team. | Ran a 7-step manual walkthrough of the whole workflow against the real API (operator report → driver takes spot → other driver sees Occupied → Stop at 2 min, ฿0 → confirm → spot Available again): pass. Ran a proxy session with my brother as a driver; he finished the task and noticed the free first 5 minutes. See "Manual walkthrough of the main workflow" and User feedback. |

#### My technical contribution

- **Repository setup and team integration:**
  - Created the shared GitHub repository (`milinisworking/muic-smart-parking`) and the initial project structure.
  - Opened and merged pull requests #2, #3, #4, #5, #6, #13 and #14 for my own branches, bringing my database, backend, frontend and documentation work into `main`.
  - Resolved the merge conflict between `main` and my fee branch on 4 Dec (`826b7bc`), making sure that the changes from both sides were preserved.

- **Database development (Phase A):**
  - Designed the initial `parking` database schema and the rules used to validate parking reports.
  - Created a database trigger to check incoming reports, including operator permissions, report timestamps and whether a report was older than the previous report.
  - Implemented the freshness and availability function `zone_availability(p_now)`, which uses a controlled time value to calculate whether parking information is still fresh or has become stale.
  - Added the recommendation rule for suggesting another parking zone when the current zone does not have reliable available spaces.
  - Created deterministic simulated data containing 2 zones, 240 parking spots and 36 users, so the team could test the system using consistent data.
  - Wrote 31 SQL checks based on the instructor's feedback and configured `docker-compose.yml` for the project database.
  - Main reference: commit `46617cb`.

- **Repository review and expansion of the parking workflow (3 Dec):**

  I reviewed the whole repository using Claude Code and ran the existing checks to understand how the different parts of the project worked together. During this review, I found that the operator-to-driver workflow was broken when the website used the real API. The operator form could not submit reports to the backend, meaning operators could not actually update parking information.

  I also found that some project documents described different feature scopes, and that the frontend and database did not agree on exactly when parking information should become stale.

  Instead of restoring the old zone-count form, I proposed continuing with the expanded workflow. With only zone-level counts, drivers could see how many spaces were available but could not select an individual parking spot or manage a parking session. The team agreed to implement the full spot and session workflow on 3 Dec.

- **Per-spot reports and parking sessions (3 Dec):**

  I prepared the technical requirements and used Claude Code to implement the expanded workflow across the database, backend and frontend.
  - **Database (`09bd8d7`):** Implemented `database/04_spots_sessions.sql`, which introduced individual spot reports and parking sessions. Reports are append-only, meaning they cannot be edited or deleted after submission. A database trigger validates incoming reports before accepting them. I also implemented row locks and partial unique indexes to prevent multiple drivers from reserving the same spot or one driver from starting multiple active sessions.

    Other database components included `spot_inventory`, `zone_spot_availability`, and the functions for starting, stopping and confirming payment for a session. The database also handles operator releases, simulated parking data and the sensor heartbeat.

    Added two SQL test files: `test_spots_sessions.sql` (59 checks) and `test_spots_edge_cases.sql` (64 checks).

  - **Backend (`eeb8585`):** Added the API endpoints for the parking spot map, operator spot reports and the four parking-session operations. The backend also converts database error codes PS001–PS007 into appropriate HTTP responses, including 403, 404 and 409 errors. These responses allow the frontend to understand why an operation was rejected.

    Added the `npm run seed:spots` and `npm run seed:spots:watch` commands for generating and refreshing simulated parking information. I also added unit tests and a real-database integration test to check what happens when 2 or 20 drivers try to reserve the same spot at the same time.

  - **Frontend integration (`097a88f`):** Connected the operator spot-report form, parking spot map, session screens, payment screen and receipt screen to the real backend API. The frontend checks for updated information every 10 seconds and refreshes immediately when the browser window becomes active again.

    I also made the observation time default to the moment the operator submits the report, instead of using the time when the page was first opened. This prevents an old timestamp from being submitted if the operator leaves the form open for a long time. Another small improvement was adding the message "No reliable alternative is known" when the system cannot recommend another suitable zone.

    The same commit fixed two problems found in the 3 Dec review: the frontend now shows the server's Fresh/Stale/Unknown status instead of its own rule, which had treated a report as stale only after 11 whole minutes while the database says after 10:00 (B2); and the old browser-only session store, which never recorded its owner and could leak a session between accounts in one tab, was replaced by a store that reads the session from the API. In mock mode (no backend) the mock API now follows the same rules as the database, and tests were added for the session store, the response guards and the mock flows.

  - **Configuration and documentation:** Changed the frontend configuration so the real API is used by default (`VITE_USE_MOCK=false`) and configured `backend/.env.example` to connect to the Docker database on port 5434. I also updated the README, AGENTS, PLAN, EVIDENCE and CONTRACT documents to match the expanded workflow (commits `43766e1` and `c12acb9`).

- **Fixes found through my own browser testing (3–4 Dec):**

  After implementing the main workflow, I tested the website using both driver and operator accounts. This helped me find several problems that were not obvious from reading the code or running automated tests alone. I reported these problems and used Claude Code to implement the fixes, then tested the results again myself.

  | Reference   | Problem I found                                                                                                                                                          | How it was fixed                                                                                                                                                                                                                                                        |
  | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | B8 (3 Dec)  | After an operator released a driver's spot, the zone showed "Stale" instead of current availability, even though the session had just ended.                             | Changed the database so the time a session finishes is treated as the latest information for that spot. The mock API was also updated to follow the same rules.                                                                                                         |
  | B9 (3 Dec)  | Spots that had been used in earlier tests showed "Old data", while untouched spots still appeared current.                                                               | Added a simulated sensor heartbeat using `refresh_spot_reports()` and `npm run seed:spots:watch`, which periodically refreshes simulated reports without changing the actual spot status.                                                                               |
  | B10 (4 Dec) | When several accounts were logged in using different tabs in the same browser, they showed the same user and parking session.                                            | Updated login and signup to return an authentication token for each tab. The backend now prioritizes the Bearer token over the shared browser cookie, keeping each account separate. See commit `bdda682`.                                                              |
  | B11 (4 Dec) | Drivers were charged ฿20 even when they parked for less than five minutes.                                                                                               | Added the five-minute free period and updated the database and mock fee calculations. Added 26 SQL checks and 10 frontend fee tests. See commit `fc8ec43`.                                                                                                              |
  | B12 (4 Dec) | Rejected operator reports appeared in the "All" report log briefly before disappearing, although they were still visible under "Rejected".                               | Changed the report-history query to show only manually submitted operator reports, rather than allowing the large number of simulated sensor reports to push them out of the latest 10 results. See commit `cb079c5`.                                                   |
  | B13 (4 Dec) | Other drivers could see someone else's reserved spot as "Reserved", and the home screen did not take the driver to their reserved parking spot.                          | Changed the frontend so only the driver who owns the session sees "Reserved"; other drivers see "Occupied". The home button now opens the spot map at the reserved spot, and the map is view-only while the driver already has an active session. See commit `7841201`. |
  | B14 (4 Dec) | After fixing the account separation problem in B10, I found that newly opened browser tabs could still follow the account belonging to the most recently logged-in user. | Updated `GET /auth/me` to return an authentication token as well. The frontend saves this token when restoring a session, so newly opened tabs keep their own account. See commit `7841201`.                                                                            |

- **Testing and verification:**

  I did not rely only on whether the website appeared to work. I also checked the database rules, backend responses and frontend integration to make sure the different parts of the system followed the same rules. The automated runs below were carried out with Claude Code, and I reviewed the results.

  My testing included:
  - **SQL testing:** Four SQL test files with 180 checks in total (31 + 59 + 64 + 26).
  - **Mutation testing:** Incorrect database rules were planted deliberately to check whether the tests could detect them. All 11 planted bugs in the spot/session rules were caught, as well as all 3 planted fee-calculation bugs.
  - **Concurrency testing:** Tested two and twenty drivers attempting to reserve the same spot simultaneously. The database allowed exactly one successful reservation and rejected the others. The real-database integration test was repeated five times with the same result.
  - **Live API testing:** Ran a 35-step end-to-end test covering operator reports, driver reservations, parking sessions, payment confirmation, permissions and error responses. All 35 checks passed.
  - **Frontend and backend contract testing:** Checked real API responses against the frontend's validation rules to make sure the frontend could correctly understand the backend responses. All 15 checks passed.
  - **Database audit:** Checked the database after testing to confirm that drivers and spots did not have multiple active sessions, rejected reports did not release sessions, and zone totals matched the parking spot information.
  - **Final check run (8 Dec):** before submission I had every test command in the README rerun on the final code with Claude Code: all SQL, backend and frontend checks pass. This also found that the frontend test count recorded earlier (62) did not match the committed code (48, all passing), and I had it corrected. See "Final check summary (8 Dec)".

#### What I inspected during development

- **My own browser testing:** Tested the website as both a driver and an operator. These tests helped me find B8–B14. One example was B13: when I retested the reservation display using two accounts, both accounts showed the same reserved spot. This revealed another authentication problem involving newly opened browser tabs (B14). I tested the website again after the fix and confirmed that the accounts remained separate.

- **Checking the AI's work (B7):** I put a lot of my time and energy into checking what Claude Code produced, because a passing test written by the same AI that wrote the code proves very little. Before implementation I wrote the constraints the AI had to follow into `AGENTS.md`: rules stay in the database, the expected outcome is written before the test, an action and its check are two SQL statements, every new rule is mutation-tested, and results are reported honestly. I then checked the SQL rules and tests against those constraints. Mutation testing showed that four AI-written checks combined an action and a check for whether anything changed in the same SQL statement. Because a SQL statement reads from a single snapshot, these checks could never fail: a planted bug where a rejected report releases a parking session went unnoticed. I had these checks split into separate statements and confirmed the bug was then caught. I kept applying the same rule to every later fix: each of B10–B14 had a planted bug that its new test caught before I accepted it (11/11 for the spot/session rules, 3/3 for the fee rule). My browser retests also found three AI fixes that passed every automated test but were wrong or incomplete: the Stale-after-release problem (B8), the report log flooded by the AI's own heartbeat fix (B12), and the B10 per-tab fix that missed newly opened tabs (B14). The full list is in B7.

- **Frontend configuration:** I also discovered that I had initially been testing the website in mock mode (`VITE_USE_MOCK=true`) by mistake. This meant I was not actually testing the real backend and database. I switched the website to use the real API and made this the default configuration.

- **The whole workflow by hand and with a proxy user (8 Dec):** I walked through the main workflow myself as an operator and two drivers (7 steps, all pass), and ran a proxy session with my brother; see the manual walkthrough and User feedback.

#### My decisions and reasons

- **Implement the full parking spot and session workflow:** I chose to continue with individual spot selection and parking sessions rather than returning to the old zone-count form. Showing only the number of available spaces would not allow drivers to choose a specific spot or manage their parking session. Pinyada's `GUIDE_SCOPE.md` initially proposed this expanded workflow, and the team agreed on the scope together on 3 Dec.

- **Keep the main business rules in the database:** I wanted the rules to be in one place so the zone list, spot map and API would all follow the same rules. This prevents different parts of the system from showing conflicting information. It also makes the rules easier to test.

- **Only allow a newer operator report to release a parking session:** An older report might not reflect the car's current situation. For example, a spot could have been reported as Available before someone parked there. I only want a newer observation to end the session.

- **Calculate zone availability from individual spot reports:** I kept the rule that a zone can only be marked FULL when every spot has fresh information and none is available. If some spots have never been reported or have outdated information, the system should show UNKNOWN or STALE instead of assuming the parking lot is full. This also addresses the instructor's feedback about unreliable parking counts.

- **Use a real database for concurrency testing:** I wanted to test simultaneous reservations against PostgreSQL rather than relying only on mocked repositories. This is important because two drivers can send requests at almost the same time, and a normal application-level check might allow both requests through. Database row locks and unique indexes provide protection against this problem.

- **Use Docker PostgreSQL on port 5434:** The development computer already had PostgreSQL 12 using port 5432. I used PostgreSQL 16 in Docker on port 5434 so the project would run against a consistent database setup without interfering with the existing local database.

- **Do not trust a test until it has been shown to fail:** I learned that a test can look correct but still not actually test anything. Some SQL tests performed an action and checked the result in the same SQL statement. Because the statement used one database snapshot, it could not detect the change properly. I split the checks into separate statements and used mutation testing to confirm that they could now catch bugs (B7).

- **Change the demo parking fee (B11):** The original fee rule charged at least ฿20, even if someone parked for less than an hour. I wanted the first 5 minutes to be free, then charge ฿20 for every started hour. I also clarified the rule because some of my earlier examples contradicted each other.

- **Keep rejected reports in the All report log (B12):** I wanted the All filter to show both accepted and rejected operator reports, since both are important for checking report history. Simulated sensor reports should not push manually submitted operator reports out of the log.

- **Show Reserved only to the driver who owns the session (B13):** I decided that only the account that reserved a parking spot should see it as Reserved. Other drivers should see Occupied, without being told that another user has an active session. Since the system only allows one active parking session per driver, a driver who already has a reservation should also be able to view their reserved spot without selecting another one.

#### References and supporting evidence

**Main files and implementation references:**

- Database: `database/01_schema.sql`, `02_rules.sql`, `03_seed.sql`, `04_spots_sessions.sql`, `05_demo_fee_free_minutes.sql`.
- SQL tests: `database/tests/*.sql`.
- Backend repositories: `backend/src/repositories/{spotReports,sessions}.repository.ts` and the spot/session sections of `zones.repository.ts`.
- Backend routes and services: `backend/src/routes/sessions/` and `backend/src/routes/operatorReports/spotReports.*`.
- Backend tests: `backend/tests/{spotReports,sessions,sessions.integration}.test.ts`.
- Authentication changes: `routes/auth/auth.controller.ts` and `middleware/authenticate.ts`.
- Frontend integration: `frontend/src/services/{apiAdapter,freshness,sessions,auth}.ts`, `stores/{session,parking}.ts`, `mock/api.ts` and `views/Screens.vue`.
- Documentation: `database/README.md`, `AGENTS.md`, `PLAN.md`, `frontend/CONTRACT.md`, `backend/README.md` and the README setup instructions (four-terminal run guide, `5531721`, PR #14).
- Database configuration: `docker-compose.yml` and `backend/.env.example`.

**Main commits:** `46617cb`, `09bd8d7`, `eeb8585`, `097a88f`, `43766e1`, `c12acb9`, `bdda682`, `fc8ec43`, `826b7bc`, `cb079c5`, `7841201`.

**Merged pull requests:** #2 (`a1e6291`), #3 (`7855114`), #4 (`46bd642`), #5 (`903f5a7`), #6 (`a035b22`), #13 (`1b10039`) and #14 (`e024c75`). These were my own branches; teammates' pull requests (#1, #10–#12) were merged by Pinyada.

**Shared work clarification:** Aleksei developed the original authentication, zone and report API, while Pinyada developed the initial frontend screens. My contributions to those shared areas were the spot-report, parking-session and authentication-token changes described above. The expanded workflow was a team decision, with my database, backend and frontend integration work described in this section.

**Supporting evidence:** B1–B7 document the database rules, concurrency, session behaviour and testing. B8–B14 document the problems I found during browser testing, their fixes and the verification performed after each change. The "Problems faced while developing and testing" table also records the main development and environment issues.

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

#### Pinyada work items and problems evidenced in the project

| #   | Date   | Type                                             | Problem or task                                                                                                                                                      | What I did / evidence                                                                                                                                                                                                                                                                                                                                                                                    |
| --- | ------ | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 28 Nov | Initial implementation                           | The repository needed a working frontend foundation for the demo workflow.                                                                                           | Added the initial Vue/Vite screens, shared components, router, stores, API/mock adapter, and styling in `5c3db65`. This was a build task, not a bug report.                                                                                                                                                                                                                                              |
| 2   | 2 Dec  | Mock-mode behavior                               | Mock role assignment could treat an email containing "operator" as an operator account.                                                                              | Restricted operator access to the configured demo credentials and added role/login tests; see B21 and commit `86f5b65`.                                                                                                                                                                                                                                                                                  |
| 3   | 3 Dec  | Backend planning / scope planning                | The initial guide/workflow and other project instructions described conflicting scope, so backend development needed a clear workflow and requirements to work from. | Wrote the initial `backend/GUIDE_SCOPE.md` as a planning guide for the backend work: it laid out the proposed per-spot reports, driver/session flow, parking layout, and demo boundaries for the backend team to implement against. Also documented the user-facing flow in `frontend/WORKFLOW.md`. The team reviewed the conflict and chose the expanded scope together; this was not my solo decision. |
| 4   | 3 Dec  | Frontend requirement                             | The spot map needed to use the seeded building sections and spot codes, rather than a generic list.                                                                  | Implemented the layout/code helper and tests for Adithayathon and Physics; see B19 and commit `0f98c0e`.                                                                                                                                                                                                                                                                                                 |
| 5   | 4 Dec  | Navigation/session UX                            | Drivers needed a clear way to navigate the map and inspect it without starting a second session when one was already active.                                         | Updated zone/map navigation, back links, read-only map behavior, and session shortcuts in `28d9cae`. This is an implementation record; no separate user study was conducted.                                                                                                                                                                                                                             |
| 6   | 4 Dec  | Operator permission UX + backend support         | Operators could choose a zone outside their assignment and only learn about the restriction after submission.                                                        | Added the permission lookup endpoint and frontend guidance; server-side report authorization remains authoritative. See B15 and `4a4cb2c`.                                                                                                                                                                                                                                                               |
| 7   | 4 Dec  | Operator report UX                               | Repeating the status already shown for a spot could be submitted without confirmation.                                                                               | Kept repeat reports allowed but added a confirmation step, with tests for cancel, confirm, and changed status. See B16 and `4a4cb2c`.                                                                                                                                                                                                                                                                    |
| 8   | 4 Dec  | Report context                                   | A status report had no optional operator context visible in its history.                                                                                             | Added a note field and mock-history test. In API mode the note is browser-local, not persisted by the backend; see B20 and `2653e53`.                                                                                                                                                                                                                                                                    |
| 9   | 8 Dec  | Zone-count meaning                               | The zone summary showed available spaces/capacity, but the requested display was parked cars/capacity; stale counts should remain visible as last-known data.        | Changed the API and frontend count to parked/capacity and display stale counts in gray; see B17.                                                                                                                                                                                                                                                                                                         |
| 10  | 8 Dec  | Refresh behavior observed while running the site | The zone cards disappeared during the existing 10-second polling refresh, making the page look like it was repeatedly reloading.                                     | Kept cached cards visible during background refresh and added a regression test; see B18.                                                                                                                                                                                                                                                                                                                |
| 11  | 3 Dec  | Operator workflow proposal                     | Zone-count reports showed only a number, not which individual spaces were available; the checkpoint also exposed a capacity mismatch.                              | Proposed replacing count-based reports with reports for individual spots. The team had no objection and agreed to the expanded scope on 3 Dec; implementation was shared across the team. See B22.                                                                                                                                                                                                       |

- My technical contribution:
  - **Planning and design:** wrote the initial `backend/GUIDE_SCOPE.md` and
    `frontend/WORKFLOW.md` to describe the parking workflow and the proposed scope,
    as a plan/reference for the backend team to use when implementing the backend
    workflow. It outlined per-spot operator reports, driver spot selection and session
    behavior, building-specific spot labels, and the demo-only boundary (no sensors or
    real payment verification). I also documented the user-facing flow and contributed
    the Figma design for the frontend, as recorded in the team responsibilities in
    `README.md`.
    The team reviewed and chose the expanded spot/session scope; later implementation and
    shared scope decisions should not be attributed to me alone.
  - **Frontend:** scaffolded the Vue/Vite frontend and implemented its screens, shared
    components, router, stores, mock/API adapter, spot layout, and styling. I continued
    frontend work to support the spot-based workflow, including seeded-building spot
    codes/layout, read-only parking-map navigation while a driver has an active session,
    and operator-report experience. This included permission-aware zone selection,
    feedback when an operator repeats the current spot status, and an optional report note
    (browser-local in API mode because the backend contract does not store it). I added or
    updated related frontend tests and workflow/API documentation.
  - **Supporting backend work:** added `GET /operator/spot-reports/permissions`, which
    returns active assigned zone IDs for operators and active zone IDs for admins. This
    lets the frontend show reportable zones; the backend's existing report-submission
    authorization remains responsible for enforcing access.
- References: commits `5c3db65` (initial frontend scaffold), `0f98c0e` (scope,
  workflow and frontend spot-flow changes), `28d9cae` (parking-map navigation),
  `4a4cb2c` (operator permission and repeated-report flows), `2653e53` (operator note
  and related frontend changes), and `c387ceb` (spot-layout cleanup);
  `backend/GUIDE_SCOPE.md`; `frontend/WORKFLOW.md`; `frontend/src/`;
  `backend/src/repositories/spotReports.repository.ts`;
  `backend/src/routes/operatorReports/spotReports.{routes,controller,service}.ts`;
  `backend/src/repositories/zones.repository.ts`; `backend/src/routes/zones/zones.service.ts`;
  `backend/tests/{spotReports,zones}.test.ts`; `frontend/src/services/freshness.ts`;
  `frontend/src/stores/parking.ts`; `frontend/src/views/Screens.vue`;
  `frontend/src/{services/freshness,stores/parking,views/Screens}.test.ts`.
- What I inspected: I reviewed the existing frontend and the operator-to-driver workflow
  while documenting the scope, then used the implemented screens and API contract to
  refine navigation, spot selection, and operator-report feedback. For the permission
  flow, I checked that the UI's reportable-zone list came from the authenticated user's
  backend permissions, while report submission continued to be authorized server-side.
  On 8 Dec, I ran the site, noticed the zone screen clearing during its polling refresh,
  and checked the zone-count meaning against the intended driver-facing display.
- My decision and reason: I documented the workflow before implementation so the team
  could agree on how operators report a specific spot and how drivers use that
  information. In the operator UI, I used backend-provided permissions to avoid inviting
  users to submit reports for zones they cannot access, while retaining backend
  authorization as the actual enforcement. Repeated status reports remain possible, but
  the UI gives the operator context before submission. For the zone summary, I chose to
  show the parked count, retain it as muted last-known information when stale, and keep
  cached zone cards visible during polling rather than making the whole screen appear to
  reload.
- Supporting evidence: the initial scope/workflow and frontend files are recorded in
  commits `0f98c0e` and `5c3db65`; spot-map navigation is in `28d9cae`; the permission
  endpoint and operator/admin tests are in `4a4cb2c`; the optional operator note and its
  mock-flow test are in `2653e53`. The 8 Dec parked-count and polling changes are covered
  by B17–B18 and the Pinyada follow-up check summary above. Commit `4a4cb2c` records Copilot
  as a co-author. The README lists my team role as Figma design and frontend. The design file is
  [On phone — Parkly Figma design](https://www.figma.com/design/q6ThdwVWbOzY2SX6i116sC/On-phone?node-id=0-1&t=0SAPYwphTD3oXvTQ-1)
  (shared as Anyone can view).

## AI use

- Tools used: Claude Code (Claude Opus 5.5) on 3 Dec; GitHub Copilot in VS Code for later
  frontend work, including the changes documented in B17–B18. The `4a4cb2c` commit also records
  Copilot as a co-author. Other AI use from earlier stages is not fully recorded.
- How they helped (3 Dec): reviewed the whole repository and ran all available checks; found the
  broken operator → driver path, the scope conflict and the freshness boundary mismatch; following
  the team's written specification, drafted `database/04_spots_sessions.sql`, its SQL tests, the
  spot-report and session endpoints with unit and integration tests, the frontend wiring, and these
  document updates; ran the database, integration, mutation, live API and contract checks (B1–B7).
  The team chose the scope, the database-first design, the release rule and the concurrency test.
  Milin Amornruttanadecha tested the website by hand and reported the problems fixed in B8 and B9.
- How Claude Code helped (4 Dec): from Milin's bug reports, implemented and tested B10–B14,
  including a mutation check for each fix; Milin decided the expected behaviour and retested each fix
  in the browser.
- Where AI output was corrected: the first SQL tests contained checks that could not fail (single
  statement, single snapshot); found by mutation testing and fixed (B7). A false claim in an early
  PLAN.md draft (that the AI had proposed service-layer checks) was removed.

## User feedback

**Internal workflow walkthrough (self-test; not an external user study).**

- User role: Project member testing the site as both a driver and an operator.
- Task attempted: Use the driver flow to take a parking spot, then use the operator flow to report
  that same spot as Available after the driver has parked, and check the result in the driver flow.
- Observation: The operator's accepted Available report closes the active session for that spot;
  the spot is released and the driver's app returns to the zone list. This matches the intended
  operator-release workflow (B4).
- Response: Confirmed that the operator-to-driver workflow works across the shared API/database.
  This walkthrough did not include an independent participant, so it is recorded as internal
  functional testing rather than external user feedback. No separate product change was made from
  this walkthrough alone.

**Proxy user sessions (4 Dec).** Both proxies are family members of the team, not MUIC drivers or
security staff, so this is proxy feedback, not a study with real intended users. Neither was given
the planned fresh/stale/unknown comparison task, so this gives limited evidence about whether
drivers read the Stale/Unknown labels correctly.

*Proxy 1 — Milin's brother (session run by Milin)*

- User role: proxy for a driver (not an MUIC student).
- Task attempted: parked in the Physics car park, then stopped after about 2 minutes and confirmed
  the payment.
- Observation (in his words): "It looks like a normal parking simulator. Has all that we really need.
  Also I like that the first 5 minutes is free since I tried to pay for the first 2 minutes and it
  says payment complete 0 baht, that's neat."
- Response: no change was needed. He completed the task without problems, and what he noticed is
  the intended fee rule (first 5 minutes free, B11) working as designed.

*Proxy 2 — Pinyada's brother (session run by Pinyada)*

- User role: proxy user.
- Task attempted: ran through the website and tried it freely, as a driver and an operator would.
- Observation: liked the website and found no issues. The individual steps and comments were not
  written down.
- Response: no change was made, because no problem was reported.

## Checkpoint update

**Checkpoint review: 27 Nov, in class (live conversation; no submission).**

**What happened on 27 Nov**

- What we showed:
  - Slides (`MUIC_Smart_Parking_T04_v2.pptx`): problem and users, simulation scope (two zones, no
    sensors, no booking), the complete-snapshot data rules (0 ≤ count ≤ capacity, strictly newer
    timestamps, 10-minute freshness, Stale/Unknown never shown as Full), the proposed backend API
    contract, and the phased plan.
  - Working part: the database with simulated data (2 zones, 240 spaces, 36 users) and its rule
    tests (Milin, commit `46617cb`); the Figma design and mock website prototype (Pinyada); an early
    version of the website.
  - Check shown: not recorded. The check available at that point was
    `database/tests/test_data_rules.sql` (rejects counts below 0 or above capacity; a 10:01-old report
    is Stale while 10:00 is still fresh), but it is not recorded whether it was demonstrated.
  - Review decision shown: not recorded.
- Each member's contribution at that point:
  - Milin: repository setup and database (done). Next: connect the database to the app.
  - Aleksei: backend API plan (drafted); next: build the API (not yet confirmed by Aleksei).
  - Pinyada: presented the Figma design showing how the application should look and a mock prototype
    of the website. Next: build the frontend.
- Lecturer feedback:
  - The website was not finished and did not enforce capacity: the zones have 240 spaces in total,
    but the website accepted 250 available spaces when the lecturer tried it.
  - Other feedback: none.

**What we changed afterwards**

- Built the frontend (Pinyada, `5c3db65`, 28 Nov) and the backend API (Aleksei, `5b73306`, 2 Dec).
- Decision on the capacity feedback (3 Dec): Pinyada proposed replacing zone-count operator reports
  with reports for individual spots, because a number such as 5 did not identify which spaces were
  available. The other members had no objection, and the team adopted the expanded spot/session
  scope on 3 Dec (B22).
- The capacity problem: the operator no longer types a count. Each report is about one existing
  spot, and zone totals are calculated from the spot reports (Milin, `09bd8d7`, 3 Dec), so a zone
  cannot show more free spaces than it has spots. The database still rejects zone-count reports
  above capacity (`test_data_rules.sql`).
- Connected the website to the real API and database (Milin, 3 Dec) and expanded the scope to
  per-spot reports and parking sessions; see Review decisions, B1–B14 and B22.

## Final status

**Final status (8 December 2026).**

- What works: per-spot operator reports with DB validation (B1); driver zone list and spot map from
  spot reports with 10 s polling, Stale/Unknown never shown as Full (B2); parking sessions with
  conflict-safe reservation (B3), Stop, demo fee and self-confirmed demo payment, operator release
  (B4); demo data kept fresh by a simulated sensor (B5, B9); data current right after every change
  (B8); several accounts logged in at once stay separate (B10); verified end to end through the live
  API (B6), by mutation testing (B7) and by manual browser testing (Milin, 3 and 4 Dec). The
  operator form provides permission and repeated-report feedback (B15–B16); the zone summary shows
  parked cars out of capacity, including a gray last-known count for stale data (B17); background
  polling no longer hides already-loaded zone cards (B18); and the frontend work also covers
  building-specific spot layout, operator notes, mock-role handling, and the spot-specific workflow
  proposal (B19–B22).
- All checks were rerun on 8 Dec on the final code and pass (see Final check summary).
- What remains unfinished:
  - updates reach drivers by polling every 10 s, not instantly;
  - payment is self-declared by the driver and never verified;
  - in API mode the operator note is kept only in that browser, not stored by the backend (B20);
  - no login rate limiting;
  - no testing with real MUIC drivers or operators.
- Verification vs validation: the automated tests, mutation tests and database audit verify that
  the software follows its rules; only the proxy sessions say anything about whether the workflow is
  useful to a driver, and no real MUIC drivers were tested, so usefulness is only weakly validated.
- The 27 Nov checkpoint was an in-class live conversation with no submission; its content and
  follow-up are recorded above. A proxy session with two family members of the team is recorded
  under User feedback; no real MUIC drivers were tested.
  The internal driver/operator workflow walkthrough is recorded above, but is not presented as an
  independent user study.
- What the internal walkthrough revealed: the operator can report a parked spot as Available, which
  closes the session and returns the driver's app to the zone list. The 8 Dec site run also revealed
  that periodic polling visually cleared the zone list; B18 records the fix. Milin's manual
  walkthrough on 8 Dec passed every step. Both proxy users completed their tasks and reported no
  problems; Milin's brother noticed and liked the free first 5 minutes (B11).
- What we would improve next: test with real MUIC drivers and operators, including the
  fresh/stale/unknown comparison task; consider push
  updates instead of 10-second polling and add login rate limiting.
