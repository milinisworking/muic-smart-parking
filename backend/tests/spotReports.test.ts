import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/repositories/auth.repository.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/repositories/auth.repository.js')>()),
  findUserById: vi.fn(),
}))
vi.mock('../src/repositories/zones.repository.js', () => ({
  zoneExists: vi.fn(),
  findSlot: vi.fn(),
}))
vi.mock('../src/repositories/spotReports.repository.js', () => ({
  insertSpotReport: vi.fn(),
  listSpotReports: vi.fn(),
  listReportableZoneIds: vi.fn(),
}))

import { createApp } from '../src/app.js'
import * as authRepo from '../src/repositories/auth.repository.js'
import * as repo from '../src/repositories/spotReports.repository.js'
import * as zonesRepo from '../src/repositories/zones.repository.js'
import { issueToken } from '../src/routes/auth/auth.service.js'

const app = createApp()
const cookie = () => `parkly_session=${issueToken(7)}`
const valid = { zoneId: '1', sectionId: 'L2', spotNumber: 14, available: true, observedAt: '2026-11-28T03:00:00.000Z' }

function user(role: authRepo.DbRole): authRepo.UserRow {
  return { user_id: 7, full_name: 'U', email: 'u@example.test', role, password_hash: null, is_active: true, plate_number: null, car_model: null }
}

function row(overrides: Partial<repo.SpotReportRow> = {}): repo.SpotReportRow {
  return {
    spot_report_id: '31', zone_id: 1, slot_code: 'L2-014', level_or_row: 'L2', reported_state: 'AVAILABLE',
    observed_at: new Date('2026-11-28T03:00:00Z'), received_at: new Date('2026-11-28T03:00:20Z'),
    source: 'OPERATOR_MANUAL', status: 'ACCEPTED', rejection_reason: null, released_session_id: null, ...overrides,
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(authRepo.findUserById).mockResolvedValue(user('OPERATOR'))
  vi.mocked(zonesRepo.zoneExists).mockResolvedValue(true)
  vi.mocked(zonesRepo.findSlot).mockResolvedValue({ slot_id: 64, zone_id: 1, slot_code: 'L2-014', level_or_row: 'L2' })
})

describe('operator spot reports', () => {
  it('returns only the operator assigned zones', async () => {
    vi.mocked(repo.listReportableZoneIds).mockResolvedValue([2])

    const res = await request(app).get('/api/operator/spot-reports/permissions').set('Cookie', cookie())

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ zoneIds: ['2'] })
    expect(repo.listReportableZoneIds).toHaveBeenCalledWith(7, 'OPERATOR')
  })

  it('allows admins to report in every active zone', async () => {
    vi.mocked(authRepo.findUserById).mockResolvedValue(user('ADMIN'))
    vi.mocked(repo.listReportableZoneIds).mockResolvedValue([1, 2])

    const res = await request(app).get('/api/operator/spot-reports/permissions').set('Cookie', cookie())

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ zoneIds: ['1', '2'] })
    expect(repo.listReportableZoneIds).toHaveBeenCalledWith(7, 'ADMIN')
  })

  it('blocks unauthenticated users (401) and drivers (403) before anything is stored', async () => {
    expect((await request(app).post('/api/operator/spot-reports').send(valid)).status).toBe(401)
    vi.mocked(authRepo.findUserById).mockResolvedValue(user('DRIVER'))
    const res = await request(app).post('/api/operator/spot-reports').set('Cookie', cookie()).send(valid)
    expect(res.status).toBe(403)
    expect(repo.insertSpotReport).not.toHaveBeenCalled()
  })

  it('stores an accepted report for the slot that matches zone + section + number', async () => {
    vi.mocked(repo.insertSpotReport).mockResolvedValue(row())
    const res = await request(app).post('/api/operator/spot-reports').set('Cookie', cookie()).send(valid)
    expect(res.status).toBe(201)
    expect(zonesRepo.findSlot).toHaveBeenCalledWith(1, 'L2', 14)
    expect(repo.insertSpotReport).toHaveBeenCalledWith({ slotId: 64, userId: 7, available: true, observedAt: new Date(valid.observedAt) })
    expect(res.body.report).toEqual({
      id: '31', zoneId: '1', sectionId: 'L2', spotNumber: 14, spotId: 'L2-014', available: true,
      observedAt: '2026-11-28T03:00:00.000Z', source: 'manual', verdict: 'Accepted', reasonCode: 'ACCEPTED',
      reason: 'Spot report accepted', createdAt: '2026-11-28T03:00:20.000Z', releasedSessionId: null,
    })
  })

  it('defaults the observation time to the moment the server receives the report', async () => {
    vi.mocked(repo.insertSpotReport).mockResolvedValue(row())
    const before = Date.now()
    const { observedAt: _omit, ...withoutTime } = valid
    await request(app).post('/api/operator/spot-reports').set('Cookie', cookie()).send(withoutTime)
    const observedAt = vi.mocked(repo.insertSpotReport).mock.calls[0]![0].observedAt.getTime()
    expect(observedAt).toBeGreaterThanOrEqual(before)
    expect(observedAt).toBeLessThanOrEqual(Date.now())
  })

  it('tells the operator when an Available report closed a parking session', async () => {
    vi.mocked(repo.insertSpotReport).mockResolvedValue(row({ released_session_id: '5' }))
    const res = await request(app).post('/api/operator/spot-reports').set('Cookie', cookie()).send(valid)
    expect(res.body.report).toMatchObject({ verdict: 'Accepted', releasedSessionId: '5' })
    expect(res.body.report.reason).toContain('session')
  })

  it('returns the database verdict for rejected reports (stored for audit)', async () => {
    vi.mocked(repo.insertSpotReport).mockResolvedValue(row({
      status: 'REJECTED_OUT_OF_ORDER', rejection_reason: 'observed_at is not newer than latest accepted',
    }))
    const res = await request(app).post('/api/operator/spot-reports').set('Cookie', cookie()).send(valid)
    expect(res.status).toBe(201)
    expect(res.body.report).toMatchObject({ verdict: 'Rejected', reasonCode: 'REJECTED_OUT_OF_ORDER' })
  })

  it('rejects malformed input, unknown zones and spots outside the selected section', async () => {
    const bad = await request(app).post('/api/operator/spot-reports').set('Cookie', cookie())
      .send({ zoneId: 'x', sectionId: 'l2', spotNumber: 0, available: 'yes' })
    expect(bad.status).toBe(422)
    expect(Object.keys(bad.body.error.fields)).toEqual(expect.arrayContaining(['zoneId', 'sectionId', 'spotNumber', 'available']))

    vi.mocked(zonesRepo.findSlot).mockResolvedValue(undefined)
    const wrongSpot = await request(app).post('/api/operator/spot-reports').set('Cookie', cookie()).send({ ...valid, spotNumber: 51 })
    expect(wrongSpot.status).toBe(422)
    expect(wrongSpot.body.error.fields).toHaveProperty('spotNumber')

    vi.mocked(zonesRepo.zoneExists).mockResolvedValue(false)
    expect((await request(app).post('/api/operator/spot-reports').set('Cookie', cookie()).send(valid)).status).toBe(404)
    expect(repo.insertSpotReport).not.toHaveBeenCalled()
  })

  it('paginates history and passes the caller scope and filters to the repository', async () => {
    vi.mocked(repo.listSpotReports).mockResolvedValue({ rows: [row()], total: 12 })
    const res = await request(app).get('/api/operator/spot-reports?page=2&pageSize=5&zoneId=1&status=accepted').set('Cookie', cookie())
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ page: 2, pageSize: 5, total: 12 })
    expect(repo.listSpotReports).toHaveBeenCalledWith({ userId: 7, role: 'OPERATOR', zoneId: 1, status: 'accepted', limit: 5, offset: 5 })
  })
})
