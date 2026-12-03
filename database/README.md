# Database — MUIC Smart Parking Locator (simulation)

> **All data here is simulated / mock data.** It does not measure real parking
> availability at MUIC, and the prototype makes no claim to reduce congestion.

PostgreSQL 14+ (tested on 16). Everything lives in the schema `parking`.

| File | What it does |
|---|---|
| `01_schema.sql` | Tables, types, constraints |
| `02_rules.sql` | Data rules: report validation, freshness, recommendation |
| `03_seed.sql` | Mock data: 2 zones, 240 slots + sensors, 36 users, 32 vehicles, one simulated morning |
| `04_spots_sessions.sql` | Per-spot reports, parking sessions, spot inventory, zone totals from spots, session functions, `seed:spots` helper |
| `05_demo_fee_free_minutes.sql` | Demo fee: first 5 minutes free, then ฿20 per started hour (replaces `demo_fee()` from 04) |
| `tests/test_data_rules.sql` | 31 automatic checks from the instructor's feedback (rolls back, changes nothing) |
| `tests/test_spots_sessions.sql` | 59 checks for spot reports and sessions with a controlled clock (rolls back, changes nothing) |
| `tests/test_spots_edge_cases.sql` | 64 edge-case checks: exact boundaries, rejected actions change nothing, history, constraints, invariants, seed layout |
| `tests/test_demo_fee.sql` | 26 checks for the demo fee: 5:00 vs 5:01, hour boundaries, settings, ฿0 sessions through Stop/confirm and operator release |

## Entity–relationship diagram

```mermaid
erDiagram
    APP_USER ||--o{ VEHICLE : owns
    APP_USER ||--o{ OPERATOR_ZONE_ASSIGNMENT : "is assigned"
    PARKING_ZONE ||--o{ OPERATOR_ZONE_ASSIGNMENT : "is staffed by"
    PARKING_ZONE ||--o{ PARKING_SLOT : contains
    PARKING_SLOT ||--|| SENSOR : "has one overhead"
    SENSOR ||--o{ SENSOR_READING : sends
    PARKING_ZONE ||--o{ AVAILABILITY_REPORT : "is reported in"
    APP_USER ||--o{ AVAILABILITY_REPORT : submits

    APP_USER { int user_id PK
               text full_name
               text email UK
               user_role role "DRIVER/OPERATOR/ADMIN/SYSTEM"
               boolean is_active }
    VEHICLE { int vehicle_id PK
              int owner_id FK
              text plate_number
              text plate_province
              text campus_permit_no UK }
    PARKING_ZONE { int zone_id PK
                   text zone_code UK "ADT / PHY"
                   int capacity }
    PARKING_SLOT { int slot_id PK
                   int zone_id FK
                   text slot_code
                   slot_type slot_type }
    SENSOR { int sensor_id PK
             int slot_id FK,UK
             text serial_number UK
             sensor_status status }
    SENSOR_READING { bigint reading_id PK
                     int sensor_id FK
                     timestamptz read_at
                     boolean is_occupied }
    OPERATOR_ZONE_ASSIGNMENT { int user_id PK,FK
                               int zone_id PK,FK }
    AVAILABILITY_REPORT { bigint report_id PK
                          int zone_id FK
                          int reported_by FK
                          int available_count
                          timestamptz observed_at
                          timestamptz received_at
                          report_source source
                          report_status status }
```

## Data rules (decisions the instructor asked us to make)

**1. A report is a complete snapshot.** Each `availability_report` says "at
`observed_at`, zone X had N free spaces (capacity C), according to source S".
We do **not** mix this with entry/exit counting. Sensors and sensor readings
are kept for realism, but the driver view reads only snapshot reports.

**2. Each report records:** capacity (copied from the zone at the time),
available count, observation time, received time, source
(`OPERATOR_MANUAL`, `SENSOR_AGGREGATE_SIM`, `TEST_FIXTURE`) and an
`is_simulated` flag.

**3. Validation** (trigger on insert, checked in this order). Rejected reports are stored with a reason for the audit log, but they never reach drivers:

| Check | Result if it fails |
|---|---|
| Reporter is active and allowed for that zone (ADMIN: any zone; OPERATOR/SYSTEM: only assigned zones; DRIVER: never) | `REJECTED_UNAUTHORISED` |
| `0 ≤ available_count ≤ capacity` | `REJECTED_INVALID_COUNT` |
| `observed_at` is not in the future (2-min clock tolerance) | `REJECTED_FUTURE_TIMESTAMP` |
| `observed_at` is newer than the latest accepted report for the zone | `REJECTED_OUT_OF_ORDER` |

**Late, older reports:** if an older observation arrives after a newer one, it
is rejected as out-of-order and the newer report stays. The newest
*observation* wins, not the newest *arrival*. Reports cannot be edited or
deleted afterwards (append-only).

**4. Freshness threshold = 10 minutes** (stored in `system_setting`, so it can
be changed without changing code). Reasoning: the sensor gateway sends a
snapshot every 5 min and a guard's walk-round takes about 8 min, so 10 min
allows one slightly late update. In the morning rush the Aditayathorn lot
fills by about 1–2 spaces per minute in our simulation, so a count older than
10 minutes could be off by 10–20 spaces, which is too much to trust. The boundary is *age > 10 min
is stale* (exactly 10:00 old is still fresh).

**5. Status shown to drivers** (`zone_availability(p_now)`):

| Status | Meaning |
|---|---|
| `AVAILABLE` | fresh, more than 10% of capacity free |
| `LIMITED` | fresh, between 1 space and 10% of capacity free |
| `FULL` | fresh, 0 free |
| `STALE` | there is a report but it is older than 10 min. **Never shown as FULL.** |
| `UNKNOWN` | no accepted report yet |

**6. Recommending another zone** (`recommend_alternative(zone, p_now)`): only when
that zone's data is **fresh** and shows **at least 1** free space. Otherwise
it returns no rows, and the UI should say *"No reliable alternative is known."*

**7. Controlled clock.** Every function takes `p_now`, so tests and demos are
reproducible. Only reports the system had *received* by `p_now` count.

## The simulated morning (Mon 23 Nov 2026)

* **ADT, Aditayathorn Building Car Park** (150 spaces, 3 levels): snapshot
  from the simulated sensor gateway every 5 min. Full from about 09:45 to 12:00.
  **Gateway outage 11:05–11:35**, during which the data goes STALE.
* **PHY, Physics open lot** (90 spaces, rows A–C): a guard counts about every
  8 min with a ±2 counting error. **Guard break 10:20–10:50**, during which the data goes STALE.
* 4 deliberately bad reports, all rejected: a late 09:30 count synced at 09:47,
  a typo of 900, a student driver trying to submit, and a deactivated guard account.
* 4 unhealthy sensors (2 faulty, 1 offline, 1 under maintenance).

Ready-made scenarios (useful for the frontend and for testing with student drivers):

| `p_now` | ADT | PHY | Recommendation when at ADT |
|---|---|---|---|
| `2026-11-23 07:00+07` | UNKNOWN | UNKNOWN | none |
| `2026-11-23 08:00+07` | AVAILABLE (87) | AVAILABLE (90) | PHY |
| `2026-11-23 09:50+07` | **FULL** | AVAILABLE (60) | **PHY** |
| `2026-11-23 10:40+07` | **FULL** | **STALE** (23 min old) | **none, no reliable alternative** |
| `2026-11-23 11:20+07` | **STALE** (15 min old) | AVAILABLE (37) | PHY |

## Run it

**Option A: Docker** (from the repo root):

```bash
docker compose up -d                      # first start loads all 4 files automatically
docker exec -it muic-parking-db psql -U parking_admin -d parking
```

**Option B: installed PostgreSQL / pgAdmin.** Create a database called `parking`, then run
`01_schema.sql`, `02_rules.sql`, `03_seed.sql`, `04_spots_sessions.sql`, `05_demo_fee_free_minutes.sql` in that order (pgAdmin: Query Tool → open file → ▶).

Re-running the four files rebuilds everything from scratch, and the result is always the same data.

**Run the tests:**

```bash
psql -U parking_admin -d parking -v ON_ERROR_STOP=1 -f database/tests/test_data_rules.sql
# Docker: docker exec -i muic-parking-db psql -U parking_admin -d parking -v ON_ERROR_STOP=1 < database/tests/test_data_rules.sql
```

You should see 31 `PASS` lines and `ALL TESTS PASSED`. Run `tests/test_spots_sessions.sql` and
`tests/test_spots_edge_cases.sql` the same way for the spot/session rules, and
`tests/test_demo_fee.sql` for the demo fee.

## Per-spot reports and parking sessions (`04_spots_sessions.sql`)

The driver app now works per spot. Zone totals are **derived from spot reports**
(`zone_spot_availability(p_now)`), so the zone list and the spot map can never disagree.
The zone-wide `availability_report` table and its rules above are kept and still tested,
but the current UI no longer submits zone counts.

**Spot report validation** (trigger `validate_spot_report`, first failure wins; rejected
reports are kept for audit and never reach drivers; the table is append-only):

| Check | Result if it fails |
|---|---|
| Reporter is active and allowed for the spot's zone (same rule as zone reports) | `REJECTED_UNAUTHORISED` |
| `observed_at` not more than 2 min in the future | `REJECTED_FUTURE_TIMESTAMP` |
| `observed_at` newer than the latest accepted report **for that spot** | `REJECTED_OUT_OF_ORDER` |

**What a driver sees per spot** (`spot_inventory(p_now)`): `IN_SESSION` if a session holds
it (wins over any report), else `UNKNOWN` (no information), `STALE` (latest information older
than the 10-min threshold), or `AVAILABLE`/`OCCUPIED`. "Latest information" is the newest of an
accepted report **or the moment a session on that spot finished** (the driver paid and left, or an
operator released it): a freed spot is fresh AVAILABLE at once, even if its last report is old.
Only `AVAILABLE` can be chosen.

**Zone status from spots**: `AVAILABLE`/`LIMITED` when at least one spot is AVAILABLE;
`FULL` only when *every* spot has fresh information and none is free; otherwise `STALE`
(some spots have old data) or `UNKNOWN`. Missing data is never turned into FULL.

**Sessions** (`parking_session`): confirming a spot creates an `ACTIVE` session →
`PAYMENT_PENDING` after Stop (demo fee from `05_demo_fee_free_minutes.sql`: ฿0 up to and
including the first 5 minutes, then ฿20 per started hour counted from the start — 5:01 → ฿20,
1:00:01 → ฿40; settings `demo_fee_free_minutes` and `demo_fee_baht_per_hour`) → `COMPLETED`.

* At most one unfinished session per driver and per spot: checked under a row lock in
  `start_session()`, and guaranteed by the partial unique indexes
  `one_open_session_per_driver` / `one_open_session_per_slot` even for simultaneous requests.
* An accepted operator **Available** report closes the spot's session as
  `OPERATOR_RELEASED` (who, when, which report) — **only if it was observed after the session
  started**. An Occupied report never ends a session.
* The driver's `confirm_session_payment()` records a manual demo declaration
  (`payment_declared_at`). Nothing verifies a transfer or an amount.
* Sessions are never ended by time or by closing a browser. Rows cannot be deleted, and a
  completed session cannot be changed.
* Errors use SQLSTATE `PS001`–`PS007` (see the comment in the file); the API maps them to HTTP.

`simulate_spot_reports(p_now, p_occupied_share)` (used by `npm run seed:spots`) gives every
free spot a fresh simulated report and skips spots held by a session.
`refresh_spot_reports(p_now)` (used by `npm run seed:spots:watch`) is a simulated sensor heartbeat: it
re-confirms every spot's latest known state as a fresh observation without changing it, and skips
spots held by a session and spots with no information.

```sql
SELECT * FROM zone_spot_availability(now());
SELECT * FROM spot_inventory(now()) WHERE zone_code = 'PHY' AND level_or_row = 'A';
SELECT * FROM parking_session ORDER BY session_id DESC;
```

## Queries for the backend team

```sql
-- Driver view, right now
SELECT * FROM v_zone_availability_now;

-- Driver view at a controlled time (demo / tests)
SELECT * FROM zone_availability('2026-11-23 09:50+07');

-- Recommendation for someone heading to ADT
SELECT * FROM recommend_alternative('ADT', '2026-11-23 09:50+07');

-- Operator submits a report (the trigger validates it; check the returned status)
INSERT INTO availability_report (zone_id, reported_by, available_count, observed_at, source)
VALUES (2, 3, 41, now(), 'OPERATOR_MANUAL')
RETURNING report_id, status, rejection_reason;

-- Audit log of rejected reports
SELECT * FROM availability_report WHERE status <> 'ACCEPTED' ORDER BY received_at;

-- Cross-check: what do the simulated sensors say?
SELECT * FROM sensor_occupancy('ADT', '2026-11-23 10:00+07');
```

Note: the seed data is from 23 Nov 2026, so `v_zone_availability_now` will
correctly show everything as **STALE**. Use `zone_availability('<time>')` for demos.
