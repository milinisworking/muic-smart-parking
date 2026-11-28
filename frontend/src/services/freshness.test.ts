import { describe, expect, it } from 'vitest'
import { getFreshness } from './freshness'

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
})
