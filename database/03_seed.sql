-- =====================================================================
-- MUIC Smart Parking Locator — MOCK SEED DATA
-- Every person, plate, permit and reading below is FICTIONAL.
-- Simulated day: Monday 23 Nov 2026, 07:00–13:00 (Asia/Bangkok).
-- Re-running this file always produces the same data (deterministic).
-- =====================================================================
SET search_path = parking, public;
SET TIME ZONE 'Asia/Bangkok';

-- Deterministic pseudo-random number in [0,1) from any text key
CREATE OR REPLACE FUNCTION pg_temp.rnd(k TEXT) RETURNS NUMERIC
LANGUAGE sql IMMUTABLE AS $$ SELECT (abs(hashtext(k)) % 100000) / 100000.0 $$;

-- ---------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------
INSERT INTO system_setting (setting_key, setting_value, description) VALUES
('freshness_threshold_minutes', '10',
 'A zone report older than this is STALE. Normal update interval is 5 min (sensor gateway) '
 'or about 8 min (operator walk-round), so 10 min tolerates one late update before data is treated as unreliable.'),
('limited_threshold_percent', '10',
 'Fresh availability at or below this share of capacity is shown as LIMITED (yellow).'),
('data_disclaimer', 'SIMULATED DATA — does not measure real parking availability at MUIC.',
 'Label the interface must show next to every availability figure.');

-- ---------------------------------------------------------------------
-- Zones (2) — capacities are invented but plausible
-- ---------------------------------------------------------------------
INSERT INTO parking_zone (zone_code, zone_name, zone_type, capacity, description,
                          latitude, longitude, opening_time, closing_time) VALUES
('ADT', 'Aditayathorn Building Car Park', 'MULTI_STOREY', 150,
 'Primary lot next to the New Building. 3 levels x 50 spaces. Fills first during morning lectures.',
 13.794850, 100.324600, '06:00', '22:00'),
('PHY', 'Faculty of Science (Physics) Open Lot', 'OPEN_AIR', 90,
 'Secondary/overflow lot, about 7–10 minutes walk to MUIC. Rows A–C x 30 spaces.',
 13.796300, 100.322900, '06:00', '20:00');

-- ---------------------------------------------------------------------
-- Slots: ADT = L1-001 … L3-050, PHY = A-01 … C-30
-- ---------------------------------------------------------------------
INSERT INTO parking_slot (zone_id, slot_code, level_or_row, slot_type)
SELECT z.zone_id,
       format('L%s-%s', lvl, lpad(n::text, 3, '0')),
       'L' || lvl,
       CASE WHEN lvl = 1 AND n <= 4  THEN 'ACCESSIBLE'      -- next to the lift
            WHEN lvl = 1 AND n BETWEEN 45 AND 50 THEN 'EV_CHARGING'
            WHEN lvl = 1 AND n BETWEEN 5 AND 16  THEN 'STAFF_RESERVED'
            ELSE 'STANDARD' END::slot_type
  FROM parking_zone z, generate_series(1,3) lvl, generate_series(1,50) n
 WHERE z.zone_code = 'ADT';

INSERT INTO parking_slot (zone_id, slot_code, level_or_row, slot_type)
SELECT z.zone_id,
       format('%s-%s', r, lpad(n::text, 2, '0')),
       r,
       CASE WHEN r = 'A' AND n <= 2 THEN 'ACCESSIBLE' ELSE 'STANDARD' END::slot_type
  FROM parking_zone z, unnest(ARRAY['A','B','C']) r, generate_series(1,30) n
 WHERE z.zone_code = 'PHY';

-- ---------------------------------------------------------------------
-- Sensors: one overhead ultrasonic sensor per slot
-- ---------------------------------------------------------------------
INSERT INTO sensor (slot_id, serial_number, model, firmware_version, installed_at, status)
SELECT s.slot_id,
       format('US200-%s-%s', z.zone_code, replace(s.slot_code, '-', '')),
       'ParkSense US-200 Overhead Ultrasonic (simulated)',
       CASE WHEN pg_temp.rnd('fw' || s.slot_id) < 0.8 THEN '2.4.1' ELSE '2.3.7' END,
       CASE z.zone_code WHEN 'ADT' THEN DATE '2025-06-16' ELSE DATE '2026-01-12' END,
       'ACTIVE'
  FROM parking_slot s JOIN parking_zone z USING (zone_id)
 ORDER BY s.slot_id;

-- A few unhealthy sensors, so the data looks like a real deployment
UPDATE sensor SET status = 'FAULTY'      WHERE serial_number IN ('US200-ADT-L2018', 'US200-PHY-B21');
UPDATE sensor SET status = 'OFFLINE'     WHERE serial_number = 'US200-ADT-L3044';
UPDATE sensor SET status = 'MAINTENANCE' WHERE serial_number = 'US200-PHY-C07';

-- ---------------------------------------------------------------------
-- Users (fictional). Roles: 1 admin, 4 operators (security), 1 system
-- account for the simulated sensor gateway, 30 drivers.
-- password_hash values are placeholders, not real hashes.
-- ---------------------------------------------------------------------
INSERT INTO app_user (full_name, email, phone, role, affiliation, university_id, password_hash, is_active) VALUES
('Kittipong Saengthong',   'kittipong.sae@muic-parking.mock',  '081-552-3190', 'ADMIN',    'STAFF',    'ST-20418', 'PLACEHOLDER', TRUE),
('Somchai Boonmee',        'somchai.boo@muic-parking.mock',    '089-114-7720', 'OPERATOR', 'SECURITY', 'SEC-0112', 'PLACEHOLDER', TRUE),
('Wanchai Thongdee',       'wanchai.tho@muic-parking.mock',    '086-903-4418', 'OPERATOR', 'SECURITY', 'SEC-0127', 'PLACEHOLDER', TRUE),
('Prasert Kaewmanee',      'prasert.kae@muic-parking.mock',    '092-675-0031', 'OPERATOR', 'SECURITY', 'SEC-0135', 'PLACEHOLDER', TRUE),
('Boonsong Rattanakul',    'boonsong.rat@muic-parking.mock',   '084-230-9956', 'OPERATOR', 'SECURITY', 'SEC-0098', 'PLACEHOLDER', FALSE), -- left the job
('Sensor Gateway (SIMULATED)', 'sensor-gateway@muic-parking.mock', NULL,       'SYSTEM',   'SYSTEM',   NULL,       NULL,          TRUE),
-- students
('Napat Srisuk',           'napat.sri@student.muic-parking.mock',     '095-118-2264', 'DRIVER', 'STUDENT', '6580142', 'PLACEHOLDER', TRUE),
('Chanikarn Wongsawat',    'chanikarn.won@student.muic-parking.mock', '097-402-5581', 'DRIVER', 'STUDENT', '6580397', 'PLACEHOLDER', TRUE),
('Thanawat Phromma',       'thanawat.phr@student.muic-parking.mock',  '061-774-9902', 'DRIVER', 'STUDENT', '6480215', 'PLACEHOLDER', TRUE),
('Pimchanok Jaidee',       'pimchanok.jai@student.muic-parking.mock', '062-335-1478', 'DRIVER', 'STUDENT', '6680054', 'PLACEHOLDER', TRUE),
('Kanokwan Sirichai',      'kanokwan.sir@student.muic-parking.mock',  '063-901-2257', 'DRIVER', 'STUDENT', '6580611', 'PLACEHOLDER', TRUE),
('Phuwadol Chaiyaporn',    'phuwadol.cha@student.muic-parking.mock',  '064-228-7319', 'DRIVER', 'STUDENT', '6480488', 'PLACEHOLDER', TRUE),
('Siriporn Kongkaew',      'siriporn.kon@student.muic-parking.mock',  '065-447-6603', 'DRIVER', 'STUDENT', '6780023', 'PLACEHOLDER', TRUE),
('Teerapat Inthasorn',     'teerapat.int@student.muic-parking.mock',  '080-519-3348', 'DRIVER', 'STUDENT', '6580274', 'PLACEHOLDER', TRUE),
('Ploypailin Suwan',       'ploypailin.suw@student.muic-parking.mock','082-660-1195', 'DRIVER', 'STUDENT', '6680319', 'PLACEHOLDER', TRUE),
('Jirayu Wattanakorn',     'jirayu.wat@student.muic-parking.mock',    '083-702-8840', 'DRIVER', 'STUDENT', '6480562', 'PLACEHOLDER', TRUE),
('Natcha Pongpanich',      'natcha.pon@student.muic-parking.mock',    '085-813-2276', 'DRIVER', 'STUDENT', '6580455', 'PLACEHOLDER', TRUE),
('Krittin Ananchai',       'krittin.ana@student.muic-parking.mock',   '087-924-5531', 'DRIVER', 'STUDENT', '6780118', 'PLACEHOLDER', TRUE),
('Arisa Thammasiri',       'arisa.tha@student.muic-parking.mock',     '088-135-6689', 'DRIVER', 'STUDENT', '6680247', 'PLACEHOLDER', TRUE),
('Pongsakorn Lertkul',     'pongsakorn.ler@student.muic-parking.mock','089-246-7704', 'DRIVER', 'STUDENT', '6480339', 'PLACEHOLDER', TRUE),
('Supitcha Meesuk',        'supitcha.mee@student.muic-parking.mock',  '090-357-8815', 'DRIVER', 'STUDENT', '6580508', 'PLACEHOLDER', TRUE),
('Warit Sombat',           'warit.som@student.muic-parking.mock',     '091-468-9926', 'DRIVER', 'STUDENT', '6680176', 'PLACEHOLDER', TRUE),
('Benjamas Chotikul',      'benjamas.cho@student.muic-parking.mock',  '093-579-0037', 'DRIVER', 'STUDENT', '6580089', 'PLACEHOLDER', TRUE),
('Nattapong Hiranyakit',   'nattapong.hir@student.muic-parking.mock', '094-680-1148', 'DRIVER', 'STUDENT', '6480601', 'PLACEHOLDER', TRUE),
('Lalita Boonyarat',       'lalita.boo@student.muic-parking.mock',    '096-791-2259', 'DRIVER', 'STUDENT', '6780207', 'PLACEHOLDER', TRUE),
('Daniel Mertens',         'daniel.mer@student.muic-parking.mock',    '098-802-3360', 'DRIVER', 'STUDENT', '6580733', 'PLACEHOLDER', TRUE),
-- faculty & staff
('Dr. Sutthida Rojanasakul', 'sutthida.roj@muic-parking.mock', '081-913-4471', 'DRIVER', 'FACULTY', 'FC-10233', 'PLACEHOLDER', TRUE),
('Dr. James Whitfield',      'james.whi@muic-parking.mock',    '082-024-5582', 'DRIVER', 'FACULTY', 'FC-10457', 'PLACEHOLDER', TRUE),
('Asst. Prof. Wiroj Nakprasit', 'wiroj.nak@muic-parking.mock', '083-135-6693', 'DRIVER', 'FACULTY', 'FC-10162', 'PLACEHOLDER', TRUE),
('Dr. Pornthip Areerat',     'pornthip.are@muic-parking.mock', '084-246-7704', 'DRIVER', 'FACULTY', 'FC-10519', 'PLACEHOLDER', TRUE),
('Dr. Hiroshi Tanaka',       'hiroshi.tan@muic-parking.mock',  '085-357-8815', 'DRIVER', 'FACULTY', 'FC-10388', 'PLACEHOLDER', TRUE),
('Orathai Sangsri',          'orathai.san@muic-parking.mock',  '086-468-9926', 'DRIVER', 'STAFF',   'ST-20577', 'PLACEHOLDER', TRUE),
('Yuttana Klinhom',          'yuttana.kli@muic-parking.mock',  '087-579-0037', 'DRIVER', 'STAFF',   'ST-20612', 'PLACEHOLDER', TRUE),
('Ratchanee Pholsri',        'ratchanee.pho@muic-parking.mock','088-680-1148', 'DRIVER', 'STAFF',   'ST-20304', 'PLACEHOLDER', TRUE),
('Surasak Duangjai',         'surasak.dua@muic-parking.mock',  '089-791-2259', 'DRIVER', 'STAFF',   'ST-20689', 'PLACEHOLDER', TRUE),
('Malee Chanthong',          'malee.cha@muic-parking.mock',    '090-802-3360', 'DRIVER', 'STAFF',   'ST-20725', 'PLACEHOLDER', TRUE);

-- Operator access model
INSERT INTO operator_zone_assignment (user_id, zone_id, assigned_at)
SELECT u.user_id, z.zone_id, TIMESTAMPTZ '2026-08-01 08:00+07'
  FROM app_user u JOIN parking_zone z ON
       (u.email = 'somchai.boo@muic-parking.mock'   AND z.zone_code = 'ADT') OR
       (u.email = 'wanchai.tho@muic-parking.mock'   AND z.zone_code = 'PHY') OR
       (u.email = 'prasert.kae@muic-parking.mock'   AND z.zone_code IN ('ADT','PHY')) OR
       (u.email = 'boonsong.rat@muic-parking.mock'  AND z.zone_code = 'PHY') OR
       (u.email = 'sensor-gateway@muic-parking.mock' AND z.zone_code = 'ADT');

-- ---------------------------------------------------------------------
-- Vehicles (fictional Thai plates)
-- ---------------------------------------------------------------------
INSERT INTO vehicle (owner_id, plate_number, plate_province, make, model, color, is_ev, campus_permit_no, registered_at)
SELECT u.user_id, v.plate, v.prov, v.make, v.model, v.color, v.ev, v.permit, v.reg::timestamptz
  FROM (VALUES
  ('napat.sri@student.muic-parking.mock',     '2กข 4821', 'กรุงเทพมหานคร', 'Toyota', 'Yaris Ativ', 'White',  FALSE, 'MUIC-26-0014', '2026-08-04'),
  ('chanikarn.won@student.muic-parking.mock', '1ฒต 3307', 'กรุงเทพมหานคร', 'Honda',  'City',       'Silver', FALSE, 'MUIC-26-0021', '2026-08-04'),
  ('thanawat.phr@student.muic-parking.mock',  'กษ 9142',  'นครปฐม',        'Isuzu',  'D-Max',      'Grey',   FALSE, 'MUIC-26-0033', '2026-08-05'),
  ('pimchanok.jai@student.muic-parking.mock', '3ขค 158',  'กรุงเทพมหานคร', 'BYD',    'Atto 3',     'Blue',   TRUE,  'MUIC-26-0047', '2026-08-05'),
  ('kanokwan.sir@student.muic-parking.mock',  '8กร 6620', 'กรุงเทพมหานคร', 'Mazda',  '2',          'Red',    FALSE, 'MUIC-26-0052', '2026-08-06'),
  ('phuwadol.cha@student.muic-parking.mock',  'ขจ 2275',  'นนทบุรี',       'Honda',  'Civic',      'Black',  FALSE, 'MUIC-26-0068', '2026-08-06'),
  ('siriporn.kon@student.muic-parking.mock',  '4กต 917',  'กรุงเทพมหานคร', 'Toyota', 'Corolla Cross', 'White', FALSE, 'MUIC-26-0071', '2026-08-07'),
  ('teerapat.int@student.muic-parking.mock',  'งท 5583',  'นครปฐม',        'Nissan', 'Almera',     'Silver', FALSE, 'MUIC-26-0089', '2026-08-07'),
  ('ploypailin.suw@student.muic-parking.mock','9กก 4410', 'กรุงเทพมหานคร', 'MG',     'ZS EV',      'White',  TRUE,  'MUIC-26-0093', '2026-08-08'),
  ('jirayu.wat@student.muic-parking.mock',    '7ขล 3096', 'กรุงเทพมหานคร', 'Toyota', 'Fortuner',   'Black',  FALSE, 'MUIC-26-0102', '2026-08-08'),
  ('natcha.pon@student.muic-parking.mock',    'ฌบ 781',   'นนทบุรี',       'Suzuki', 'Swift',      'Yellow', FALSE, 'MUIC-26-0115', '2026-08-11'),
  ('krittin.ana@student.muic-parking.mock',   '2กม 6154', 'กรุงเทพมหานคร', 'Honda',  'HR-V',       'Grey',   FALSE, 'MUIC-26-0128', '2026-08-11'),
  ('arisa.tha@student.muic-parking.mock',     '1กว 2039', 'กรุงเทพมหานคร', 'Mazda',  'CX-3',       'Red',    FALSE, 'MUIC-26-0136', '2026-08-12'),
  ('pongsakorn.ler@student.muic-parking.mock','ขข 4472',  'สมุทรสาคร',     'Toyota', 'Hilux Revo', 'White',  FALSE, 'MUIC-26-0141', '2026-08-12'),
  ('supitcha.mee@student.muic-parking.mock',  '6กฐ 8825', 'กรุงเทพมหานคร', 'Honda',  'Jazz',       'Blue',   FALSE, 'MUIC-26-0157', '2026-08-13'),
  ('warit.som@student.muic-parking.mock',     '5ขฉ 1360', 'กรุงเทพมหานคร', 'Tesla',  'Model 3',    'White',  TRUE,  'MUIC-26-0163', '2026-08-13'),
  ('benjamas.cho@student.muic-parking.mock',  'กธ 6698',  'นครปฐม',        'Toyota', 'Vios',       'Silver', FALSE, 'MUIC-26-0174', '2026-08-14'),
  ('nattapong.hir@student.muic-parking.mock', '3กน 7715', 'กรุงเทพมหานคร', 'BMW',    '320d',       'Black',  FALSE, 'MUIC-26-0182', '2026-08-14'),
  ('lalita.boo@student.muic-parking.mock',    '8ขอ 2247', 'กรุงเทพมหานคร', 'Honda',  'City Hatchback', 'Red', FALSE, 'MUIC-26-0196', '2026-08-15'),
  ('daniel.mer@student.muic-parking.mock',    '4ขท 905',  'กรุงเทพมหานคร', 'Mitsubishi', 'Xpander', 'Grey', FALSE, 'MUIC-26-0203', '2026-08-18'),
  ('sutthida.roj@muic-parking.mock',          '2กธ 3381', 'กรุงเทพมหานคร', 'Toyota', 'Camry',      'Grey',   FALSE, 'MUIC-26-0007', '2026-08-01'),
  ('sutthida.roj@muic-parking.mock',          '9ขพ 1126', 'กรุงเทพมหานคร', 'BYD',    'Dolphin',    'Pink',   TRUE,  'MUIC-26-0008', '2026-09-02'),
  ('james.whi@muic-parking.mock',             'ขค 7790',  'นนทบุรี',       'Honda',  'Accord',     'White',  FALSE, 'MUIC-26-0010', '2026-08-01'),
  ('wiroj.nak@muic-parking.mock',             'ฆย 2248',  'นครปฐม',        'Toyota', 'Corolla Altis', 'Silver', FALSE, 'MUIC-26-0011', '2026-08-01'),
  ('pornthip.are@muic-parking.mock',          '1กษ 5502', 'กรุงเทพมหานคร', 'Mercedes-Benz', 'C 220d', 'Black', FALSE, 'MUIC-26-0012', '2026-08-01'),
  ('hiroshi.tan@muic-parking.mock',           '6ขก 3374', 'กรุงเทพมหานคร', 'Nissan', 'Kicks e-Power', 'White', FALSE, 'MUIC-26-0013', '2026-08-01'),
  ('orathai.san@muic-parking.mock',           'กอ 4416',  'นครปฐม',        'Suzuki', 'Ciaz',       'Brown',  FALSE, 'MUIC-26-0015', '2026-08-01'),
  ('yuttana.kli@muic-parking.mock',           'บพ 1893',  'นครปฐม',        'Isuzu',  'MU-X',       'Grey',   FALSE, 'MUIC-26-0016', '2026-08-01'),
  ('ratchanee.pho@muic-parking.mock',         '7กข 6027', 'กรุงเทพมหานคร', 'Toyota', 'Yaris',      'Orange', FALSE, 'MUIC-26-0017', '2026-08-01'),
  ('surasak.dua@muic-parking.mock',           'ขม 3152',  'นครปฐม',        'Ford',   'Ranger',     'Blue',   FALSE, 'MUIC-26-0018', '2026-08-01'),
  ('malee.cha@muic-parking.mock',             '5กล 8840', 'กรุงเทพมหานคร', 'Honda',  'BR-V',       'Silver', FALSE, 'MUIC-26-0019', '2026-08-01'),
  ('jirayu.wat@student.muic-parking.mock',    '1ขบ 2290', 'กรุงเทพมหานคร', 'Mini',   'Cooper',     'Green',  FALSE, 'MUIC-26-0211', '2026-10-06')
  ) AS v(email, plate, prov, make, model, color, ev, permit, reg)
  JOIN app_user u ON u.email = v.email;

-- ---------------------------------------------------------------------
-- Simulated occupancy model for one morning (used to generate both the
-- sensor signals and the snapshot reports, so the two agree).
-- Each slot gets up to two visits; arrivals cluster before 10:00 lectures.
-- ---------------------------------------------------------------------
CREATE TEMP TABLE sim_visit AS
WITH base AS (
    SELECT s.slot_id, z.zone_code, s.slot_type,
           pg_temp.rnd('use'  || s.slot_id) AS r_use,
           pg_temp.rnd('arr'  || s.slot_id) AS r_arr,
           pg_temp.rnd('dur'  || s.slot_id) AS r_dur,
           pg_temp.rnd('use2' || s.slot_id) AS r_use2,
           pg_temp.rnd('gap'  || s.slot_id) AS r_gap,
           CASE WHEN z.zone_code = 'ADT' THEN
                CASE s.slot_type WHEN 'ACCESSIBLE' THEN 1.00 WHEN 'EV_CHARGING' THEN 1.00
                                 ELSE 1.00 END
                ELSE CASE s.slot_type WHEN 'ACCESSIBLE' THEN 0.20 ELSE 0.80 END
           END AS p_use
      FROM parking_slot s JOIN parking_zone z USING (zone_id)
),
first_visit AS (
    SELECT slot_id, zone_code, r_use2, r_gap,
           CASE zone_code
             WHEN 'ADT' THEN TIMESTAMPTZ '2026-11-23 07:10+07' + (power(r_arr, 1.3) * 155) * interval '1 minute'
             ELSE            TIMESTAMPTZ '2026-11-23 07:50+07' + (power(r_arr, 0.9) * 230) * interval '1 minute'
           END AS arrive,
           (CASE zone_code WHEN 'ADT' THEN 150 + r_dur * 260 ELSE 110 + r_dur * 250 END) * interval '1 minute' AS stay
      FROM base WHERE r_use < p_use
)
SELECT slot_id, 1 AS visit_no,
       date_trunc('minute', arrive) AS arrive,
       date_trunc('minute', arrive + stay) AS depart
  FROM first_visit
UNION ALL
-- a second car takes the space if the first one leaves before 12:30
SELECT slot_id, 2,
       date_trunc('minute', arrive + stay + (CASE zone_code WHEN 'ADT' THEN 1 + r_gap * 4 ELSE 4 + r_gap * 25 END) * interval '1 minute'),
       TIMESTAMPTZ '2026-11-23 15:30+07'
  FROM first_visit
 WHERE arrive + stay < TIMESTAMPTZ '2026-11-23 12:30+07'
   AND r_use2 < CASE zone_code WHEN 'ADT' THEN 0.99 ELSE 0.45 END;

-- ---------------------------------------------------------------------
-- Sensor signals: start-of-day status at 07:00, then one signal per
-- state change. Faulty/offline/maintenance sensors go silent.
-- ---------------------------------------------------------------------
INSERT INTO sensor_reading (sensor_id, read_at, is_occupied, distance_cm)
SELECT se.sensor_id, TIMESTAMPTZ '2026-11-23 07:00+07', FALSE,
       (255 + pg_temp.rnd('d0' || se.sensor_id) * 25)::int
  FROM sensor se WHERE se.status <> 'MAINTENANCE';

INSERT INTO sensor_reading (sensor_id, read_at, is_occupied, distance_cm)
SELECT se.sensor_id, ev.t, ev.occ,
       CASE WHEN ev.occ THEN (105 + pg_temp.rnd('d1' || se.sensor_id || ev.t) * 50)::int
                        ELSE (255 + pg_temp.rnd('d2' || se.sensor_id || ev.t) * 25)::int END
  FROM sim_visit v
  JOIN sensor se ON se.slot_id = v.slot_id
  CROSS JOIN LATERAL (VALUES (v.arrive, TRUE), (v.depart, FALSE)) AS ev(t, occ)
 WHERE ev.t <= TIMESTAMPTZ '2026-11-23 13:00+07'
   AND (se.status = 'ACTIVE'
        OR (se.status = 'FAULTY' AND ev.t < TIMESTAMPTZ '2026-11-23 09:12+07'))
ON CONFLICT (sensor_id, read_at) DO NOTHING;

UPDATE sensor se SET last_heartbeat_at = CASE se.status
        WHEN 'ACTIVE'  THEN TIMESTAMPTZ '2026-11-23 13:00+07'
        WHEN 'FAULTY'  THEN TIMESTAMPTZ '2026-11-23 09:12+07'
        WHEN 'OFFLINE' THEN TIMESTAMPTZ '2026-11-23 07:00+07'
        ELSE NULL END;

-- ---------------------------------------------------------------------
-- Availability snapshot reports, inserted one at a time in the order the
-- system RECEIVED them (the validation trigger depends on that order).
--   ADT: sensor gateway (SYSTEM) every 5 min, 07:00–13:00,
--        with a gateway outage 11:05–11:35 -> ADT becomes STALE.
--   PHY: security guard walk-round about every 8 min (count +/-2 error),
--        with a break 10:20–10:50 -> PHY becomes STALE.
-- Plus four deliberately bad reports that the rules must reject.
-- ---------------------------------------------------------------------
CREATE TEMP TABLE sim_report AS
WITH times AS (
    SELECT 'ADT' AS zone_code, t AS observed_at, t + interval '20 seconds' AS received_at,
           'sensor-gateway@muic-parking.mock' AS email, 'SENSOR_AGGREGATE_SIM'::report_source AS src
      FROM generate_series(TIMESTAMPTZ '2026-11-23 07:00+07', TIMESTAMPTZ '2026-11-23 13:00+07', interval '5 minutes') t
     WHERE NOT (t > TIMESTAMPTZ '2026-11-23 11:05+07' AND t < TIMESTAMPTZ '2026-11-23 11:35+07')
    UNION ALL
    SELECT 'PHY', t + (pg_temp.rnd('j' || t) * 3)::int * interval '1 minute',
           t + (pg_temp.rnd('j' || t) * 3)::int * interval '1 minute'
             + (30 + pg_temp.rnd('rx' || t) * 120)::int * interval '1 second',
           CASE WHEN t < TIMESTAMPTZ '2026-11-23 10:00+07' THEN 'wanchai.tho@muic-parking.mock'
                ELSE 'prasert.kae@muic-parking.mock' END,
           'OPERATOR_MANUAL'
      FROM generate_series(TIMESTAMPTZ '2026-11-23 07:04+07', TIMESTAMPTZ '2026-11-23 12:58+07', interval '8 minutes') t
     WHERE NOT (t > TIMESTAMPTZ '2026-11-23 10:20+07' AND t < TIMESTAMPTZ '2026-11-23 10:50+07')
)
SELECT tm.*, z.zone_id, z.capacity,
       z.capacity - (SELECT count(*) FROM sim_visit v JOIN parking_slot s USING (slot_id)
                      WHERE s.zone_id = z.zone_id
                        AND v.arrive <= tm.observed_at AND v.depart > tm.observed_at) AS true_free
  FROM times tm JOIN parking_zone z USING (zone_code);

DO $$
DECLARE r RECORD;
BEGIN
    FOR r IN
        SELECT zone_id, email, src, observed_at, received_at, note,
               CASE WHEN add_error   -- simulated human counting error of +/-2, kept in range
                    THEN greatest(0, least(capacity, true_free + (round(pg_temp.rnd('err' || observed_at) * 4) - 2)::int))
                    ELSE true_free END AS cnt
          FROM (
            SELECT zone_id, email, src, observed_at, received_at, capacity, true_free, NULL::text AS note,
                   src = 'OPERATOR_MANUAL' AS add_error
              FROM sim_report
            UNION ALL
            -- (a) late arrival: guard's 09:30 count only syncs at 09:47, after the 09:44 report
            SELECT z.zone_id, 'wanchai.tho@muic-parking.mock', 'OPERATOR_MANUAL',
                   TIMESTAMPTZ '2026-11-23 09:30+07', TIMESTAMPTZ '2026-11-23 09:47+07', z.capacity, 4,
                   'Phone was offline; report synced late', FALSE
              FROM parking_zone z WHERE z.zone_code = 'PHY'
            UNION ALL
            -- (b) typo: 900 instead of 9
            SELECT z.zone_id, 'prasert.kae@muic-parking.mock', 'OPERATOR_MANUAL',
                   TIMESTAMPTZ '2026-11-23 11:15+07', TIMESTAMPTZ '2026-11-23 11:15:40+07', z.capacity, 900,
                   'Typing mistake', FALSE
              FROM parking_zone z WHERE z.zone_code = 'PHY'
            UNION ALL
            -- (c) a student driver tries to submit a count
            SELECT z.zone_id, 'jirayu.wat@student.muic-parking.mock', 'OPERATOR_MANUAL',
                   TIMESTAMPTZ '2026-11-23 09:02+07', TIMESTAMPTZ '2026-11-23 09:02:30+07', z.capacity, 40,
                   'Driver attempted update', FALSE
              FROM parking_zone z WHERE z.zone_code = 'ADT'
            UNION ALL
            -- (d) deactivated guard account still trying to report
            SELECT z.zone_id, 'boonsong.rat@muic-parking.mock', 'OPERATOR_MANUAL',
                   TIMESTAMPTZ '2026-11-23 08:41+07', TIMESTAMPTZ '2026-11-23 08:41:50+07', z.capacity, 30,
                   'Inactive account', FALSE
              FROM parking_zone z WHERE z.zone_code = 'PHY'
          ) x
         ORDER BY received_at
    LOOP
        INSERT INTO availability_report
            (zone_id, reported_by, available_count, observed_at, received_at, source, is_simulated, note)
        SELECT r.zone_id, u.user_id, r.cnt, r.observed_at, r.received_at, r.src, TRUE, r.note
          FROM app_user u WHERE u.email = r.email;
    END LOOP;
END $$;
