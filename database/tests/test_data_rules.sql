-- =====================================================================
-- Tests for the data rules requested in the instructor's feedback.
-- Runs inside a transaction and ROLLS BACK, so the seed data is untouched.
-- Uses its own test zone + a controlled clock (no dependence on now()).
-- Any failure stops the script with "TEST FAILED: ...".
--   psql -v ON_ERROR_STOP=1 -f database/tests/test_data_rules.sql
-- =====================================================================
SET search_path = parking, public;
SET TIME ZONE 'Asia/Bangkok';
\set QUIET on
BEGIN;

-- Test fixtures: two small zones, one operator per zone, one driver
INSERT INTO parking_zone (zone_code, zone_name, zone_type, capacity) VALUES
  ('TZA', 'Test Zone A', 'OPEN_AIR', 5),
  ('TZB', 'Test Zone B', 'OPEN_AIR', 8);
INSERT INTO app_user (full_name, email, role, affiliation) VALUES
  ('Test Operator A', 'op.a@test.mock', 'OPERATOR', 'SECURITY'),
  ('Test Operator B', 'op.b@test.mock', 'OPERATOR', 'SECURITY'),
  ('Test Driver',     'drv@test.mock',  'DRIVER',   'STUDENT');
INSERT INTO operator_zone_assignment (user_id, zone_id)
SELECT u.user_id, z.zone_id FROM app_user u, parking_zone z
 WHERE (u.email = 'op.a@test.mock' AND z.zone_code = 'TZA')
    OR (u.email = 'op.b@test.mock' AND z.zone_code = 'TZB');

-- Helper: submit a report and return its status
CREATE FUNCTION pg_temp.submit(p_zone TEXT, p_email TEXT, p_count INT,
                               p_observed TIMESTAMPTZ, p_received TIMESTAMPTZ)
RETURNS report_status LANGUAGE sql AS $$
    INSERT INTO availability_report (zone_id, reported_by, available_count,
                                     observed_at, received_at, source)
    SELECT z.zone_id, u.user_id, p_count, p_observed, p_received, 'TEST_FIXTURE'
      FROM parking_zone z, app_user u
     WHERE z.zone_code = p_zone AND u.email = p_email
    RETURNING status;
$$;

-- Helper: assert
CREATE FUNCTION pg_temp.check(ok BOOLEAN, name TEXT) RETURNS TEXT
LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS NOT TRUE THEN RAISE EXCEPTION 'TEST FAILED: %', name; END IF;
    RETURN 'PASS  ' || name;
END $$;

-- Helper: status of one zone at a controlled time
CREATE FUNCTION pg_temp.st(p_zone TEXT, p_now TIMESTAMPTZ) RETURNS TEXT
LANGUAGE sql AS $$
    SELECT availability_status FROM zone_availability(p_now) WHERE zone_code = p_zone $$;

\set QUIET off
\pset tuples_only on
\pset format unaligned

-- 1. Zone with no reports is UNKNOWN (and not FULL)
SELECT pg_temp.check(pg_temp.st('TZA', '2030-01-07 08:00+07') = 'UNKNOWN',
                     '01 never-reported zone is UNKNOWN, not FULL');

-- 2. Count below zero rejected
SELECT pg_temp.check(pg_temp.submit('TZA','op.a@test.mock', -1,
                     '2030-01-07 08:00+07','2030-01-07 08:00:30+07') = 'REJECTED_INVALID_COUNT',
                     '02 count below zero is rejected');

-- 3. Count above capacity rejected
SELECT pg_temp.check(pg_temp.submit('TZA','op.a@test.mock', 6,
                     '2030-01-07 08:00+07','2030-01-07 08:00:30+07') = 'REJECTED_INVALID_COUNT',
                     '03 count above capacity (6 > 5) is rejected');

-- 4. Boundaries 0 and capacity are allowed; rejected reports did not become "latest"
SELECT pg_temp.check(pg_temp.st('TZA', '2030-01-07 08:01+07') = 'UNKNOWN',
                     '04 rejected reports are never shown to drivers');
SELECT pg_temp.check(pg_temp.submit('TZA','op.a@test.mock', 5,
                     '2030-01-07 08:02+07','2030-01-07 08:02:20+07') = 'ACCEPTED',
                     '05 count equal to capacity is accepted');

-- 5. Update from one space to zero -> FULL
SELECT pg_temp.check(pg_temp.submit('TZA','op.a@test.mock', 1,
                     '2030-01-07 08:05+07','2030-01-07 08:05:20+07') = 'ACCEPTED',
                     '06 one space left is accepted');
SELECT pg_temp.check(pg_temp.st('TZA', '2030-01-07 08:06+07') = 'LIMITED',
                     '07 one space left shows LIMITED');
SELECT pg_temp.check(pg_temp.submit('TZA','op.a@test.mock', 0,
                     '2030-01-07 08:07+07','2030-01-07 08:07:20+07') = 'ACCEPTED',
                     '08 update from 1 to 0 is accepted');
SELECT pg_temp.check(pg_temp.st('TZA', '2030-01-07 08:08+07') = 'FULL',
                     '09 zero spaces shows FULL');

-- 6. An older report arriving late does not overwrite the newer one
SELECT pg_temp.check(pg_temp.submit('TZA','op.a@test.mock', 3,
                     '2030-01-07 08:06+07','2030-01-07 08:09+07') = 'REJECTED_OUT_OF_ORDER',
                     '10 older report arriving late is rejected as out-of-order');
SELECT pg_temp.check((SELECT available_count FROM zone_availability('2030-01-07 08:10+07')
                       WHERE zone_code = 'TZA') = 0,
                     '11 latest accepted count is still 0 after the late report');
SELECT pg_temp.check(pg_temp.submit('TZA','op.a@test.mock', 2,
                     '2030-01-07 08:07+07','2030-01-07 08:09:30+07') = 'REJECTED_OUT_OF_ORDER',
                     '12 report with the same observation time as latest is rejected');

-- 7. Freshness with a controlled clock (threshold = 10 min, age > 10 is stale)
SELECT pg_temp.check(pg_temp.st('TZA', '2030-01-07 08:17+07') = 'FULL',
                     '13 exactly 10 min old is still FRESH');
SELECT pg_temp.check(pg_temp.st('TZA', '2030-01-07 08:17:01+07') = 'STALE',
                     '14 10 min 1 s old becomes STALE');
SELECT pg_temp.check(pg_temp.st('TZA', '2030-01-07 09:30+07') <> 'FULL',
                     '15 STALE is reported separately, never as FULL');

-- 8. Changing the threshold setting changes the rule (no code change)
UPDATE system_setting SET setting_value = '30' WHERE setting_key = 'freshness_threshold_minutes';
SELECT pg_temp.check(pg_temp.st('TZA', '2030-01-07 08:30+07') = 'FULL',
                     '16 threshold is read from system_setting');
UPDATE system_setting SET setting_value = '10' WHERE setting_key = 'freshness_threshold_minutes';

-- 9. Controlled clock ignores reports the system had not received yet
SELECT pg_temp.check(pg_temp.st('TZA', '2030-01-07 08:07:10+07') = 'LIMITED',
                     '17 report received at 08:07:20 is not visible at 08:07:10');

-- 10. Authorisation
SELECT pg_temp.check(pg_temp.submit('TZA','drv@test.mock', 4,
                     '2030-01-07 08:20+07','2030-01-07 08:20:10+07') = 'REJECTED_UNAUTHORISED',
                     '18 driver cannot update counts');
SELECT pg_temp.check(pg_temp.submit('TZA','op.b@test.mock', 4,
                     '2030-01-07 08:20+07','2030-01-07 08:20:10+07') = 'REJECTED_UNAUTHORISED',
                     '19 operator cannot update a zone they are not assigned to');
UPDATE app_user SET is_active = FALSE WHERE email = 'op.a@test.mock';
SELECT pg_temp.check(pg_temp.submit('TZA','op.a@test.mock', 4,
                     '2030-01-07 08:21+07','2030-01-07 08:21:10+07') = 'REJECTED_UNAUTHORISED',
                     '20 deactivated operator cannot update');
UPDATE app_user SET is_active = TRUE WHERE email = 'op.a@test.mock';

-- 11. Future timestamps rejected
SELECT pg_temp.check(pg_temp.submit('TZA','op.a@test.mock', 4,
                     '2030-01-07 09:00+07','2030-01-07 08:22+07') = 'REJECTED_FUTURE_TIMESTAMP',
                     '21 observation time in the future is rejected');

-- 12. Reports are append-only
DO $$ BEGIN
    BEGIN
        UPDATE availability_report SET available_count = 99;
        RAISE EXCEPTION 'TEST FAILED: 22 reports could be edited';
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM LIKE 'TEST FAILED%' THEN RAISE; END IF;
    END;
END $$;
SELECT 'PASS  22 reports cannot be edited after submission';

-- 13. Recommendation rules (only test zones considered: check by code)
--   TZA FULL (fresh) at 08:10; TZB has no data -> no reliable alternative
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM recommend_alternative('TZA', '2030-01-07 08:10+07')
                                  WHERE zone_code = 'TZB'),
                     '23 no recommendation when the other zone is UNKNOWN');
SELECT pg_temp.check(pg_temp.submit('TZB','op.b@test.mock', 6,
                     '2030-01-07 08:09+07','2030-01-07 08:09:15+07') = 'ACCEPTED',
                     '24 operator B updates own zone');
SELECT pg_temp.check(EXISTS (SELECT 1 FROM recommend_alternative('TZA', '2030-01-07 08:10+07')
                              WHERE zone_code = 'TZB'),
                     '25 fresh zone with free spaces is recommended');
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM recommend_alternative('TZA', '2030-01-07 08:40+07')
                                  WHERE zone_code = 'TZB'),
                     '26 STALE zone is not recommended');
SELECT pg_temp.check(pg_temp.submit('TZB','op.b@test.mock', 0,
                     '2030-01-07 08:41+07','2030-01-07 08:41:15+07') = 'ACCEPTED',
                     '27 zone B becomes full');
SELECT pg_temp.check(NOT EXISTS (SELECT 1 FROM recommend_alternative('TZA', '2030-01-07 08:42+07')
                                  WHERE zone_code = 'TZB'),
                     '28 FULL zone is not recommended');

-- 14. Seed data sanity
SELECT pg_temp.check((SELECT bool_and(z.capacity = (SELECT count(*) FROM parking_slot s WHERE s.zone_id = z.zone_id))
                        FROM parking_zone z WHERE zone_code IN ('ADT','PHY')),
                     '29 seed: zone capacity equals number of slots');
SELECT pg_temp.check((SELECT count(*) FROM parking_slot s LEFT JOIN sensor se USING (slot_id)
                       WHERE se.sensor_id IS NULL) = 0,
                     '30 seed: every slot has a sensor');
SELECT pg_temp.check((SELECT bool_and(is_simulated) FROM availability_report),
                     '31 seed: every report is labelled simulated');

SELECT 'ALL TESTS PASSED';
ROLLBACK;
