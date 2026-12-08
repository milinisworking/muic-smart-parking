import { query } from '../db/pool.js'

// Zone totals are derived from per-spot reports by zone_spot_availability() (database/04_spots_sessions.sql).
export interface ZoneRow {
  zone_id: number
  zone_code: string
  zone_name: string
  capacity: number
  available_count: number
  parked_count: number
  occupied_count: number
  in_session_count: number
  stale_count: number
  unknown_count: number
  latest_observed_at: Date | null
  availability_status: string
}

export interface SpotRow {
  slot_code: string
  level_or_row: string
  slot_number: number
  spot_status: string
  observed_at: Date | null
  session_driver_id: number | null
}

export async function listZoneAvailability(): Promise<ZoneRow[]> {
  return query<ZoneRow>(
    `WITH availability AS (
       SELECT * FROM zone_spot_availability(now())
     ),
     parked AS (
       SELECT zone_id,
              count(*) FILTER (
                WHERE spot_status = 'IN_SESSION' OR reported_state = 'OCCUPIED'
              )::int AS parked_count
         FROM spot_inventory(now())
        GROUP BY zone_id
     )
     SELECT a.zone_id, a.zone_code, a.zone_name, a.capacity, a.available_count,
            COALESCE(p.parked_count, 0) AS parked_count, a.occupied_count, a.in_session_count,
            a.stale_count, a.unknown_count, a.latest_observed_at, a.availability_status
       FROM availability a
       LEFT JOIN parked p ON p.zone_id = a.zone_id`,
  )
}

// Latest status of every spot in a zone, with reservation/session state already applied by the database.
export async function listZoneSpots(zoneId: number): Promise<SpotRow[]> {
  return query<SpotRow>(
    `SELECT slot_code, level_or_row, slot_number, spot_status, observed_at, session_driver_id
       FROM spot_inventory(now())
      WHERE zone_id = $1
      ORDER BY level_or_row, slot_number`,
    [zoneId],
  )
}

export async function zoneExists(zoneId: number): Promise<boolean> {
  const rows = await query<{ zone_id: number }>(
    'SELECT zone_id FROM parking_zone WHERE zone_id = $1 AND is_active',
    [zoneId],
  )
  return rows.length > 0
}

export interface SlotRow {
  slot_id: number
  zone_id: number
  slot_code: string
  level_or_row: string
}

// A spot belongs to a zone and a section (level L1-L3 or row A-C); all three must match.
export async function findSlot(zoneId: number, section: string, spotNumber: number): Promise<SlotRow | undefined> {
  const rows = await query<SlotRow>(
    `SELECT slot_id, zone_id, slot_code, level_or_row
       FROM parking_slot
      WHERE zone_id = $1 AND level_or_row = $2 AND is_active
        AND slot_code ~ '-[0-9]+$' AND split_part(slot_code, '-', 2)::int = $3`,
    [zoneId, section, spotNumber],
  )
  return rows[0]
}

export async function findSlotByCode(zoneId: number, slotCode: string): Promise<SlotRow | undefined> {
  const rows = await query<SlotRow>(
    `SELECT slot_id, zone_id, slot_code, level_or_row
       FROM parking_slot
      WHERE zone_id = $1 AND slot_code = $2 AND is_active`,
    [zoneId, slotCode],
  )
  return rows[0]
}

export async function getFreshnessThresholdMinutes(): Promise<number | null> {
  const rows = await query<{ setting_value: string }>(
    "SELECT setting_value FROM system_setting WHERE setting_key = 'freshness_threshold_minutes'",
  )
  const value = Number(rows[0]?.setting_value)
  return Number.isFinite(value) ? value : null
}

export async function getDatabaseNow(): Promise<Date> {
  const rows = await query<{ now: Date }>('SELECT now() AS now')
  return rows[0]!.now
}
