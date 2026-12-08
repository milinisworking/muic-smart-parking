import * as repo from '../../repositories/zones.repository.js'

export interface ZoneDto {
  id: string
  name: string
  capacity: number
  available: number
  parked: number
  observedAt: string | null
  source: string
  code: string
  freshness: string
  availabilityStatus: string
  occupied: number
  inSession: number
  stale: number
  unknown: number
}

export type SpotStatus = 'available' | 'occupied' | 'in_session' | 'stale' | 'unknown'

export interface SpotDto {
  id: string
  section: string
  number: number
  status: SpotStatus
  observedAt: string | null
  heldByYou: boolean
}

export interface ZonesResult {
  now: string
  freshnessThresholdMinutes: number | null
}

export function toSource(dbSource: string | null): string {
  if (dbSource === 'OPERATOR_MANUAL') return 'manual'
  return dbSource ? 'simulated' : 'unknown'
}

function toFreshness(status: string): string {
  if (status === 'STALE' || status === 'UNKNOWN') return status
  return 'FRESH'
}

// Status comes from the database (zone_spot_availability); the API only renames fields.
export function toZoneDto(row: repo.ZoneRow): ZoneDto {
  return {
    id: String(row.zone_id),
    name: row.zone_name,
    capacity: row.capacity,
    available: row.available_count,
    parked: row.parked_count,
    observedAt: row.latest_observed_at ? row.latest_observed_at.toISOString() : null,
    // Every spot report is simulated or manual demo data; never "live".
    source: row.latest_observed_at ? 'simulated' : 'unknown',
    code: row.zone_code,
    freshness: toFreshness(row.availability_status),
    availabilityStatus: row.availability_status,
    occupied: row.occupied_count,
    inSession: row.in_session_count,
    stale: row.stale_count,
    unknown: row.unknown_count,
  }
}

const SPOT_STATUS: Record<string, SpotStatus> = {
  AVAILABLE: 'available',
  OCCUPIED: 'occupied',
  IN_SESSION: 'in_session',
  STALE: 'stale',
  UNKNOWN: 'unknown',
}

// Other drivers' ids are never exposed; the client only learns whether the spot is held by the caller.
export function toSpotDto(row: repo.SpotRow, userId: number): SpotDto {
  return {
    id: row.slot_code,
    section: row.level_or_row,
    number: row.slot_number,
    status: SPOT_STATUS[row.spot_status] ?? 'unknown',
    observedAt: row.observed_at ? row.observed_at.toISOString() : null,
    heldByYou: row.session_driver_id === userId,
  }
}

async function meta(): Promise<ZonesResult> {
  const [now, freshnessThresholdMinutes] = await Promise.all([
    repo.getDatabaseNow(),
    repo.getFreshnessThresholdMinutes(),
  ])
  return { now: now.toISOString(), freshnessThresholdMinutes }
}

export async function listZones(): Promise<ZonesResult & { zones: ZoneDto[] }> {
  const [rows, info] = await Promise.all([repo.listZoneAvailability(), meta()])
  return { zones: rows.map(toZoneDto), ...info }
}

export async function getZone(id: number): Promise<(ZonesResult & { zone: ZoneDto }) | undefined> {
  const [rows, info] = await Promise.all([repo.listZoneAvailability(), meta()])
  const row = rows.find((r) => r.zone_id === id)
  return row ? { zone: toZoneDto(row), ...info } : undefined
}

export async function getZoneSpots(
  id: number,
  userId: number,
): Promise<(ZonesResult & { zoneId: string; spots: SpotDto[] }) | undefined> {
  if (!(await repo.zoneExists(id))) return undefined
  const [rows, info] = await Promise.all([repo.listZoneSpots(id), meta()])
  return { zoneId: String(id), spots: rows.map((row) => toSpotDto(row, userId)), ...info }
}
