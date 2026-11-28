import type { ApiZone, ZoneListResult } from '../api/types'
import { apiAdapter } from './apiAdapter'
import { applyFreshness, freshnessThreshold } from './freshness'

const FALLBACK_THRESHOLD = import.meta.env.VITE_FRESHNESS_THRESHOLD_MIN

export interface FreshZoneResult {
  zones: ApiZone[]
  serverNow: number
  freshnessThresholdMinutes: number
}

export async function getZones(): Promise<FreshZoneResult> {
  const response: ZoneListResult = await apiAdapter.zones()
  const threshold = freshnessThreshold(response.freshnessThresholdMinutes, FALLBACK_THRESHOLD)
  return {
    zones: response.zones.map((zone) => applyFreshness(zone, response.serverNow, threshold)),
    serverNow: response.serverNow,
    freshnessThresholdMinutes: threshold,
  }
}

export async function getZone(id: string): Promise<{
  zone: ApiZone
  serverNow: number
  freshnessThresholdMinutes: number
}> {
  const response = await apiAdapter.zone(id)
  const threshold = freshnessThreshold(response.freshnessThresholdMinutes, FALLBACK_THRESHOLD)
  return {
    zone: applyFreshness(response.zone, response.serverNow, threshold),
    serverNow: response.serverNow,
    freshnessThresholdMinutes: threshold,
  }
}
