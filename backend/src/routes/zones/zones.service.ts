import * as repo from '../../repositories/zones.repository.js'

export interface ZoneDto {
  id: string
  name: string
  capacity: number
  available: number
  observedAt: string | null
  source: string
  code: string
  freshness: string
  availabilityStatus: string
}

export interface ZonesResult {
  now: string
  freshnessThresholdMinutes: number | null
}

export function toSource(dbSource: string | null): string {
  if (dbSource === 'OPERATOR_MANUAL') return 'manual'
  return dbSource ? 'simulated' : 'unknown'
}

// The frontend contract requires a numeric `available`; a zone that never reported has observedAt = null (shown as Unknown).
export function toZoneDto(row: repo.ZoneRow): ZoneDto {
  return {
    id: String(row.zone_id),
    name: row.zone_name,
    capacity: row.capacity,
    available: row.available_count ?? 0,
    observedAt: row.observed_at ? row.observed_at.toISOString() : null,
    source: toSource(row.source),
    code: row.zone_code,
    freshness: row.freshness,
    availabilityStatus: row.availability_status,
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
