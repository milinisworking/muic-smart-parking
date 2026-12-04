import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  mockConfirmPayment,
  mockLogin,
  mockStartSession,
  mockSpotReports,
  mockStopSession,
  mockSubmitSpotReport,
  mockZones,
  mockZoneSpots,
} from './api'

// Node has no browser storage; a small in-memory stand-in is enough for the mock API.
class MemoryStorage {
  private data = new Map<string, string>()
  getItem(key: string) { return this.data.get(key) ?? null }
  setItem(key: string, value: string) { this.data.set(key, String(value)) }
  removeItem(key: string) { this.data.delete(key) }
  clear() { this.data.clear() }
}

const T0 = new Date('2026-12-03T05:00:00.000Z')
const phy = async () => (await mockZones()).zones.find((zone) => zone.id === 'phy')!
const spot = async (id: string) => (await mockZoneSpots('phy')).spots.find((candidate) => candidate.id === id)!
const asDriver = (email: string) => mockLogin(email, 'any-password')
const asOperator = () => mockLogin('operator1@gmail.com', '123456789')

beforeEach(() => {
  vi.stubGlobal('localStorage', new MemoryStorage())
  vi.stubGlobal('sessionStorage', new MemoryStorage())
  vi.useFakeTimers()
  vi.setSystemTime(T0)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('mock mode keeps zone data current after every change', () => {
  it('after an operator releases a driver\'s spot, the zone is up to date, not Stale', async () => {
    await asDriver('driver@example.test')
    expect(await phy()).toMatchObject({ status: 'Available', available: 4 })
    await mockStartSession('phy', 'A-01')
    expect((await phy()).available).toBe(3)

    vi.setSystemTime(new Date(T0.getTime() + 15 * 60_000)) // the driver parks for 15 minutes
    await asOperator()
    const report = await mockSubmitSpotReport({ zoneId: 'phy', sectionId: 'A', spotNumber: 1, available: true })
    expect(report.releasedSessionId).not.toBeNull()

    await asDriver('driver@example.test')
    const zone = await phy()
    expect(zone.status).toBe('Available')
    expect(zone.available).toBe(4)
    expect(zone.staleSpots).toBe(0)
    expect(zone.updatedMinutesAgo).toBe(0)
    expect((await spot('A-01')).status).toBe('available')
  })

  it('a spot freed by the driver\'s own payment is available at once', async () => {
    await asDriver('driver@example.test')
    await mockStartSession('phy', 'A-02')
    vi.setSystemTime(new Date(T0.getTime() + 40 * 60_000))
    await mockStopSession()
    await mockConfirmPayment()
    expect((await spot('A-02')).status).toBe('available')
    expect(await phy()).toMatchObject({ status: 'Available', available: 4, staleSpots: 0 })
  })

  it('the zone count follows every report immediately', async () => {
    await asOperator()
    await mockSubmitSpotReport({ zoneId: 'phy', sectionId: 'B', spotNumber: 5, available: true })
    expect((await phy()).available).toBe(5)
    vi.setSystemTime(new Date(T0.getTime() + 60_000))
    await mockSubmitSpotReport({ zoneId: 'phy', sectionId: 'A', spotNumber: 1, available: false })
    expect((await phy()).available).toBe(4)
  })

  it('keeps an optional operator note on the report and in its history', async () => {
    await asOperator()
    const report = await mockSubmitSpotReport({
      zoneId: 'phy',
      sectionId: 'A',
      spotNumber: 1,
      available: false,
      note: '  Vehicle still present  ',
    })
    expect(report.note).toBe('Vehicle still present')
    const history = await mockSpotReports({ page: 1, pageSize: 10 })
    expect(history.reports[0]?.note).toBe('Vehicle still present')
  })

  it('spots used earlier (A-02, A-03 by two accounts) stay current like every other spot, not "old data"', async () => {
    for (const [email, spotId] of [['first@example.test', 'A-02'], ['second@example.test', 'A-03']] as const) {
      await asDriver(email)
      await mockStartSession('phy', spotId)
      await mockStopSession()
      await mockConfirmPayment()
    }
    await asOperator()
    await mockSubmitSpotReport({ zoneId: 'phy', sectionId: 'B', spotNumber: 5, available: true })

    vi.setSystemTime(new Date(T0.getTime() + 45 * 60_000)) // much later, no new activity
    await asDriver('first@example.test')
    for (const id of ['A-02', 'A-03', 'B-05', 'A-01', 'C-30']) {
      expect((await spot(id)).status, id).not.toBe('stale')
    }
    expect((await spot('A-02')).status).toBe('available')
    expect((await spot('A-03')).status).toBe('available')
    expect(await phy()).toMatchObject({ status: 'Available', available: 5, staleSpots: 0 })
  })
})
