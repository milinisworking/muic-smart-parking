-- =====================================================================
-- MUIC Smart Parking Locator — database schema (PostgreSQL 14+)
-- Team T04 · Database part
--
-- ALL DATA IN THIS DATABASE IS SIMULATED / MOCK DATA.
-- It does not measure real parking availability at MUIC.
-- =====================================================================

SET client_min_messages = warning;
SET TIME ZONE 'Asia/Bangkok';

DROP SCHEMA IF EXISTS parking CASCADE;
CREATE SCHEMA parking;
SET search_path = parking, public;

-- ---------------------------------------------------------------------
-- Enumerated types
-- ---------------------------------------------------------------------
CREATE TYPE user_role       AS ENUM ('DRIVER', 'OPERATOR', 'ADMIN', 'SYSTEM');
CREATE TYPE affiliation     AS ENUM ('STUDENT', 'FACULTY', 'STAFF', 'SECURITY', 'SYSTEM');
CREATE TYPE zone_type       AS ENUM ('MULTI_STOREY', 'OPEN_AIR');
CREATE TYPE slot_type       AS ENUM ('STANDARD', 'ACCESSIBLE', 'EV_CHARGING', 'STAFF_RESERVED');
CREATE TYPE sensor_status   AS ENUM ('ACTIVE', 'FAULTY', 'OFFLINE', 'MAINTENANCE');
CREATE TYPE report_source   AS ENUM ('OPERATOR_MANUAL', 'SENSOR_AGGREGATE_SIM', 'TEST_FIXTURE');
CREATE TYPE report_status   AS ENUM ('ACCEPTED',
                                     'REJECTED_INVALID_COUNT',
                                     'REJECTED_OUT_OF_ORDER',
                                     'REJECTED_UNAUTHORISED',
                                     'REJECTED_FUTURE_TIMESTAMP');

-- ---------------------------------------------------------------------
-- System settings (e.g. freshness threshold) — one place to change rules
-- ---------------------------------------------------------------------
CREATE TABLE system_setting (
    setting_key   TEXT PRIMARY KEY,
    setting_value TEXT NOT NULL,
    description   TEXT NOT NULL,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Users: drivers, parking operators (security), admins, system accounts
-- ---------------------------------------------------------------------
CREATE TABLE app_user (
    user_id         SERIAL PRIMARY KEY,
    full_name       TEXT        NOT NULL,
    email           TEXT        NOT NULL UNIQUE,
    phone           TEXT,
    role            user_role   NOT NULL,
    affiliation     affiliation NOT NULL,
    university_id   TEXT UNIQUE,              -- student / staff ID (mock)
    password_hash   TEXT,                     -- placeholder only; backend team owns auth
    is_active       BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT email_format CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')
);

-- ---------------------------------------------------------------------
-- Vehicles registered to users
-- ---------------------------------------------------------------------
CREATE TABLE vehicle (
    vehicle_id      SERIAL PRIMARY KEY,
    owner_id        INT  NOT NULL REFERENCES app_user(user_id) ON DELETE CASCADE,
    plate_number    TEXT NOT NULL,            -- Thai format, e.g. '2กข 4821'
    plate_province  TEXT NOT NULL,            -- e.g. 'กรุงเทพมหานคร'
    make            TEXT NOT NULL,
    model           TEXT NOT NULL,
    color           TEXT NOT NULL,
    is_ev           BOOLEAN NOT NULL DEFAULT FALSE,
    campus_permit_no TEXT UNIQUE,             -- campus parking sticker number (mock)
    registered_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT vehicle_plate_unique UNIQUE (plate_number, plate_province)
);

-- ---------------------------------------------------------------------
-- Parking zones (the two lots compared in the prototype)
-- ---------------------------------------------------------------------
CREATE TABLE parking_zone (
    zone_id         SERIAL PRIMARY KEY,
    zone_code       TEXT NOT NULL UNIQUE,     -- short code, e.g. 'ADT', 'PHY'
    zone_name       TEXT NOT NULL,
    zone_type       zone_type NOT NULL,
    capacity        INT  NOT NULL CHECK (capacity > 0),
    description     TEXT,
    latitude        NUMERIC(9,6),
    longitude       NUMERIC(9,6),
    opening_time    TIME NOT NULL DEFAULT '06:00',
    closing_time    TIME NOT NULL DEFAULT '22:00',
    is_active       BOOLEAN NOT NULL DEFAULT TRUE
);

-- ---------------------------------------------------------------------
-- Individual parking slots inside a zone
-- ---------------------------------------------------------------------
CREATE TABLE parking_slot (
    slot_id         SERIAL PRIMARY KEY,
    zone_id         INT  NOT NULL REFERENCES parking_zone(zone_id) ON DELETE CASCADE,
    slot_code       TEXT NOT NULL,            -- e.g. 'L2-037' or 'B-14'
    level_or_row    TEXT NOT NULL,            -- floor (L1..L3) or row (A..C)
    slot_type       slot_type NOT NULL DEFAULT 'STANDARD',
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT slot_code_unique_in_zone UNIQUE (zone_id, slot_code)
);

-- ---------------------------------------------------------------------
-- Overhead occupancy sensors — exactly one per slot
-- ---------------------------------------------------------------------
CREATE TABLE sensor (
    sensor_id         SERIAL PRIMARY KEY,
    slot_id           INT  NOT NULL UNIQUE REFERENCES parking_slot(slot_id) ON DELETE CASCADE,
    serial_number     TEXT NOT NULL UNIQUE,
    model             TEXT NOT NULL,
    firmware_version  TEXT NOT NULL,
    installed_at      DATE NOT NULL,
    status            sensor_status NOT NULL DEFAULT 'ACTIVE',
    last_heartbeat_at TIMESTAMPTZ
);

-- Signals sent by a sensor (event-based: sent when the slot changes state,
-- plus a start-of-day status). Every row is simulated.
CREATE TABLE sensor_reading (
    reading_id      BIGSERIAL PRIMARY KEY,
    sensor_id       INT NOT NULL REFERENCES sensor(sensor_id) ON DELETE CASCADE,
    read_at         TIMESTAMPTZ NOT NULL,
    is_occupied     BOOLEAN NOT NULL,
    distance_cm     SMALLINT CHECK (distance_cm BETWEEN 0 AND 400), -- ultrasonic echo distance
    is_simulated    BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT one_reading_per_instant UNIQUE (sensor_id, read_at)
);
CREATE INDEX idx_sensor_reading_time ON sensor_reading (sensor_id, read_at DESC);

-- ---------------------------------------------------------------------
-- Which operators are allowed to update which zone (access model)
-- ---------------------------------------------------------------------
CREATE TABLE operator_zone_assignment (
    user_id      INT NOT NULL REFERENCES app_user(user_id) ON DELETE CASCADE,
    zone_id      INT NOT NULL REFERENCES parking_zone(zone_id) ON DELETE CASCADE,
    assigned_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, zone_id)
);

-- ---------------------------------------------------------------------
-- Availability reports = complete snapshots of a zone
-- ("at time X, zone Y had N spaces free"). This is the source of truth
-- for the driver view. Rejected reports are KEPT for auditing, with
-- the reason, but never shown to drivers.
-- ---------------------------------------------------------------------
CREATE TABLE availability_report (
    report_id           BIGSERIAL PRIMARY KEY,
    zone_id             INT NOT NULL REFERENCES parking_zone(zone_id),
    reported_by         INT NOT NULL REFERENCES app_user(user_id),
    available_count     INT NOT NULL,          -- validated by trigger (0..capacity)
    capacity_at_report  INT,                   -- copied from zone by trigger
    observed_at         TIMESTAMPTZ NOT NULL,  -- when the lot was looked at / counted
    received_at         TIMESTAMPTZ NOT NULL DEFAULT now(), -- when the system got it
    source              report_source NOT NULL,
    is_simulated        BOOLEAN NOT NULL DEFAULT TRUE,
    status              report_status,         -- set by trigger
    rejection_reason    TEXT,
    note                TEXT
);
CREATE INDEX idx_report_zone_accepted
    ON availability_report (zone_id, observed_at DESC)
    WHERE status = 'ACCEPTED';

-- Make "parking" the default schema and Bangkok the default time zone for
-- anyone who connects to this database (so the backend can write
-- SELECT * FROM parking_zone without the "parking." prefix).
DO $$ BEGIN
    EXECUTE format('ALTER DATABASE %I SET search_path = parking, public', current_database());
    EXECUTE format('ALTER DATABASE %I SET timezone = %L', current_database(), 'Asia/Bangkok');
END $$;
