import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/repositories/auth.repository.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/repositories/auth.repository.js')>()),
  findUserById: vi.fn(),
}))
vi.mock('../src/repositories/zones.repository.js', () => ({
  listZoneAvailability: vi.fn(),
  listZoneSpots: vi.fn(),
  zoneExists: vi.fn(),
  findSlot: vi.fn(),
  findSlotByCode: vi.fn(),
  getFreshnessThresholdMinutes: vi.fn(),
  getDatabaseNow: vi.fn(),
}))

import { createApp } from '../src/app.js'
import * as authRepo from '../src/repositories/auth.repository.js'
import * as repo from '../src/repositories/zones.repository.js'
import { issueToken } from '../src/routes/auth/auth.service.js'

const app = createApp()
const cookie = () => `parkly_session=${issueToken(7)}`

const counts = { parked_count: 0, occupied_count: 0, in_session_count: 0, stale_count: 0, unknown_count: 0 }
const rows: repo.ZoneRow[] = [
  { ...counts, zone_id: 1, zone_code: 'ADT', zone_name: 'Aditayathorn', capacity: 150, available_count: 4, parked_count: 146, occupied_count: 146,
    latest_observed_at: new Date('2026-11-28T03:00:00Z'), availability_status: 'LIMITED' },
  { ...counts, zone_id: 2, zone_code: 'PHY', zone_name: 'Physics', capacity: 90, available_count: 0, unknown_count: 90,
    latest_observed_at: null, availability_status: 'UNKNOWN' },
  { ...counts, zone_id: 3, zone_code: 'OLD', zone_name: 'Old lot', capacity: 2, available_count: 0, parked_count: 1, stale_count: 2,
    latest_observed_at: new Date('2026-11-28T02:00:00Z'), availability_status: 'STALE' },
]

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(authRepo.findUserById).mockResolvedValue({
    user_id: 7, full_name: 'D', email: 'd@example.test', role: 'DRIVER', password_hash: null, is_active: true, plate_number: null, car_model: null,
  })
  vi.mocked(repo.listZoneAvailability).mockResolvedValue(rows)
  vi.mocked(repo.zoneExists).mockResolvedValue(true)
  vi.mocked(repo.getFreshnessThresholdMinutes).mockResolvedValue(10)
  vi.mocked(repo.getDatabaseNow).mockResolvedValue(new Date('2026-11-28T03:02:00Z'))
})

describe('zones', () => {
  it('requires authentication', async () => {
    expect((await request(app).get('/api/zones')).status).toBe(401)
    expect((await request(app).get('/api/zones/1/spots')).status).toBe(401)
  })

  it('lists zone totals derived from spot reports in the contract shape', async () => {
    const res = await request(app).get('/api/zones').set('Cookie', cookie())
    expect(res.status).toBe(200)
    expect(res.body.now).toBe('2026-11-28T03:02:00.000Z')
    expect(res.body.freshnessThresholdMinutes).toBe(10)
    expect(res.body.zones[0]).toMatchObject({
      id: '1', name: 'Aditayathorn', capacity: 150, available: 4, observedAt: '2026-11-28T03:00:00.000Z',
      source: 'simulated', availabilityStatus: 'LIMITED', freshness: 'FRESH', occupied: 146, parked: 146,
    })
    expect(res.body.zones[1]).toMatchObject({ id: '2', available: 0, observedAt: null, source: 'unknown', availabilityStatus: 'UNKNOWN', unknown: 90 })
    expect(res.body.zones[2]).toMatchObject({ parked: 1, availabilityStatus: 'STALE' })
  })

  it('passes the database status through, so STALE and UNKNOWN are never turned into FULL', async () => {
    const res = await request(app).get('/api/zones').set('Cookie', cookie())
    const statuses = res.body.zones.map((zone: { availabilityStatus: string }) => zone.availabilityStatus)
    expect(statuses).toEqual(['LIMITED', 'UNKNOWN', 'STALE'])
    expect(res.body.zones[2]).toMatchObject({ available: 0, freshness: 'STALE', stale: 2 })
  })

  it('returns one zone or 404', async () => {
    const ok = await request(app).get('/api/zones/1').set('Cookie', cookie())
    expect(ok.status).toBe(200)
    expect(ok.body.zone.id).toBe('1')
    expect((await request(app).get('/api/zones/99').set('Cookie', cookie())).status).toBe(404)
    expect((await request(app).get('/api/zones/abc').set('Cookie', cookie())).status).toBe(404)
  })

  it('lists spots with session state, revealing only whether the caller holds a spot', async () => {
    vi.mocked(repo.listZoneSpots).mockResolvedValue([
      { slot_code: 'L1-001', level_or_row: 'L1', slot_number: 1, spot_status: 'AVAILABLE', observed_at: new Date('2026-11-28T03:00:00Z'), session_driver_id: null },
      { slot_code: 'L1-002', level_or_row: 'L1', slot_number: 2, spot_status: 'IN_SESSION', observed_at: new Date('2026-11-28T03:00:00Z'), session_driver_id: 7 },
      { slot_code: 'L1-003', level_or_row: 'L1', slot_number: 3, spot_status: 'IN_SESSION', observed_at: null, session_driver_id: 8 },
      { slot_code: 'L1-004', level_or_row: 'L1', slot_number: 4, spot_status: 'STALE', observed_at: new Date('2026-11-28T02:00:00Z'), session_driver_id: null },
    ])
    const res = await request(app).get('/api/zones/1/spots').set('Cookie', cookie())
    expect(res.status).toBe(200)
    expect(repo.listZoneSpots).toHaveBeenCalledWith(1)
    expect(res.body.zoneId).toBe('1')
    expect(res.body.spots).toEqual([
      { id: 'L1-001', section: 'L1', number: 1, status: 'available', observedAt: '2026-11-28T03:00:00.000Z', heldByYou: false },
      { id: 'L1-002', section: 'L1', number: 2, status: 'in_session', observedAt: '2026-11-28T03:00:00.000Z', heldByYou: true },
      { id: 'L1-003', section: 'L1', number: 3, status: 'in_session', observedAt: null, heldByYou: false },
      { id: 'L1-004', section: 'L1', number: 4, status: 'stale', observedAt: '2026-11-28T02:00:00.000Z', heldByYou: false },
    ])
    expect(JSON.stringify(res.body)).not.toContain('session_driver_id')
  })

  it('returns 404 for the spots of an unknown zone', async () => {
    vi.mocked(repo.zoneExists).mockResolvedValue(false)
    expect((await request(app).get('/api/zones/9/spots').set('Cookie', cookie())).status).toBe(404)
    expect(repo.listZoneSpots).not.toHaveBeenCalled()
  })
})
