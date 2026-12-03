-- =====================================================================
-- Tests for the demo fee (05_demo_fee_free_minutes.sql):
-- first 5 minutes free, then ฿20 per started hour from the session start.
-- Runs inside a transaction and ROLLS BACK, so the seed data is untouched.
-- Uses a controlled clock (no dependence on now()).
--   psql -v ON_ERROR_STOP=1 -f database/tests/test_demo_fee.sql
-- =====================================================================
SET search_path = parking, public;
SET TIME ZONE 'Asia/Bangkok';
\set QUIET on
BEGIN;

INSERT INTO parking_zone (zone_code, zone_name, zone_type, capacity) VALUES
  ('TFE', 'Test Fee Zone', 'OPEN_AIR', 2);
INSERT INTO parking_slot (zone_id, slot_code, level_or_row)
SELECT z.zone_id, s.code, 'F' FROM parking_zone z,
       (VALUES ('F-01'), ('F-02')) s(code) WHERE z.zone_code = 'TFE';
INSERT INTO app_user (full_name, email, role, affiliation) VALUES
  ('Fee Operator', 'fop@test.mock',  'OPERATOR', 'SECURITY'),
  ('Fee Driver 1', 'fdrv1@test.mock', 'DRIVER',  'STUDENT'),
  ('Fee Driver 2', 'fdrv2@test.mock', 'DRIVER',  'STUDENT');
INSERT INTO operator_zone_assignment (user_id, zone_id)
SELECT u.user_id, z.zone_id FROM app_user u, parking_zone z
 WHERE u.email = 'fop@test.mock' AND z.zone_code = 'TFE';

CREATE FUNCTION pg_temp.uid(p_email TEXT) RETURNS INT LANGUAGE sql AS
$$ SELECT user_id FROM app_user WHERE email = p_email $$;
CREATE FUNCTION pg_temp.slot(p_code TEXT) RETURNS INT LANGUAGE sql AS
$$ SELECT s.slot_id FROM parking_slot s JOIN parking_zone z USING (zone_id)
    WHERE z.zone_code = 'TFE' AND s.slot_code = p_code $$;
CREATE FUNCTION pg_temp.report(p_code TEXT, p_state TEXT, p_observed TIMESTAMPTZ)
RETURNS spot_report_status LANGUAGE sql AS $$
    INSERT INTO spot_report (slot_id, reported_by, reported_state, observed_at, received_at, source)
    VALUES (pg_temp.slot(p_code), pg_temp.uid('fop@test.mock'), p_state::spot_state,
            p_observed, p_observed + interval '5 seconds', 'TEST_FIXTURE')
    RETURNING status;
$$;
CREATE FUNCTION pg_temp.last_session(p_email TEXT) RETURNS parking_session LANGUAGE sql AS
$$ SELECT * FROM parking_session WHERE driver_id = pg_temp.uid(p_email) ORDER BY session_id DESC LIMIT 1 $$;
CREATE FUNCTION pg_temp.check(ok BOOLEAN, name TEXT) RETURNS TEXT
LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS NOT TRUE THEN RAISE EXCEPTION 'TEST FAILED: %', name; END IF;
    RETURN 'PASS  ' || name;
END $$;
-- Fee for a session of the given length, starting at a fixed time.
CREATE FUNCTION pg_temp.fee(p_length INTERVAL) RETURNS INT LANGUAGE sql AS
$$ SELECT demo_fee('2030-05-06 08:00+07', TIMESTAMPTZ '2030-05-06 08:00+07' + p_length) $$;

-- 1. The fee table --------------------------------------------------------
SELECT pg_temp.check(pg_temp.fee('0 seconds') = 0,          'F01 0 s costs ฿0');
SELECT pg_temp.check(pg_temp.fee('4 min 59 s') = 0,         'F02 4:59 costs ฿0');
SELECT pg_temp.check(pg_temp.fee('5 min') = 0,              'F03 exactly 5:00 costs ฿0');
SELECT pg_temp.check(pg_temp.fee('5 min 1 s') = 20,         'F04 5:01 costs ฿20');
SELECT pg_temp.check(pg_temp.fee('1 hour') = 20,            'F05 exactly 1:00:00 costs ฿20');
SELECT pg_temp.check(pg_temp.fee('1 hour 1 s') = 40,        'F06 1:00:01 costs ฿40');
SELECT pg_temp.check(pg_temp.fee('2 hours') = 40,           'F07 exactly 2:00:00 costs ฿40');
SELECT pg_temp.check(pg_temp.fee('2 hours 1 s') = 60,       'F08 2:00:01 costs ฿60');
SELECT pg_temp.check(pg_temp.fee('2 hours 30 min') = 60,    'F09 2:30:00 costs ฿60');
SELECT pg_temp.check(pg_temp.fee('5 min 0.5 s') = 20,       'F10 half a second past 5:00 is already paid');

-- 2. Settings drive the rule ------------------------------------------------
SELECT pg_temp.check((SELECT setting_value = '5' FROM system_setting WHERE setting_key = 'demo_fee_free_minutes'),
                     'F11 the free-minutes setting is present (5)');
UPDATE system_setting SET setting_value = '10' WHERE setting_key = 'demo_fee_free_minutes';
SELECT pg_temp.check(pg_temp.fee('9 min') = 0 AND pg_temp.fee('10 min 1 s') = 20,
                     'F12 the free minutes come from system_setting');
UPDATE system_setting SET setting_value = '5' WHERE setting_key = 'demo_fee_free_minutes';
UPDATE system_setting SET setting_value = '30' WHERE setting_key = 'demo_fee_baht_per_hour';
SELECT pg_temp.check(pg_temp.fee('1 hour 1 s') = 60 AND pg_temp.fee('3 min') = 0,
                     'F13 the hourly price comes from system_setting');
UPDATE system_setting SET setting_value = '20' WHERE setting_key = 'demo_fee_baht_per_hour';

-- 3. The fee through the session functions ----------------------------------
SELECT pg_temp.check(pg_temp.report('F-01', 'AVAILABLE', '2030-05-06 07:59+07') = 'ACCEPTED'
                     AND pg_temp.report('F-02', 'AVAILABLE', '2030-05-06 07:59+07') = 'ACCEPTED',
                     'F14 operator reports both spots Available');
SELECT pg_temp.check((SELECT status = 'ACTIVE' FROM start_session(pg_temp.uid('fdrv1@test.mock'),
                                                                  pg_temp.slot('F-01'), '2030-05-06 08:00+07')),
                     'F15 driver 1 starts a session on F-01');
SELECT pg_temp.check((SELECT status = 'PAYMENT_PENDING' AND fee_baht = 0
                        FROM stop_session(pg_temp.uid('fdrv1@test.mock'), '2030-05-06 08:03+07')),
                     'F16 Stop after 3 minutes fixes a ฿0 fee');
SELECT pg_temp.check((SELECT status = 'COMPLETED' AND completion = 'DRIVER_SELF_CONFIRMED' AND fee_baht = 0
                        FROM confirm_session_payment(pg_temp.uid('fdrv1@test.mock'), '2030-05-06 08:04+07')),
                     'F17 a ฿0 session completes through the normal confirmation');

SELECT pg_temp.check(pg_temp.report('F-01', 'AVAILABLE', '2030-05-06 08:59+07') = 'ACCEPTED'
                     AND (SELECT status = 'ACTIVE' FROM start_session(pg_temp.uid('fdrv1@test.mock'),
                                                                      pg_temp.slot('F-01'), '2030-05-06 09:00+07')),
                     'F18 F-01 reported Available again; driver 1 starts again');
SELECT pg_temp.check((SELECT stopped_at = '2030-05-06 09:00+07' AND fee_baht = 0
                        FROM stop_session(pg_temp.uid('fdrv1@test.mock'), '2030-05-06 08:59+07')),
                     'F19 a stop time before the start is clamped to the start (฿0)');
SELECT pg_temp.check((SELECT status = 'COMPLETED' FROM confirm_session_payment(pg_temp.uid('fdrv1@test.mock'), '2030-05-06 09:01+07')),
                     'F20 driver 1 completes');

SELECT pg_temp.check(pg_temp.report('F-01', 'AVAILABLE', '2030-05-06 09:59+07') = 'ACCEPTED'
                     AND (SELECT status = 'ACTIVE' FROM start_session(pg_temp.uid('fdrv1@test.mock'),
                                                                      pg_temp.slot('F-01'), '2030-05-06 10:00+07')),
                     'F21 F-01 reported Available again; driver 1 starts a third session');
SELECT pg_temp.check((SELECT fee_baht = 20 FROM stop_session(pg_temp.uid('fdrv1@test.mock'), '2030-05-06 10:05:01+07')),
                     'F22 Stop at 5:01 fixes ฿20');
SELECT pg_temp.check((SELECT status = 'COMPLETED' FROM confirm_session_payment(pg_temp.uid('fdrv1@test.mock'), '2030-05-06 10:06+07')),
                     'F23 driver 1 completes');

-- 4. Operator release inside the free minutes ---------------------------------
SELECT pg_temp.check((SELECT status = 'ACTIVE' FROM start_session(pg_temp.uid('fdrv2@test.mock'),
                                                                  pg_temp.slot('F-02'), '2030-05-06 08:00+07')),
                     'F24 driver 2 starts a session on F-02');
SELECT pg_temp.check(pg_temp.report('F-02', 'AVAILABLE', '2030-05-06 08:04+07') = 'ACCEPTED',
                     'F25a operator reports F-02 Available 4 minutes later');
SELECT pg_temp.check((SELECT completion = 'OPERATOR_RELEASED' AND fee_baht = 0
                        FROM pg_temp.last_session('fdrv2@test.mock')),
                     'F25b the release records a ฿0 fee');

SELECT 'ALL TESTS PASSED';
ROLLBACK;
