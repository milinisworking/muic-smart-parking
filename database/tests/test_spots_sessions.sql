-- =====================================================================
-- Tests for per-spot reports and parking sessions (04_spots_sessions.sql).
-- Runs inside a transaction and ROLLS BACK, so the seed data is untouched.
-- Uses its own test zone + a controlled clock (no dependence on now()).
-- Any failure stops the script with "TEST FAILED: ...".
--   psql -v ON_ERROR_STOP=1 -f database/tests/test_spots_sessions.sql
-- =====================================================================
SET search_path = parking, public;
SET TIME ZONE 'Asia/Bangkok';
\set QUIET on
BEGIN;

-- Fixtures: one zone with 3 spots (T-01..T-03), a second zone with 1 spot,
-- one operator per zone, two drivers.
INSERT INTO parking_zone (zone_code, zone_name, zone_type, capacity) VALUES
  ('TSA', 'Test Spot Zone A', 'OPEN_AIR', 3),
  ('TSB', 'Test Spot Zone B', 'OPEN_AIR', 1);
INSERT INTO parking_slot (zone_id, slot_code, level_or_row)
SELECT z.zone_id, s.code, 'T' FROM parking_zone z,
       (VALUES ('T-01'), ('T-02'), ('T-03')) s(code) WHERE z.zone_code = 'TSA';
INSERT INTO parking_slot (zone_id, slot_code, level_or_row)
SELECT zone_id, 'U-01', 'U' FROM parking_zone WHERE zone_code = 'TSB';
INSERT INTO app_user (full_name, email, role, affiliation) VALUES
  ('Spot Operator A', 'sop.a@test.mock', 'OPERATOR', 'SECURITY'),
  ('Spot Operator B', 'sop.b@test.mock', 'OPERATOR', 'SECURITY'),
  ('Spot Driver 1',   'sdrv1@test.mock', 'DRIVER',   'STUDENT'),
  ('Spot Driver 2',   'sdrv2@test.mock', 'DRIVER',   'STUDENT');
INSERT INTO operator_zone_assignment (user_id, zone_id)
SELECT u.user_id, z.zone_id FROM app_user u, parking_zone z
 WHERE (u.email = 'sop.a@test.mock' AND z.zone_code = 'TSA')
    OR (u.email = 'sop.b@test.mock' AND z.zone_code = 'TSB');

-- Helpers -------------------------------------------------------------
CREATE FUNCTION pg_temp.uid(p_email TEXT) RETURNS INT LANGUAGE sql AS
$$ SELECT user_id FROM app_user WHERE email = p_email $$;
CREATE FUNCTION pg_temp.slot(p_code TEXT) RETURNS INT LANGUAGE sql AS
$$ SELECT s.slot_id FROM parking_slot s JOIN parking_zone z USING (zone_id)
    WHERE z.zone_code IN ('TSA', 'TSB') AND s.slot_code = p_code $$;

-- Submit a spot report with an explicit observed/received time; return its status.
CREATE FUNCTION pg_temp.report(p_code TEXT, p_email TEXT, p_state TEXT,
                               p_observed TIMESTAMPTZ, p_received TIMESTAMPTZ)
RETURNS spot_report_status LANGUAGE sql AS $$
    INSERT INTO spot_report (slot_id, reported_by, reported_state, observed_at, received_at, source)
    VALUES (pg_temp.slot(p_code), pg_temp.uid(p_email), p_state::spot_state, p_observed, p_received, 'TEST_FIXTURE')
    RETURNING status;
$$;

CREATE FUNCTION pg_temp.check(ok BOOLEAN, name TEXT) RETURNS TEXT
LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS NOT TRUE THEN RAISE EXCEPTION 'TEST FAILED: %', name; END IF;
    RETURN 'PASS  ' || name;
END $$;

-- Run a statement and check that it fails with the expected SQLSTATE.
CREATE FUNCTION pg_temp.fails_with(p_sql TEXT, p_code TEXT, name TEXT) RETURNS TEXT
LANGUAGE plpgsql AS $$
BEGIN
    BEGIN
        EXECUTE p_sql;
    EXCEPTION WHEN OTHERS THEN
        IF SQLSTATE = p_code THEN RETURN 'PASS  ' || name; END IF;
        RAISE EXCEPTION 'TEST FAILED: % (got % %)', name, SQLSTATE, SQLERRM;
    END;
    RAISE EXCEPTION 'TEST FAILED: % (no error raised)', name;
END $$;

CREATE FUNCTION pg_temp.spot(p_code TEXT, p_now TIMESTAMPTZ) RETURNS TEXT LANGUAGE sql AS
$$ SELECT spot_status FROM spot_inventory(p_now) WHERE slot_id = pg_temp.slot(p_code) $$;
CREATE FUNCTION pg_temp.zone(p_code TEXT, p_now TIMESTAMPTZ) RETURNS TEXT LANGUAGE sql AS
$$ SELECT availability_status FROM zone_spot_availability(p_now) WHERE zone_code = p_code $$;
CREATE FUNCTION pg_temp.free(p_code TEXT, p_now TIMESTAMPTZ) RETURNS INT LANGUAGE sql AS
$$ SELECT available_count FROM zone_spot_availability(p_now) WHERE zone_code = p_code $$;
CREATE FUNCTION pg_temp.session_status(p_email TEXT) RETURNS TEXT LANGUAGE sql AS
$$ SELECT status::text FROM parking_session WHERE driver_id = pg_temp.uid(p_email)
    ORDER BY session_id DESC LIMIT 1 $$;

\set QUIET off
\pset tuples_only on
\pset format unaligned

-- 1. Nothing reported yet ---------------------------------------------
SELECT pg_temp.check(pg_temp.spot('T-01', '2030-01-07 08:00+07') = 'UNKNOWN',
                     '01 never-reported spot is UNKNOWN');
SELECT pg_temp.check(pg_temp.zone('TSA', '2030-01-07 08:00+07') = 'UNKNOWN',
                     '02 zone with no spot reports is UNKNOWN, not FULL');

-- 2. Report validation ------------------------------------------------
SELECT pg_temp.check(pg_temp.report('T-01', 'sop.a@test.mock', 'AVAILABLE',
                     '2030-01-07 08:00+07', '2030-01-07 08:00:10+07') = 'ACCEPTED',
                     '03 assigned operator report is accepted');
SELECT pg_temp.check(pg_temp.report('T-02', 'sdrv1@test.mock', 'AVAILABLE',
                     '2030-01-07 08:00+07', '2030-01-07 08:00:10+07') = 'REJECTED_UNAUTHORISED',
                     '04 driver cannot report a spot');
SELECT pg_temp.check(pg_temp.report('T-02', 'sop.b@test.mock', 'AVAILABLE',
                     '2030-01-07 08:00+07', '2030-01-07 08:00:10+07') = 'REJECTED_UNAUTHORISED',
                     '05 operator cannot report a spot in a zone they are not assigned to');
UPDATE app_user SET is_active = FALSE WHERE email = 'sop.a@test.mock';
SELECT pg_temp.check(pg_temp.report('T-02', 'sop.a@test.mock', 'AVAILABLE',
                     '2030-01-07 08:00+07', '2030-01-07 08:00:10+07') = 'REJECTED_UNAUTHORISED',
                     '06 deactivated operator cannot report');
UPDATE app_user SET is_active = TRUE WHERE email = 'sop.a@test.mock';
SELECT pg_temp.check(pg_temp.report('T-02', 'sop.a@test.mock', 'AVAILABLE',
                     '2030-01-07 08:30+07', '2030-01-07 08:01+07') = 'REJECTED_FUTURE_TIMESTAMP',
                     '07 observation time in the future is rejected');
SELECT pg_temp.check(pg_temp.report('T-01', 'sop.a@test.mock', 'OCCUPIED',
                     '2030-01-07 07:59+07', '2030-01-07 08:01+07') = 'REJECTED_OUT_OF_ORDER',
                     '08 older report arriving late is rejected');
SELECT pg_temp.check(pg_temp.report('T-01', 'sop.a@test.mock', 'OCCUPIED',
                     '2030-01-07 08:00+07', '2030-01-07 08:01+07') = 'REJECTED_OUT_OF_ORDER',
                     '09 report with the same observation time is rejected');
SELECT pg_temp.check(pg_temp.spot('T-01', '2030-01-07 08:02+07') = 'AVAILABLE',
                     '10 rejected reports never change what drivers see');

-- 3. Freshness with a controlled clock (threshold 10 min) ----------------
SELECT pg_temp.check(pg_temp.spot('T-01', '2030-01-07 08:10+07') = 'AVAILABLE',
                     '11 exactly 10 min old is still fresh');
SELECT pg_temp.check(pg_temp.spot('T-01', '2030-01-07 08:10:01+07') = 'STALE',
                     '12 10 min 1 s old becomes STALE');
SELECT pg_temp.check(pg_temp.spot('T-01', '2030-01-07 07:59:59+07') = 'UNKNOWN',
                     '13 report received later is not visible earlier');

-- 4. Zone totals come from spot reports; missing/old data is never FULL --
SELECT pg_temp.check(pg_temp.report('T-02', 'sop.a@test.mock', 'OCCUPIED',
                     '2030-01-07 08:01+07', '2030-01-07 08:01:10+07') = 'ACCEPTED',
                     '14 T-02 reported occupied');
SELECT pg_temp.check(pg_temp.free('TSA', '2030-01-07 08:02+07') = 1
                     AND pg_temp.zone('TSA', '2030-01-07 08:02+07') = 'LIMITED',
                     '15 zone count equals the number of AVAILABLE spots');
SELECT pg_temp.check(pg_temp.report('T-01', 'sop.a@test.mock', 'OCCUPIED',
                     '2030-01-07 08:02+07', '2030-01-07 08:02:10+07') = 'ACCEPTED',
                     '16 T-01 becomes occupied');
SELECT pg_temp.check(pg_temp.zone('TSA', '2030-01-07 08:03+07') = 'UNKNOWN',
                     '17 no free spot but T-03 never reported -> UNKNOWN, not FULL');
SELECT pg_temp.check(pg_temp.report('T-03', 'sop.a@test.mock', 'OCCUPIED',
                     '2030-01-07 08:03+07', '2030-01-07 08:03:10+07') = 'ACCEPTED',
                     '18 T-03 reported occupied');
SELECT pg_temp.check(pg_temp.zone('TSA', '2030-01-07 08:04+07') = 'FULL',
                     '19 every spot fresh and occupied -> FULL');
SELECT pg_temp.check(pg_temp.zone('TSA', '2030-01-07 08:11:30+07') = 'STALE',
                     '20 some spots old and none free -> STALE, not FULL');

-- 5. Starting a session ------------------------------------------------
SELECT pg_temp.check(pg_temp.report('T-01', 'sop.a@test.mock', 'AVAILABLE',
                     '2030-01-07 08:05+07', '2030-01-07 08:05:10+07') = 'ACCEPTED',
                     '21 T-01 available again');
SELECT pg_temp.fails_with($$ SELECT start_session(pg_temp.uid('sop.a@test.mock'), pg_temp.slot('T-01'), '2030-01-07 08:06+07') $$,
                          'PS001', '22 an operator cannot start a driver session');
SELECT pg_temp.fails_with($$ SELECT start_session(pg_temp.uid('sdrv1@test.mock'), pg_temp.slot('T-02'), '2030-01-07 08:06+07') $$,
                          'PS003', '23 an OCCUPIED spot cannot be chosen');
SELECT pg_temp.fails_with($$ SELECT start_session(pg_temp.uid('sdrv1@test.mock'), pg_temp.slot('U-01'), '2030-01-07 08:06+07') $$,
                          'PS003', '24 an UNKNOWN spot cannot be chosen');
SELECT pg_temp.fails_with($$ SELECT start_session(pg_temp.uid('sdrv1@test.mock'), pg_temp.slot('T-01'), '2030-01-07 08:20+07') $$,
                          'PS003', '25 a STALE spot cannot be chosen');
SELECT pg_temp.check((SELECT status = 'ACTIVE' FROM start_session(pg_temp.uid('sdrv1@test.mock'),
                                                                  pg_temp.slot('T-01'), '2030-01-07 08:06+07')),
                     '26 driver 1 starts a session on a fresh AVAILABLE spot');
SELECT pg_temp.check(pg_temp.spot('T-01', '2030-01-07 08:07+07') = 'IN_SESSION'
                     AND pg_temp.free('TSA', '2030-01-07 08:07+07') = 0,
                     '27 the spot shows IN_SESSION and leaves the zone count');
SELECT pg_temp.fails_with($$ SELECT start_session(pg_temp.uid('sdrv2@test.mock'), pg_temp.slot('T-01'), '2030-01-07 08:07+07') $$,
                          'PS004', '28 a second driver cannot take the same spot');
SELECT pg_temp.check(pg_temp.report('U-01', 'sop.b@test.mock', 'AVAILABLE',
                     '2030-01-07 08:06+07', '2030-01-07 08:06:10+07') = 'ACCEPTED',
                     '29 U-01 available');
SELECT pg_temp.fails_with($$ SELECT start_session(pg_temp.uid('sdrv1@test.mock'), pg_temp.slot('U-01'), '2030-01-07 08:07+07') $$,
                          'PS005', '30 a driver cannot hold two unfinished sessions');
SELECT pg_temp.fails_with($$ INSERT INTO parking_session (driver_id, slot_id, started_at)
                             VALUES (pg_temp.uid('sdrv2@test.mock'), pg_temp.slot('T-01'), '2030-01-07 08:07+07') $$,
                          '23505', '31 the unique index blocks a second session on a spot even without the function');

-- 6. Operator reports while a session is open ----------------------------
SELECT pg_temp.check(pg_temp.report('T-01', 'sop.a@test.mock', 'OCCUPIED',
                     '2030-01-07 08:08+07', '2030-01-07 08:08:10+07') = 'ACCEPTED',
                     '32a an Occupied report on a held spot is accepted');
SELECT pg_temp.check(pg_temp.session_status('sdrv1@test.mock') = 'ACTIVE',
                     '32b ... and does not end the session');
SELECT pg_temp.check(pg_temp.report('T-01', 'sop.a@test.mock', 'AVAILABLE',
                     '2030-01-07 08:08:30+07', '2030-01-07 08:09+07') = 'ACCEPTED',
                     '33 an Available report is accepted');
-- 08:08:30 is after the 08:06 start, so it releases the session.
SELECT pg_temp.check((SELECT status = 'COMPLETED' AND completion = 'OPERATOR_RELEASED'
                             AND completed_by = pg_temp.uid('sop.a@test.mock')
                             AND completed_by_report IS NOT NULL
                             AND payment_declared_at = '2030-01-07 08:09+07'
                             AND fee_baht = 0  -- 08:06 -> 08:08:30 is inside the free first 5 minutes
                        FROM parking_session WHERE driver_id = pg_temp.uid('sdrv1@test.mock')),
                     '34 operator Available report closes the session as OPERATOR_RELEASED with who/when');
SELECT pg_temp.check(pg_temp.spot('T-01', '2030-01-07 08:09:30+07') = 'AVAILABLE',
                     '35 the released spot is AVAILABLE again');

-- An Available report observed BEFORE the session started must not end it.
SELECT pg_temp.check((SELECT status = 'ACTIVE' FROM start_session(pg_temp.uid('sdrv2@test.mock'),
                                                                  pg_temp.slot('T-01'), '2030-01-07 08:10+07')),
                     '36 driver 2 starts a session on the released spot');
SELECT pg_temp.check(pg_temp.report('T-01', 'sop.a@test.mock', 'AVAILABLE',
                     '2030-01-07 08:09:45+07', '2030-01-07 08:11+07') = 'ACCEPTED',
                     '37a an Available report observed before the session started is accepted');
SELECT pg_temp.check(pg_temp.session_status('sdrv2@test.mock') = 'ACTIVE',
                     '37b ... and does not end it');
SELECT pg_temp.check(pg_temp.spot('T-01', '2030-01-07 08:11:30+07') = 'IN_SESSION',
                     '38 a session wins over a conflicting Available report');

-- 7. Driver completion and demo fee --------------------------------------
SELECT pg_temp.fails_with($$ SELECT confirm_session_payment(pg_temp.uid('sdrv2@test.mock'), '2030-01-07 09:00+07') $$,
                          'PS007', '39 payment cannot be confirmed before Stop');
SELECT pg_temp.check((SELECT status = 'PAYMENT_PENDING' AND fee_baht = 20
                        FROM stop_session(pg_temp.uid('sdrv2@test.mock'), '2030-01-07 09:10+07')),
                     '40 exactly one hour costs one hour (20 baht)');
SELECT pg_temp.check((SELECT stopped_at = '2030-01-07 09:10+07'
                        FROM stop_session(pg_temp.uid('sdrv2@test.mock'), '2030-01-07 09:30+07')),
                     '41 pressing Stop twice keeps the first stop time');
SELECT pg_temp.check(pg_temp.spot('T-01', '2030-01-07 09:15+07') = 'IN_SESSION',
                     '42 the spot stays held while payment is pending');
SELECT pg_temp.check((SELECT status = 'COMPLETED' AND completion = 'DRIVER_SELF_CONFIRMED'
                             AND completed_by = pg_temp.uid('sdrv2@test.mock')
                             AND payment_declared_at = '2030-01-07 09:16+07'
                        FROM confirm_session_payment(pg_temp.uid('sdrv2@test.mock'), '2030-01-07 09:16+07')),
                     '43 driver self-confirmation completes the session and records who/when');
-- T-01's last operator report (08:09:45) is over an hour old, but the driver just finished.
SELECT pg_temp.check(pg_temp.spot('T-01', '2030-01-07 09:17+07') = 'AVAILABLE',
                     '43b a spot freed by the driver is fresh AVAILABLE at once, not STALE');
SELECT pg_temp.check(pg_temp.zone('TSA', '2030-01-07 09:17+07') IN ('AVAILABLE', 'LIMITED')
                     AND pg_temp.free('TSA', '2030-01-07 09:17+07') = 1,
                     '43c the zone total counts the freed spot immediately');
SELECT pg_temp.check((SELECT status = 'ACTIVE' FROM start_session(pg_temp.uid('sdrv2@test.mock'),
                                                                  pg_temp.slot('T-01'), '2030-01-07 09:18+07')),
                     '43d another session can start on the freed spot right away');
SELECT pg_temp.check((SELECT status = 'PAYMENT_PENDING' FROM stop_session(pg_temp.uid('sdrv2@test.mock'), '2030-01-07 09:19+07')),
                     '43e driver 2 stops the new session');
SELECT pg_temp.check((SELECT status = 'COMPLETED' FROM confirm_session_payment(pg_temp.uid('sdrv2@test.mock'), '2030-01-07 09:20+07')),
                     '43f driver 2 completes again');
SELECT pg_temp.fails_with($$ SELECT stop_session(pg_temp.uid('sdrv2@test.mock'), '2030-01-07 09:21+07') $$,
                          'PS006', '44 no unfinished session after completion');
SELECT pg_temp.check(demo_fee('2030-01-07 08:00+07', '2030-01-07 09:00:01+07') = 40
                     AND demo_fee('2030-01-07 08:00+07', '2030-01-07 08:00+07') = 0,
                     '45 fee is per started hour; the first 5 minutes are free (details: test_demo_fee.sql)');

-- 8. Audit protection ------------------------------------------------------
SELECT pg_temp.fails_with($$ UPDATE spot_report SET reported_state = 'OCCUPIED' $$,
                          'P0001', '46 spot reports cannot be edited');
SELECT pg_temp.fails_with($$ DELETE FROM parking_session $$,
                          'P0001', '47 sessions cannot be deleted');
SELECT pg_temp.fails_with($$ UPDATE parking_session SET fee_baht = 0
                              WHERE driver_id = pg_temp.uid('sdrv2@test.mock') $$,
                          'P0001', '48 a completed session cannot be changed');

-- 9. Demo data helper never releases a held spot ---------------------------
SELECT pg_temp.check((SELECT status = 'ACTIVE' FROM start_session(pg_temp.uid('sdrv1@test.mock'),
                                                                  pg_temp.slot('U-01'), '2030-01-07 08:12+07')),
                     '49 driver 1 holds U-01');
SELECT pg_temp.check((SELECT sum(accepted) > 0 FROM simulate_spot_reports('2030-01-07 08:13+07', 0.0)),
                     '50a seed:spots inserts accepted simulated reports');
SELECT pg_temp.check(pg_temp.session_status('sdrv1@test.mock') = 'ACTIVE'
                     AND NOT EXISTS (SELECT 1 FROM spot_report
                                      WHERE slot_id = pg_temp.slot('U-01')
                                        AND observed_at > '2030-01-07 08:12+07'),
                     '50 seed:spots skips spots held by a session');
SELECT pg_temp.check(pg_temp.spot('T-02', '2030-01-07 08:13+07') = 'AVAILABLE',
                     '51 seed:spots gives free spots fresh simulated reports');

SELECT 'ALL TESTS PASSED';
ROLLBACK;
