import { describe, expect, it } from 'vitest'
import type { ApiZone } from '../api/types'
import { applyFreshness, displayAvailable, displayParked, getFreshness, zoneStatusFromServer } from './freshness'

describe('getFreshness', () => {
  it('uses server time so client clock skew does not affect the status', () => {
    const serverNow = Date.parse('2026-11-28T03:00:00.000Z')
    const observedAt = '2026-11-28T02:54:00.000Z'

    expect(getFreshness(observedAt, 4, serverNow, 10)).toEqual({
      status: 'Available',
      updatedMinutesAgo: 6,
    })
  })

  it('distinguishes fresh full, stale, and unknown observations', () => {
    const serverNow = Date.parse('2026-11-28T03:00:00.000Z')
    expect(getFreshness('2026-11-28T02:59:00.000Z', 0, serverNow, 10).status).toBe('Full')
    expect(getFreshness('2026-11-28T02:40:00.000Z', 5, serverNow, 10).status).toBe('Stale')
    expect(getFreshness(null, 5, serverNow, 10).status).toBe('Unknown')
  })

  it('uses the same boundary as the database: exactly 10 min is fresh, 10 min 1 s is stale', () => {
    const observedAt = '2026-11-28T03:00:00.000Z'
    expect(getFreshness(observedAt, 3, Date.parse('2026-11-28T03:10:00.000Z'), 10).status).toBe('Available')
    expect(getFreshness(observedAt, 3, Date.parse('2026-11-28T03:10:01.000Z'), 10).status).toBe('Stale')
    expect(getFreshness(observedAt, 3, Date.parse('2026-11-28T03:10:59.000Z'), 10).status).toBe('Stale')
  })
})

describe('server-provided status', () => {
  const zone: ApiZone = {
    id: '1', name: 'Z', capacity: 10, available: 0, observedAt: '2026-11-28T03:00:00.000Z',
    source: 'simulated', status: 'Stale', updatedMinutesAgo: null, statusFromServer: true,
  }

  it('maps every database status, and never maps an unknown value to Full', () => {
    expect(['AVAILABLE', 'LIMITED', 'FULL', 'STALE', 'UNKNOWN', 'bogus', undefined].map(zoneStatusFromServer))
      .toEqual(['Available', 'Available', 'Full', 'Stale', 'Unknown', null, null])
  })

  it('keeps the server status even when the client would compute Full', () => {
    const result = applyFreshness(zone, Date.parse('2026-11-28T03:01:00.000Z'), 10)
    expect(result.status).toBe('Stale')
    expect(result.updatedMinutesAgo).toBe(1)
  })

  it('shows no count for Stale or Unknown zones, so 0 is never read as Full', () => {
    expect(displayAvailable({ status: 'Stale', available: 0 })).toBe('–')
    expect(displayAvailable({ status: 'Unknown', available: 0 })).toBe('–')
    expect(displayAvailable({ status: 'Full', available: 0 })).toBe('0')
    expect(displayAvailable({ status: 'Available', available: 7 })).toBe('7')
  })
})

describe('displayParked', () => {
  it('shows the number of parked cars rather than the number of available spaces', () => {
    expect(displayParked({
      capacity: 90, available: 0, parked: 90,
    })).toBe('90')
    expect(displayParked({
      capacity: 90, available: 90, parked: 0,
    })).toBe('0')
    expect(displayParked({
      capacity: 90, available: 40, parked: 50,
    })).toBe('50')
  })

  it('shows last-known parked counts even when zone data is stale or incomplete', () => {
    expect(displayParked({
      capacity: 90, available: 0, parked: 50,
    })).toBe('50')
    expect(displayParked({
      capacity: 90, available: 0, parked: 0,
    })).toBe('0')
  })
})
