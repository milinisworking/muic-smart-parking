-- =====================================================================
-- MUIC Smart Parking Locator — data rules (validation + freshness)
-- These live in the database so they are separate from the display.
-- =====================================================================
SET search_path = parking, public;

-- ---------------------------------------------------------------------
-- RULE SET 1: validating an incoming availability report
--   Checked in this order; first failure wins:
--   1. Reporter must be authorised for the zone
--        ADMIN               -> any zone
--        OPERATOR / SYSTEM   -> only zones they are assigned to
--        DRIVER / inactive   -> never
--   2. 0 <= available_count <= zone capacity
--   3. observed_at may not be in the future (2-minute clock tolerance)
--   4. observed_at must be NEWER than the latest accepted report for the
--      zone; an older (or same-time) report that arrives late is kept
--      for the audit log but does NOT replace the newer one.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_validate_availability_report()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_capacity     INT;
    v_role         user_role;
    v_active       BOOLEAN;
    v_assigned     BOOLEAN;
    v_latest_obs   TIMESTAMPTZ;
BEGIN
    -- Lock the zone row so two reports for the same zone are processed
    -- one at a time (prevents race conditions on "latest report").
    SELECT capacity INTO v_capacity
      FROM parking_zone WHERE zone_id = NEW.zone_id FOR UPDATE;

    NEW.capacity_at_report := v_capacity;
    NEW.status := 'ACCEPTED';
    NEW.rejection_reason := NULL;

    -- 1. Authorisation
    SELECT role, is_active INTO v_role, v_active
      FROM app_user WHERE user_id = NEW.reported_by;
    SELECT EXISTS (SELECT 1 FROM operator_zone_assignment
                    WHERE user_id = NEW.reported_by AND zone_id = NEW.zone_id)
      INTO v_assigned;

    IF NOT v_active
       OR v_role = 'DRIVER'
       OR (v_role IN ('OPERATOR', 'SYSTEM') AND NOT v_assigned) THEN
        NEW.status := 'REJECTED_UNAUTHORISED';
        NEW.rejection_reason := format('User %s (role %s, active=%s) may not update zone %s',
                                       NEW.reported_by, v_role, v_active, NEW.zone_id);
        RETURN NEW;
    END IF;

    -- 2. Count must be within 0..capacity
    IF NEW.available_count < 0 OR NEW.available_count > v_capacity THEN
        NEW.status := 'REJECTED_INVALID_COUNT';
        NEW.rejection_reason := format('available_count %s outside 0..%s',
                                       NEW.available_count, v_capacity);
        RETURN NEW;
    END IF;

    -- 3. No observations from the future
    IF NEW.observed_at > NEW.received_at + interval '2 minutes' THEN
        NEW.status := 'REJECTED_FUTURE_TIMESTAMP';
        NEW.rejection_reason := format('observed_at %s is after received_at %s',
                                       NEW.observed_at, NEW.received_at);
        RETURN NEW;
    END IF;

    -- 4. Out-of-order: must be newer than the latest accepted report
    SELECT max(observed_at) INTO v_latest_obs
      FROM availability_report
     WHERE zone_id = NEW.zone_id AND status = 'ACCEPTED';

    IF v_latest_obs IS NOT NULL AND NEW.observed_at <= v_latest_obs THEN
        NEW.status := 'REJECTED_OUT_OF_ORDER';
        NEW.rejection_reason := format('observed_at %s is not newer than latest accepted %s',
                                       NEW.observed_at, v_latest_obs);
    END IF;

    RETURN NEW;
END $$;

CREATE TRIGGER validate_availability_report
BEFORE INSERT ON availability_report
FOR EACH ROW EXECUTE FUNCTION trg_validate_availability_report();

-- Reports are an audit log: they may not be edited or deleted afterwards.
CREATE OR REPLACE FUNCTION trg_reports_are_append_only()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'availability_report is append-only; submit a new report instead';
END $$;

CREATE TRIGGER reports_are_append_only
BEFORE UPDATE OR DELETE ON availability_report
FOR EACH ROW EXECUTE FUNCTION trg_reports_are_append_only();

-- ---------------------------------------------------------------------
-- RULE SET 2: freshness and status for each zone
--   p_now is a parameter (a "controlled clock") so tests are repeatable.
--   Only reports the system had received by p_now are considered.
--
--   freshness:  FRESH   age <= threshold (default 10 min)
--               STALE   age >  threshold
--               UNKNOWN no accepted report at all
--   status:     AVAILABLE  fresh, more than 10% of capacity free
--               LIMITED    fresh, 1 space up to 10% of capacity free
--               FULL       fresh, 0 spaces free
--               STALE      last report too old -> do NOT claim full/free
--               UNKNOWN    never reported
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION zone_availability(p_now TIMESTAMPTZ DEFAULT now())
RETURNS TABLE (
    zone_id            INT,
    zone_code          TEXT,
    zone_name          TEXT,
    capacity           INT,
    available_count    INT,
    observed_at        TIMESTAMPTZ,
    source             report_source,
    is_simulated       BOOLEAN,
    age_minutes        NUMERIC,
    freshness          TEXT,
    availability_status TEXT
) LANGUAGE sql STABLE AS $$
    WITH threshold AS (
        SELECT (setting_value || ' minutes')::interval AS max_age
          FROM system_setting WHERE setting_key = 'freshness_threshold_minutes'
    ),
    latest AS (
        SELECT DISTINCT ON (r.zone_id) r.*
          FROM availability_report r
         WHERE r.status = 'ACCEPTED'
           AND r.received_at <= p_now
           AND r.observed_at <= p_now
         ORDER BY r.zone_id, r.observed_at DESC
    )
    SELECT z.zone_id, z.zone_code, z.zone_name, z.capacity,
           l.available_count, l.observed_at, l.source, l.is_simulated,
           round(extract(epoch FROM (p_now - l.observed_at)) / 60.0, 1),
           CASE WHEN l.report_id IS NULL                   THEN 'UNKNOWN'
                WHEN p_now - l.observed_at > t.max_age     THEN 'STALE'
                ELSE 'FRESH' END,
           CASE WHEN l.report_id IS NULL                   THEN 'UNKNOWN'
                WHEN p_now - l.observed_at > t.max_age     THEN 'STALE'
                WHEN l.available_count = 0                 THEN 'FULL'
                WHEN l.available_count <= ceil(z.capacity * 0.10) THEN 'LIMITED'
                ELSE 'AVAILABLE' END
      FROM parking_zone z
      CROSS JOIN threshold t
      LEFT JOIN latest l ON l.zone_id = z.zone_id
     WHERE z.is_active
     ORDER BY z.zone_id;
$$;

-- Convenience view for "right now" (backend can just SELECT * FROM it)
CREATE OR REPLACE VIEW v_zone_availability_now AS
SELECT * FROM zone_availability(now());

-- ---------------------------------------------------------------------
-- RULE SET 3: recommend another zone
--   Only recommends a zone whose information is FRESH and shows at least
--   one free space. Returns no rows when no reliable alternative is known
--   (the UI should then say "No reliable alternative is known").
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION recommend_alternative(p_current_zone_code TEXT,
                                                 p_now TIMESTAMPTZ DEFAULT now())
RETURNS TABLE (zone_code TEXT, zone_name TEXT, available_count INT,
               observed_at TIMESTAMPTZ, age_minutes NUMERIC)
LANGUAGE sql STABLE AS $$
    SELECT a.zone_code, a.zone_name, a.available_count, a.observed_at, a.age_minutes
      FROM zone_availability(p_now) a
     WHERE a.zone_code <> p_current_zone_code
       AND a.freshness = 'FRESH'
       AND a.available_count > 0
     ORDER BY a.available_count DESC
     LIMIT 1;
$$;

-- ---------------------------------------------------------------------
-- Helper: what do the (simulated) sensors say about a zone at a time?
-- Used to cross-check snapshot reports; not shown to drivers directly.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION sensor_occupancy(p_zone_code TEXT, p_at TIMESTAMPTZ)
RETURNS TABLE (zone_code TEXT, slots INT, sensors_reporting INT,
               occupied INT, free INT, no_signal INT)
LANGUAGE sql STABLE AS $$
    WITH last_reading AS (
        SELECT DISTINCT ON (sr.sensor_id) sr.sensor_id, sr.is_occupied
          FROM sensor_reading sr
         WHERE sr.read_at <= p_at
         ORDER BY sr.sensor_id, sr.read_at DESC
    )
    SELECT z.zone_code,
           count(*)::int,
           count(lr.sensor_id)::int,
           count(*) FILTER (WHERE lr.is_occupied)::int,
           count(*) FILTER (WHERE lr.is_occupied = FALSE)::int,
           count(*) FILTER (WHERE lr.sensor_id IS NULL)::int
      FROM parking_zone z
      JOIN parking_slot s ON s.zone_id = z.zone_id
      JOIN sensor se      ON se.slot_id = s.slot_id
      LEFT JOIN last_reading lr ON lr.sensor_id = se.sensor_id
     WHERE z.zone_code = p_zone_code
     GROUP BY z.zone_code;
$$;
