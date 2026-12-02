import { query } from '../db/pool.js'

export interface ZoneRow {
  zone_id: number
  zone_code: string
  zone_name: string
  capacity: number
  available_count: number | null
  observed_at: Date | null
  source: string | null
  is_simulated: boolean | null
  freshness: string
  availability_status: string
}

export async function listZoneAvailability(): Promise<ZoneRow[]> {
  return query<ZoneRow>('SELECT * FROM zone_availability(now())')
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
