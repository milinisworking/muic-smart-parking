-- =====================================================================
-- Edge cases for per-spot reports and parking sessions (04_spots_sessions.sql):
-- exact boundaries, rejected actions leaving no side effects, history with a
-- controlled clock, constraints, consistency invariants and seed layout.
-- Runs inside a transaction and ROLLS BACK, so the seed data is untouched.
--   psql -v ON_ERROR_STOP=1 -f database/tests/test_spots_edge_cases.sql
-- =====================================================================
SET search_path = parking, public;
SET TIME ZONE 'Asia/Bangkok';
\set QUIET on
BEGIN;

-- Fixtures: zone TEA (10 spots E-01..E-10), zone TEB (3 spots F-01..F-03).
INSERT INTO parking_zone (zone_code, zone_name, zone_type, capacity) VALUES
  ('TEA', 'Edge Zone A', 'OPEN_AIR', 10),
  ('TEB', 'Edge Zone B', 'OPEN_AIR', 3);
INSERT INTO parking_slot (zone_id, slot_code, level_or_row)
SELECT z.zone_id, format('E-%s', lpad(n::text, 2, '0')), 'E'
  FROM parking_zone z, generate_series(1, 10) n WHERE z.zone_code = 'TEA';
INSERT INTO parking_slot (zone_id, slot_code, level_or_row)
SELECT z.zone_id, format('F-%s', lpad(n::text, 2, '0')), 'F'
  FROM parking_zone z, generate_series(1, 3) n WHERE z.zone_code = 'TEB';
INSERT INTO app_user (full_name, email, role, affiliation, is_active) VALUES
  ('Edge Operator', 'eop@test.mock',  'OPERATOR', 'SECURITY', TRUE),
  ('Edge Admin',    'eadm@test.mock', 'ADMIN',    'STAFF',    TRUE),
  ('Edge Gateway',  'esys@test.mock', 'SYSTEM',   'SYSTEM',   TRUE),
  ('Edge Driver 1', 'ed1@test.mock',  'DRIVER',   'STUDENT',  TRUE),
  ('Edge Driver 2', 'ed2@test.mock',  'DRIVER',   'STUDENT',  TRUE),
  ('Edge Driver 3', 'ed3@test.mock',  'DRIVER',   'STUDENT',  TRUE),
  ('Edge Driver 4', 'ed4@test.mock',  'DRIVER',   'STUDENT',  FALSE);
INSERT INTO operator_zone_assignment (user_id, zone_id)
SELECT u.user_id, z.zone_id FROM app_user u, parking_zone z
 WHERE u.email IN ('eop@test.mock', 'esys@test.mock') AND z.zone_code = 'TEA';

-- Helpers -------------------------------------------------------------
CREATE FUNCTION pg_temp.uid(p_email TEXT) RETURNS INT LANGUAGE sql AS
$$ SELECT user_id FROM app_user WHERE email = p_email $$;
CREATE FUNCTION pg_temp.slot(p_code TEXT) RETURNS INT LANGUAGE sql AS
$$ SELECT s.slot_id FROM parking_slot s JOIN parking_zone z USING (zone_id)
    WHERE z.zone_code IN ('TEA', 'TEB') AND s.slot_code = p_code $$;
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
CREATE FUNCTION pg_temp.last_session(p_email TEXT) RETURNS parking_session LANGUAGE sql AS
$$ SELECT * FROM parking_session WHERE driver_id = pg_temp.uid(p_email) ORDER BY session_id DESC LIMIT 1 $$;
CREATE FUNCTION pg_temp.start(p_email TEXT, p_code TEXT, p_now TIMESTAMPTZ) RETURNS TEXT LANGUAGE sql AS
$$ SELECT status::text FROM start_session(pg_temp.uid(p_email), pg_temp.slot(p_code), p_now) $$;

\set QUIET off
\pset tuples_only on
\pset format unaligned

-- 1. Who may report -----------------------------------------------------
SELECT pg_temp.check(pg_temp.report('F-01', 'eadm@test.mock', 'AVAILABLE',
                     '2030-03-04 08:00+07', '2030-03-04 08:00:10+07') = 'ACCEPTED',
                     'E01 an admin may report a spot in any zone, assigned or not');
SELECT pg_temp.check(pg_temp.report('E-10', 'esys@test.mock', 'AVAILABLE',
                     '2030-03-04 08:00+07', '2030-03-04 08:00:10+07') = 'ACCEPTED',
                     'E02 a SYSTEM account may report in its assigned zone');
SELECT pg_temp.check(pg_temp.report('F-02', 'esys@test.mock', 'AVAILABLE',
                     '2030-03-04 08:00+07', '2030-03-04 08:00:10+07') = 'REJECTED_UNAUTHORISED',
                     'E03 a SYSTEM account may not report outside its assigned zone');

-- 2. Future-time tolerance boundary (2 minutes) ---------------------------
SELECT pg_temp.check(pg_temp.report('E-02', 'eop@test.mock', 'AVAILABLE',
                     '2030-03-04 08:02+07', '2030-03-04 08:00+07') = 'ACCEPTED',
                     'E04 exactly 2 min ahead of the server clock is tolerated');
SELECT pg_temp.check(pg_temp.report('E-03', 'eop@test.mock', 'AVAILABLE',
                     '2030-03-04 08:02:01+07', '2030-03-04 08:00+07') = 'REJECTED_FUTURE_TIMESTAMP',
                     'E05 2 min 1 s ahead is rejected');

-- 3. Rejected reports have no side effects on sessions ---------------------
SELECT pg_temp.report('E-01', 'eop@test.mock', 'AVAILABLE', '2030-03-04 08:01+07', '2030-03-04 08:01:10+07') = 'ACCEPTED' AS setup_e01;
SELECT pg_temp.report('E-04', 'eop@test.mock', 'AVAILABLE', '2030-03-04 08:00+07', '2030-03-04 08:00:10+07') = 'ACCEPTED' AS setup_e04;
SELECT pg_temp.check(pg_temp.start('ed1@test.mock', 'E-01', '2030-03-04 08:05+07') = 'ACTIVE',
                     'E06 driver 1 holds E-01');
CREATE TEMP TABLE before_snapshot AS SELECT * FROM parking_session;
SELECT pg_temp.check(pg_temp.report('E-01', 'ed2@test.mock', 'AVAILABLE',
                     '2030-03-04 08:06+07', '2030-03-04 08:06:10+07') = 'REJECTED_UNAUTHORISED',
                     'E07a a driver''s Available report is stored as rejected');
SELECT pg_temp.check(NOT EXISTS (SELECT * FROM parking_session EXCEPT SELECT * FROM before_snapshot)
                     AND NOT EXISTS (SELECT * FROM before_snapshot EXCEPT SELECT * FROM parking_session)
                     AND pg_temp.spot('E-01', '2030-03-04 08:07+07') = 'IN_SESSION',
                     'E07b ... and it changed no session (stored data identical)');
SELECT pg_temp.check(pg_temp.report('E-01', 'eop@test.mock', 'OCCUPIED',
                     '2030-03-04 08:10+07', '2030-03-04 08:10:10+07') = 'ACCEPTED',
                     'E08 operator confirms E-01 occupied');
DELETE FROM before_snapshot; INSERT INTO before_snapshot SELECT * FROM parking_session;
SELECT pg_temp.check(pg_temp.report('E-01', 'eop@test.mock', 'AVAILABLE',
                     '2030-03-04 08:08+07', '2030-03-04 08:11+07') = 'REJECTED_OUT_OF_ORDER',
                     'E09a an Available report observed after the start but older than the latest is rejected');
SELECT pg_temp.check(NOT EXISTS (SELECT * FROM parking_session EXCEPT SELECT * FROM before_snapshot)
                     AND NOT EXISTS (SELECT * FROM before_snapshot EXCEPT SELECT * FROM parking_session)
                     AND (pg_temp.last_session('ed1@test.mock')).status = 'ACTIVE',
                     'E09b ... and does not release the session');

-- 4. Release boundary: observed exactly at the session start ---------------
SELECT pg_temp.check(pg_temp.start('ed2@test.mock', 'E-04', '2030-03-04 08:05+07') = 'ACTIVE',
                     'E10 driver 2 holds E-04 from 08:05');
SELECT pg_temp.check(pg_temp.report('E-04', 'eop@test.mock', 'AVAILABLE',
                     '2030-03-04 08:05+07', '2030-03-04 08:12+07') = 'ACCEPTED',
                     'E11a an Available report observed exactly at the start time is accepted');
SELECT pg_temp.check((pg_temp.last_session('ed2@test.mock')).status = 'ACTIVE',
                     'E11b ... but does not release the session');
SELECT pg_temp.check(pg_temp.report('E-04', 'eop@test.mock', 'AVAILABLE',
                     '2030-03-04 08:05:01+07', '2030-03-04 08:12:30+07') = 'ACCEPTED',
                     'E12a an Available report observed one second after the start is accepted');
SELECT pg_temp.check((pg_temp.last_session('ed2@test.mock')).completion = 'OPERATOR_RELEASED',
                     'E12b ... and releases the session');

-- 5. After a release: new sessions and history ------------------------------
SELECT pg_temp.report('E-05', 'eop@test.mock', 'AVAILABLE', '2030-03-04 08:13+07', '2030-03-04 08:13:10+07') = 'ACCEPTED' AS setup_e05;
SELECT pg_temp.check(pg_temp.start('ed2@test.mock', 'E-05', '2030-03-04 08:14+07') = 'ACTIVE',
                     'E13 a released driver may start a new session');
SELECT pg_temp.check(pg_temp.start('ed3@test.mock', 'E-04', '2030-03-04 08:15+07') = 'ACTIVE',
                     'E14a a new driver takes the released spot');
SELECT pg_temp.check((SELECT count(*) FROM parking_session WHERE slot_id = pg_temp.slot('E-04')) = 2
                     AND (SELECT count(*) FROM parking_session WHERE slot_id = pg_temp.slot('E-04') AND status <> 'COMPLETED') = 1,
                     'E14b the spot now has two sessions: the released one kept as history, one open');

-- 6. Operator release while payment is pending keeps the driver's fee ------
SELECT pg_temp.check((SELECT fee_baht = 40 FROM stop_session(pg_temp.uid('ed3@test.mock'), '2030-03-04 09:30+07')),
                     'E15 1 h 15 min costs two started hours (40 baht)');
SELECT pg_temp.check(pg_temp.report('E-04', 'eop@test.mock', 'AVAILABLE',
                     '2030-03-04 09:40+07', '2030-03-04 09:40:10+07') = 'ACCEPTED',
                     'E16a operator reports E-04 Available while payment is pending');
SELECT pg_temp.check((SELECT completion = 'OPERATOR_RELEASED' AND fee_baht = 40
                                 AND stopped_at = '2030-03-04 09:30+07'
                            FROM pg_temp.last_session('ed3@test.mock')),
                     'E16b the release keeps the driver''s stop time and fee');

-- 7. Clock skew on Stop -------------------------------------------------------
SELECT pg_temp.check((SELECT stopped_at = '2030-03-04 08:14+07' AND fee_baht = 0
                        FROM stop_session(pg_temp.uid('ed2@test.mock'), '2030-03-04 08:13+07')),
                     'E17 a stop time before the start is clamped to the start (free first minutes: ฿0)');
SELECT pg_temp.check((SELECT status = 'COMPLETED' FROM confirm_session_payment(pg_temp.uid('ed2@test.mock'), '2030-03-04 08:20+07')),
                     'E18 driver 2 completes');

-- 8. Constraints and guards -------------------------------------------------
SELECT pg_temp.check((SELECT status = 'PAYMENT_PENDING' FROM stop_session(pg_temp.uid('ed1@test.mock'), '2030-03-04 08:30+07')),
                     'E19 driver 1 stops');
SELECT pg_temp.fails_with($$ UPDATE parking_session SET status = 'ACTIVE'
                              WHERE driver_id = pg_temp.uid('ed1@test.mock') AND status = 'PAYMENT_PENDING' $$,
                          'P0001', 'E20 a stopped session cannot be restarted');
SELECT pg_temp.fails_with($$ INSERT INTO parking_session (driver_id, slot_id, status, started_at)
                             VALUES (pg_temp.uid('ed4@test.mock'), pg_temp.slot('E-08'), 'COMPLETED', '2030-03-04 08:00+07') $$,
                          '23514', 'E21 a completed session must record when, how and by whom');
SELECT pg_temp.fails_with($$ INSERT INTO parking_session (driver_id, slot_id, started_at, fee_baht)
                             VALUES (pg_temp.uid('ed4@test.mock'), pg_temp.slot('E-09'), '2030-03-04 08:00+07', -1) $$,
                          '23514', 'E22 a negative fee is impossible');
SELECT pg_temp.fails_with($$ INSERT INTO parking_session (driver_id, slot_id, started_at, stopped_at, fee_baht, status)
                             VALUES (pg_temp.uid('ed4@test.mock'), pg_temp.slot('E-09'), '2030-03-04 08:00+07', '2030-03-04 07:00+07', 20, 'PAYMENT_PENDING') $$,
                          '23514', 'E23 a stop time before the start is impossible');
SELECT pg_temp.fails_with($$ DELETE FROM spot_report WHERE slot_id = pg_temp.slot('E-01') $$,
                          'P0001', 'E24 spot reports cannot be deleted');
SELECT pg_temp.check((SELECT status = 'COMPLETED' FROM confirm_session_payment(pg_temp.uid('ed1@test.mock'), '2030-03-04 08:31+07')),
                     'E25 driver 1 completes');

-- 9. Wrong drivers and spots -------------------------------------------------
SELECT pg_temp.fails_with($$ SELECT start_session(-1, pg_temp.slot('E-10'), '2030-03-04 08:05+07') $$,
                          'PS001', 'E26 an unknown user cannot start a session');
SELECT pg_temp.fails_with($$ SELECT start_session(pg_temp.uid('ed4@test.mock'), pg_temp.slot('E-10'), '2030-03-04 08:05+07') $$,
                          'PS001', 'E27 a deactivated driver cannot start a session');
SELECT pg_temp.fails_with($$ SELECT start_session(pg_temp.uid('ed3@test.mock'), -1, '2030-03-04 08:05+07') $$,
                          'PS002', 'E28 an unknown spot cannot be taken');
SELECT pg_temp.fails_with($$ SELECT confirm_session_payment(pg_temp.uid('ed3@test.mock'), '2030-03-04 10:00+07') $$,
                          'PS006', 'E29 confirming with no unfinished session fails');

-- 10. History with a controlled clock ---------------------------------------
SELECT pg_temp.check(pg_temp.spot('E-01', '2030-03-04 08:04:30+07') = 'AVAILABLE',
                     'E30 before the session started, E-01 shows its report');
SELECT pg_temp.check(pg_temp.spot('E-01', '2030-03-04 08:20+07') = 'IN_SESSION',
                     'E31 during the session, E-01 is IN_SESSION');
SELECT pg_temp.check(pg_temp.spot('E-01', '2030-03-04 08:32+07') = 'AVAILABLE',
                     'E32 right after the driver completes (08:31), E-01 is fresh AVAILABLE although its last report is 22 min old');
SELECT pg_temp.check(pg_temp.spot('E-01', '2030-03-04 08:41+07') = 'AVAILABLE'
                     AND pg_temp.spot('E-01', '2030-03-04 08:41:01+07') = 'STALE',
                     'E32b the completion itself ages normally: fresh for 10 min, then STALE');

-- 11. LIMITED boundary (capacity 3 -> 10% rounds up to 1 space) -------------
SELECT pg_temp.report('F-01', 'eadm@test.mock', 'AVAILABLE', '2030-03-04 10:00+07', '2030-03-04 10:00:05+07') = 'ACCEPTED' AS setup_f01;
SELECT pg_temp.report('F-02', 'eadm@test.mock', 'OCCUPIED',  '2030-03-04 10:00+07', '2030-03-04 10:00:05+07') = 'ACCEPTED' AS setup_f02;
SELECT pg_temp.report('F-03', 'eadm@test.mock', 'OCCUPIED',  '2030-03-04 10:00+07', '2030-03-04 10:00:05+07') = 'ACCEPTED' AS setup_f03;
SELECT pg_temp.check(pg_temp.zone('TEB', '2030-03-04 10:00:30+07') = 'LIMITED' AND pg_temp.free('TEB', '2030-03-04 10:00:30+07') = 1,
                     'E33 one free space in a 3-space zone is LIMITED');
SELECT pg_temp.report('F-02', 'eadm@test.mock', 'AVAILABLE', '2030-03-04 10:01+07', '2030-03-04 10:01:05+07') = 'ACCEPTED' AS setup_f02b;
SELECT pg_temp.check(pg_temp.zone('TEB', '2030-03-04 10:01:30+07') = 'AVAILABLE' AND pg_temp.free('TEB', '2030-03-04 10:01:30+07') = 2,
                     'E34 two free spaces is AVAILABLE');

-- 12. Freshness threshold comes from settings for spots too -----------------
SELECT pg_temp.check(pg_temp.spot('F-01', '2030-03-04 10:25+07') = 'STALE',
                     'E35 a 25-minute-old spot report is STALE with the 10-minute threshold');
UPDATE system_setting SET setting_value = '30' WHERE setting_key = 'freshness_threshold_minutes';
SELECT pg_temp.check(pg_temp.spot('F-01', '2030-03-04 10:25+07') = 'AVAILABLE',
                     'E36 the same report is fresh with a 30-minute threshold (no code change)');
UPDATE system_setting SET setting_value = '10' WHERE setting_key = 'freshness_threshold_minutes';

-- 13. Inactive spots ------------------------------------------------------------
UPDATE parking_slot SET is_active = FALSE WHERE slot_id = pg_temp.slot('F-03');
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM spot_inventory('2030-03-04 10:01:30+07') WHERE slot_id = pg_temp.slot('F-03')),
                     'E37 an inactive spot is not shown to drivers');
SELECT pg_temp.fails_with($$ SELECT start_session(pg_temp.uid('ed3@test.mock'), pg_temp.slot('F-03'), '2030-03-04 10:01:30+07') $$,
                          'PS002', 'E38 an inactive spot cannot be taken');

-- 14. Zone totals never contradict the spot map ----------------------------------
SELECT pg_temp.check(NOT EXISTS (
    SELECT 1
      FROM (VALUES ('2030-03-04 08:07+07'::timestamptz), ('2030-03-04 10:01:30+07'), (now())) t(at),
           LATERAL zone_spot_availability(t.at) z
     WHERE z.available_count + z.occupied_count + z.in_session_count + z.stale_count + z.unknown_count
           <> (SELECT count(*) FROM parking_slot s WHERE s.zone_id = z.zone_id AND s.is_active)
        OR z.available_count <> (SELECT count(*) FROM spot_inventory(t.at) i
                                  WHERE i.zone_id = z.zone_id AND i.spot_status = 'AVAILABLE')),
    'E39 for every zone and time, the zone counts add up to its active spots and match the spot map');
SELECT pg_temp.check(NOT EXISTS (
    SELECT 1
      FROM (VALUES ('2030-03-04 08:07+07'::timestamptz), ('2030-03-04 10:01:30+07'), (now())) t(at),
           LATERAL zone_spot_availability(t.at) z
     WHERE z.availability_status = 'FULL' AND (z.stale_count > 0 OR z.unknown_count > 0)),
    'E40 no zone is ever FULL while some of its spots are stale or unknown');

-- 15. Seed layout matches the agreed parking layout (the API relies on it) --------
SELECT pg_temp.check((SELECT count(*) = 0 FROM parking_slot
                       WHERE slot_code !~ '^[A-Z][A-Z0-9]*-[0-9]+$' OR split_part(slot_code, '-', 1) <> level_or_row),
                     'E41 every spot code is <section>-<number> and its prefix is its level/row');
SELECT pg_temp.check((SELECT array_agg(format('%s:%s:%s', z.zone_code, s.level_or_row, s.n) ORDER BY z.zone_code, s.level_or_row)
                        FROM (SELECT zone_id, level_or_row, count(*) n FROM parking_slot GROUP BY 1, 2) s
                        JOIN parking_zone z USING (zone_id)
                       WHERE z.zone_code IN ('ADT', 'PHY'))
                     = ARRAY['ADT:L1:50', 'ADT:L2:50', 'ADT:L3:50', 'PHY:A:30', 'PHY:B:30', 'PHY:C:30'],
                     'E42 ADT has L1-L3 x 50 and PHY has A-C x 30');
SELECT pg_temp.check((SELECT bool_and(CASE WHEN level_or_row LIKE 'L%' THEN slot_code ~ '-[0-9]{3}$'
                                           ELSE slot_code ~ '-[0-9]{2}$' END)
                        FROM parking_slot s JOIN parking_zone z USING (zone_id) WHERE z.zone_code IN ('ADT', 'PHY')),
                     'E43 L-levels use three-digit numbers (L1-001), Physics rows two digits (A-01)');
SELECT pg_temp.check((SELECT setting_value = '20' FROM system_setting WHERE setting_key = 'demo_fee_baht_per_hour'),
                     'E44 the demo fee setting is present');
SELECT pg_temp.check((SELECT count(*) FROM spot_report WHERE received_at <= '2026-01-01+07') = 0
                     AND pg_temp.zone('ADT', '2026-01-01+07') = 'UNKNOWN'
                     AND pg_temp.zone('PHY', '2026-01-01+07') = 'UNKNOWN',
                     'E45 before any spot report exists, the real zones are UNKNOWN (not FULL)');

-- 16. Demo data generator on the real zones ---------------------------------------
SELECT pg_temp.check((SELECT sum(accepted) = 240 + 10 AND sum(rejected) = 0
                        FROM simulate_spot_reports('2030-04-01 08:00+07', 1.0)),
                     'E46 seed:spots reports every active spot of zones that have an assigned operator');
SELECT pg_temp.check(pg_temp.zone('ADT', '2030-04-01 08:00+07') = 'FULL'
                     AND pg_temp.zone('PHY', '2030-04-01 08:00+07') = 'FULL',
                     'E47 all spots fresh and occupied -> both real zones FULL');
SELECT pg_temp.check((SELECT sum(accepted) = 250 FROM simulate_spot_reports('2030-04-01 08:05+07', 0.0)),
                     'E48a seed:spots runs again five minutes later');
SELECT pg_temp.check(pg_temp.free('ADT', '2030-04-01 08:05+07') = 150
                     AND pg_temp.free('PHY', '2030-04-01 08:05+07') = 90,
                     'E48b all spots fresh and free -> counts equal capacity');
SELECT pg_temp.check(pg_temp.zone('ADT', '2030-04-01 08:16+07') = 'STALE',
                     'E49 eleven minutes later the generated data is STALE, not FULL or AVAILABLE');
SELECT pg_temp.check((SELECT bool_and(source = 'SENSOR_AGGREGATE_SIM' AND is_simulated) FROM spot_report
                       WHERE note LIKE 'Simulated demo data%'),
                     'E50 generated reports are labelled simulated');

-- 17. Simulated sensor heartbeat (npm run seed:spots:watch) -----------------------
CREATE FUNCTION pg_temp.adt(p_code TEXT) RETURNS INT LANGUAGE sql AS
$$ SELECT s.slot_id FROM parking_slot s JOIN parking_zone z USING (zone_id) WHERE z.zone_code = 'ADT' AND s.slot_code = p_code $$;
SELECT (SELECT status FROM start_session(pg_temp.uid('ed3@test.mock'), pg_temp.adt('L1-001'), '2030-04-01 08:10+07')) = 'ACTIVE' AS setup_session;
INSERT INTO spot_report (slot_id, reported_by, reported_state, observed_at, received_at, source)
SELECT pg_temp.adt('L1-003'), user_id, 'OCCUPIED', '2030-04-01 08:11+07', '2030-04-01 08:11:05+07', 'TEST_FIXTURE'
  FROM app_user WHERE email = 'somchai.boo@muic-parking.mock';
INSERT INTO parking_slot (zone_id, slot_code, level_or_row)
SELECT zone_id, 'E-11', 'E' FROM parking_zone WHERE zone_code = 'TEA';
SELECT pg_temp.check(pg_temp.zone('ADT', '2030-04-01 08:30+07') = 'STALE',
                     'E51 without the heartbeat, ADT is STALE 20 minutes later');
SELECT pg_temp.check((SELECT sum(accepted) > 0 AND sum(rejected) = 0 FROM refresh_spot_reports('2030-04-01 08:30+07')),
                     'E52 the heartbeat re-confirms known spots');
SELECT pg_temp.check(pg_temp.zone('ADT', '2030-04-01 08:30+07') = 'AVAILABLE'
                     AND pg_temp.free('ADT', '2030-04-01 08:30+07') = 148,
                     'E53 after the heartbeat ADT is current again: 150 - 1 in session - 1 occupied = 148 free');
SELECT pg_temp.check((SELECT spot_status FROM spot_inventory('2030-04-01 08:30+07') WHERE slot_id = pg_temp.adt('L1-003')) = 'OCCUPIED',
                     'E54 the heartbeat keeps each spot''s state (occupied stays occupied)');
SELECT pg_temp.check((pg_temp.last_session('ed3@test.mock')).status = 'ACTIVE'
                     AND NOT EXISTS (SELECT 1 FROM spot_report WHERE slot_id = pg_temp.adt('L1-001')
                                        AND observed_at > '2030-04-01 08:10+07'),
                     'E55 the heartbeat skips spots held by a session (never releases one)');
SELECT pg_temp.check((SELECT spot_status FROM spot_inventory('2030-04-01 08:30+07')
                       WHERE slot_id = pg_temp.slot('E-11')) = 'UNKNOWN',
                     'E56 the heartbeat never invents a state for a spot with no information');

SELECT 'ALL TESTS PASSED';
ROLLBACK;
