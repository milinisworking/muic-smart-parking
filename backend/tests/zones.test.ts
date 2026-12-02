import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/repositories/auth.repository.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/repositories/auth.repository.js')>()),
  findUserById: vi.fn(),
}))
vi.mock('../src/repositories/zones.repository.js', () => ({
  listZoneAvailability: vi.fn(),
  getFreshnessThresholdMinutes: vi.fn(),
  getDatabaseNow: vi.fn(),
}))

import { createApp } from '../src/app.js'
import * as authRepo from '../src/repositories/auth.repository.js'
import * as repo from '../src/repositories/zones.repository.js'
import { issueToken } from '../src/routes/auth/auth.service.js'

const app = createApp()
const cookie = () => `parkly_session=${issueToken(7)}`

const base = { zone_code: 'ADT', zone_name: 'Aditayathorn', capacity: 150, is_simulated: true }
const rows: repo.ZoneRow[] = [
  { ...base, zone_id: 1, available_count: 4, observed_at: new Date('2026-11-28T03:00:00Z'), source: 'OPERATOR_MANUAL', freshness: 'FRESH', availability_status: 'LIMITED' },
  { ...base, zone_id: 2, zone_code: 'PHY', available_count: null, observed_at: null, source: null, freshness: 'UNKNOWN', availability_status: 'UNKNOWN' },
]

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(authRepo.findUserById).mockResolvedValue({
    user_id: 7, full_name: 'D', email: 'd@example.test', role: 'DRIVER', password_hash: null, is_active: true, plate_number: null, car_model: null,
  })
  vi.mocked(repo.listZoneAvailability).mockResolvedValue(rows)
  vi.mocked(repo.getFreshnessThresholdMinutes).mockResolvedValue(10)
  vi.mocked(repo.getDatabaseNow).mockResolvedValue(new Date('2026-11-28T03:02:00Z'))
})

describe('zones', () => {
  it('requires authentication', async () => {
    expect((await request(app).get('/api/zones')).status).toBe(401)
  })

  it('lists zones in the frontend contract shape; never-reported zones have null observedAt', async () => {
    const res = await request(app).get('/api/zones').set('Cookie', cookie())
    expect(res.status).toBe(200)
    expect(res.body.now).toBe('2026-11-28T03:02:00.000Z')
    expect(res.body.freshnessThresholdMinutes).toBe(10)
    expect(res.body.zones[0]).toMatchObject({ id: '1', name: 'Aditayathorn', capacity: 150, available: 4, observedAt: '2026-11-28T03:00:00.000Z', source: 'manual' })
    expect(res.body.zones[1]).toMatchObject({ id: '2', available: 0, observedAt: null, source: 'unknown', freshness: 'UNKNOWN' })
  })

  it('returns one zone or 404', async () => {
    const ok = await request(app).get('/api/zones/1').set('Cookie', cookie())
    expect(ok.status).toBe(200)
    expect(ok.body.zone.id).toBe('1')
    expect((await request(app).get('/api/zones/99').set('Cookie', cookie())).status).toBe(404)
    expect((await request(app).get('/api/zones/abc').set('Cookie', cookie())).status).toBe(404)
  })
})
