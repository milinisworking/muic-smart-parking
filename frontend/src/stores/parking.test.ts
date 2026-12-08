import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiZone, ZoneListResult } from '../api/types'
import { apiAdapter } from '../services/apiAdapter'
import { useParkingStore } from './parking'

const zone: ApiZone = {
  id: '1',
  name: 'Parking zone',
  capacity: 90,
  available: 20,
  parked: 70,
  observedAt: '2026-12-08T10:00:00.000Z',
  source: 'simulated',
  status: 'Available',
  updatedMinutesAgo: 0,
}

function zoneResult(): ZoneListResult {
  return {
    zones: [zone],
    serverNow: Date.parse('2026-12-08T10:00:00.000Z'),
    freshnessThresholdMinutes: 10,
  }
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.restoreAllMocks()
})

describe('parking zone refresh', () => {
  it('keeps cached zones visible while a background refresh is in progress', async () => {
    const parking = useParkingStore()
    parking.zones = [zone]
    parking.zonesLoaded = true
    let resolveRefresh!: (result: ZoneListResult) => void
    vi.spyOn(apiAdapter, 'zones').mockReturnValue(new Promise((resolve) => {
      resolveRefresh = resolve
    }))

    const refresh = parking.loadZones()

    expect(parking.zonesLoading).toBe(false)
    expect(parking.zones).toEqual([zone])

    resolveRefresh(zoneResult())
    await expect(refresh).resolves.toBe(true)
    expect(parking.zonesLoading).toBe(false)
  })

  it('keeps cached zones visible when a background refresh fails', async () => {
    const parking = useParkingStore()
    parking.zones = [zone]
    parking.zonesLoaded = true
    vi.spyOn(apiAdapter, 'zones').mockRejectedValue(new Error('Network unavailable'))

    await expect(parking.loadZones()).resolves.toBe(false)

    expect(parking.zones).toEqual([zone])
    expect(parking.zonesLoaded).toBe(true)
    expect(parking.zonesError).not.toBe('')
    expect(parking.zonesLoading).toBe(false)
  })
})
