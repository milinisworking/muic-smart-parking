-- =====================================================================
-- 05: demo fee with free first minutes (decided by the team on 4 Dec).
--   up to and including 5:00          -> ฿0
--   5:01 .. 1:00:00                   -> ฿20
--   1:00:01 .. 2:00:00                -> ฿40   (+฿20 per started hour)
-- Hours are counted from the start of the session. Not a real tariff;
-- payment is never verified. Loaded after 04_spots_sessions.sql.
-- =====================================================================
SET search_path = parking, public;

INSERT INTO system_setting (setting_key, setting_value, description) VALUES
('demo_fee_free_minutes', '5',
 'A session stopped within this many minutes costs nothing. Longer sessions pay demo_fee_baht_per_hour per started hour.')
ON CONFLICT (setting_key) DO NOTHING;

UPDATE system_setting
   SET description = 'Demo parking fee per started hour, after the free minutes (demo_fee_free_minutes). Not a real tariff; payment is never verified.'
 WHERE setting_key = 'demo_fee_baht_per_hour';

-- Same signature as in 04, so stop_session() and the release trigger use it unchanged.
CREATE OR REPLACE FUNCTION demo_fee(p_start TIMESTAMPTZ, p_end TIMESTAMPTZ)
RETURNS INT LANGUAGE sql STABLE AS $$
    SELECT CASE
             WHEN extract(epoch FROM (p_end - p_start))
                  <= 60 * (SELECT setting_value::numeric FROM system_setting WHERE setting_key = 'demo_fee_free_minutes')
             THEN 0
             ELSE ceil(extract(epoch FROM (p_end - p_start)) / 3600.0)::int
                  * (SELECT setting_value::int FROM system_setting WHERE setting_key = 'demo_fee_baht_per_hour')
           END;
$$;
