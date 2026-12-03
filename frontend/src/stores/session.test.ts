import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ParkingSession } from '../api/types'

vi.mock('../services/sessions', () => ({
  getCurrentSession: vi.fn(),
  startSession: vi.fn(),
  stopSession: vi.fn(),
  confirmPayment: vi.fn(),
}))

import * as sessions from '../services/sessions'
import { useSessionStore } from './session'

const active: ParkingSession = {
  id: '5', zoneId: '2', zoneName: 'Physics', spotId: 'A-07', section: 'A', status: 'active',
  startedAt: '2026-11-28T03:00:00.000Z', stoppedAt: null, feeBaht: null, completedAt: null, completion: null, paymentDeclaredAt: null,
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.resetAllMocks()
})

describe('session store', () => {
  it('notices when an operator closed the session between two polls', async () => {
    const store = useSessionStore()
    vi.mocked(sessions.getCurrentSession).mockResolvedValueOnce(active).mockResolvedValueOnce(null)
    await store.load()
    expect(store.endedElsewhere).toBe(false)
    await store.load()
    expect(store.session).toBeNull()
    expect(store.endedElsewhere).toBe(true)
  })

  it('does not report "ended elsewhere" after the driver confirmed payment themselves', async () => {
    const store = useSessionStore()
    vi.mocked(sessions.getCurrentSession).mockResolvedValueOnce(active).mockResolvedValueOnce(null)
    vi.mocked(sessions.confirmPayment).mockResolvedValue({ ...active, status: 'completed', completion: 'driver_self_confirmed' })
    await store.load()
    await store.confirmPayment()
    await store.load()
    expect(store.receipt?.completion).toBe('driver_self_confirmed')
    expect(store.endedElsewhere).toBe(false)
  })

  it('keeps no session when the server rejects a start (for example, the spot was just taken)', async () => {
    const store = useSessionStore()
    vi.mocked(sessions.startSession).mockRejectedValue(new Error('SPOT_TAKEN'))
    await expect(store.start('2', 'A-07')).rejects.toThrow('SPOT_TAKEN')
    expect(store.session).toBeNull()
  })
})
