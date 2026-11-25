# Database — MUIC Smart Parking Locator (simulation)

> **All data here is simulated / mock data.** It does not measure real parking
> availability at MUIC, and the prototype makes no claim to reduce congestion.

PostgreSQL 14+ (tested on 16). Everything lives in the schema `parking`.

| File | What it does |
|---|---|
| `01_schema.sql` | Tables, types, constraints |
| `02_rules.sql` | Data rules: report validation, freshness, recommendation |
| `03_seed.sql` | Mock data: 2 zones, 240 slots + sensors, 36 users, 32 vehicles, one simulated morning |
| `tests/test_data_rules.sql` | 31 automatic checks from the instructor's feedback (rolls back, changes nothing) |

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
docker compose up -d                      # first start loads all 3 files automatically
docker exec -it muic-parking-db psql -U parking_admin -d parking
```

**Option B: installed PostgreSQL / pgAdmin.** Create a database called `parking`, then run
`01_schema.sql`, `02_rules.sql`, `03_seed.sql` in that order (pgAdmin: Query Tool → open file → ▶).

Re-running the three files rebuilds everything from scratch, and the result is always the same data.

**Run the tests:**

```bash
psql -U parking_admin -d parking -v ON_ERROR_STOP=1 -f database/tests/test_data_rules.sql
# Docker: docker exec -i muic-parking-db psql -U parking_admin -d parking -v ON_ERROR_STOP=1 < database/tests/test_data_rules.sql
```

You should see 31 `PASS` lines and `ALL TESTS PASSED`.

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
