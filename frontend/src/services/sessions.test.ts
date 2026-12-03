import { describe, expect, it } from 'vitest'
import { isParkingSession, isSpotInventoryPayload } from '../api/types'
import { elapsedSeconds, formatDuration } from './sessions'

describe('session timer', () => {
  it('counts from start to now while active, and freezes at the stop time', () => {
    const now = Date.parse('2026-11-28T04:01:05.000Z')
    expect(elapsedSeconds({ startedAt: '2026-11-28T03:00:00.000Z', stoppedAt: null }, now)).toBe(3665)
    expect(elapsedSeconds({ startedAt: '2026-11-28T03:00:00.000Z', stoppedAt: '2026-11-28T03:30:00.000Z' }, now)).toBe(1800)
    expect(formatDuration(3665)).toBe('01:01:05')
  })

  it('never shows a negative duration when the client clock is behind the server', () => {
    expect(elapsedSeconds({ startedAt: '2026-11-28T03:00:00.000Z', stoppedAt: null }, Date.parse('2026-11-28T02:59:00.000Z'))).toBe(0)
  })
})

describe('response guards', () => {
  it('accepts the contract session shape and rejects unknown statuses', () => {
    const session = {
      id: '5', zoneId: '2', zoneName: 'Physics', spotId: 'A-07', section: 'A', status: 'payment_pending',
      startedAt: '2026-11-28T03:00:00.000Z', stoppedAt: '2026-11-28T04:00:00.000Z', feeBaht: 20,
      completedAt: null, completion: null, paymentDeclaredAt: null,
    }
    expect(isParkingSession(session)).toBe(true)
    expect(isParkingSession({ ...session, status: 'paid' })).toBe(false)
  })

  it('accepts the spot inventory shape and rejects an unknown spot status', () => {
    const spot = { id: 'L1-001', section: 'L1', number: 1, status: 'in_session', observedAt: null, heldByYou: false }
    expect(isSpotInventoryPayload({ zoneId: '1', spots: [spot], now: '2026-11-28T03:00:00.000Z' })).toBe(true)
    expect(isSpotInventoryPayload({ zoneId: '1', spots: [{ ...spot, status: 'free' }] })).toBe(false)
  })
})
