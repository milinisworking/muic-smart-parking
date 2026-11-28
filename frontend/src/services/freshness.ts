import type { ApiZone, ZoneStatus } from '../api/types'

export interface FreshnessResult {
  status: ZoneStatus
  updatedMinutesAgo: number | null
}

export function getFreshness(
  observedAt: string | null,
  available: number,
  serverNow: number,
  thresholdMinutes: number,
): FreshnessResult {
  if (!observedAt) return { status: 'Unknown', updatedMinutesAgo: null }
  const observedTime = Date.parse(observedAt)
  if (!Number.isFinite(observedTime) || !Number.isFinite(serverNow)) {
    return { status: 'Unknown', updatedMinutesAgo: null }
  }
  const elapsedMinutes = Math.max(0, Math.floor((serverNow - observedTime) / 60_000))
  if (elapsedMinutes > thresholdMinutes) return { status: 'Stale', updatedMinutesAgo: elapsedMinutes }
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
  return { ...zone, ...getFreshness(zone.observedAt, zone.available, serverNow, thresholdMinutes) }
}

export function freshnessThreshold(serverValue: number | null, envValue: string | undefined): number {
  if (serverValue !== null && Number.isFinite(serverValue) && serverValue >= 0) return serverValue
  const configured = Number(envValue)
  return Number.isFinite(configured) && configured >= 0 ? configured : 10
}
