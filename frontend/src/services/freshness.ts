import type { ApiZone, ZoneStatus } from '../api/types'

export interface FreshnessResult {
  status: ZoneStatus
  updatedMinutesAgo: number | null
}

/**
 * Maps the database status (zone_spot_availability) to the four statuses the UI shows.
 * LIMITED is still available. Anything unrecognised is Unknown, never Full.
 */
export function zoneStatusFromServer(value: string | undefined): ZoneStatus | null {
  switch (value?.toUpperCase()) {
    case 'AVAILABLE':
    case 'LIMITED':
      return 'Available'
    case 'FULL':
      return 'Full'
    case 'STALE':
      return 'Stale'
    case 'UNKNOWN':
      return 'Unknown'
    default:
      return null
  }
}

function minutesAgo(observedAt: string | null, serverNow: number): number | null {
  if (!observedAt) return null
  const observedTime = Date.parse(observedAt)
  if (!Number.isFinite(observedTime) || !Number.isFinite(serverNow)) return null
  return Math.max(0, Math.floor((serverNow - observedTime) / 60_000))
}

/** Client-side fallback, used only in mock mode when the server does not provide a status. */
export function getFreshness(
  observedAt: string | null,
  available: number,
  serverNow: number,
  thresholdMinutes: number,
): FreshnessResult {
  const elapsedMinutes = minutesAgo(observedAt, serverNow)
  if (elapsedMinutes === null) return { status: 'Unknown', updatedMinutesAgo: null }
  const elapsedMs = serverNow - Date.parse(observedAt!)
  // Same boundary as the database: older than the threshold (not "threshold + 1 min") is stale.
  if (elapsedMs > thresholdMinutes * 60_000) return { status: 'Stale', updatedMinutesAgo: elapsedMinutes }
  return {
    status: available <= 0 ? 'Full' : 'Available',
    updatedMinutesAgo: elapsedMinutes,
  }
}

export function applyFreshness(
  zone: ApiZone,
  serverNow: number,
  thresholdMinutes: number,
): ApiZone {
  if (zone.statusFromServer) {
    return { ...zone, updatedMinutesAgo: minutesAgo(zone.observedAt, serverNow) }
  }
  return { ...zone, ...getFreshness(zone.observedAt, zone.available, serverNow, thresholdMinutes) }
}

export function freshnessThreshold(serverValue: number | null, envValue: string | undefined): number {
  if (serverValue !== null && Number.isFinite(serverValue) && serverValue >= 0) return serverValue
  const configured = Number(envValue)
  return Number.isFinite(configured) && configured >= 0 ? configured : 10
}

/** A count is only meaningful when the status is fresh; Stale/Unknown zones show no number. */
export function displayAvailable(zone: Pick<ApiZone, 'status' | 'available'>): string {
  return zone.status === 'Available' || zone.status === 'Full' ? String(zone.available) : '–'
}

/** Show known occupied spots (including active sessions), excluding stale/unknown spots. */
export function displayParked(zone: Pick<ApiZone, 'capacity' | 'available' | 'parked' | 'staleSpots' | 'unknownSpots'>): string {
  const parked = zone.parked
    ?? zone.capacity - zone.available - (zone.staleSpots ?? 0) - (zone.unknownSpots ?? 0)
  return String(Math.max(0, parked))
}
