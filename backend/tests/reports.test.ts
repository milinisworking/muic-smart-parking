import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/repositories/auth.repository.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/repositories/auth.repository.js')>()),
  findUserById: vi.fn(),
}))
vi.mock('../src/repositories/reports.repository.js', () => ({
  zoneExists: vi.fn(),
  insertReport: vi.fn(),
  listReports: vi.fn(),
}))

import { createApp } from '../src/app.js'
import * as authRepo from '../src/repositories/auth.repository.js'
import * as repo from '../src/repositories/reports.repository.js'
import { issueToken } from '../src/routes/auth/auth.service.js'

const app = createApp()
const cookie = () => `parkly_session=${issueToken(7)}`

function user(role: authRepo.DbRole): authRepo.UserRow {
  return { user_id: 7, full_name: 'U', email: 'u@example.test', role, password_hash: null, is_active: true, plate_number: null, car_model: null }
}

function row(overrides: Partial<repo.ReportRow> = {}): repo.ReportRow {
  return {
    report_id: '11', zone_id: 1, available_count: 4,
    observed_at: new Date('2026-11-28T03:00:00Z'), received_at: new Date('2026-11-28T03:01:00Z'),
    source: 'OPERATOR_MANUAL', status: 'ACCEPTED', rejection_reason: null, ...overrides,
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(authRepo.findUserById).mockResolvedValue(user('OPERATOR'))
  vi.mocked(repo.zoneExists).mockResolvedValue(true)
})

describe('operator reports', () => {
  it('blocks unauthenticated users (401) and drivers (403)', async () => {
    expect((await request(app).get('/api/operator/reports')).status).toBe(401)
    vi.mocked(authRepo.findUserById).mockResolvedValue(user('DRIVER'))
    const res = await request(app).post('/api/operator/reports').set('Cookie', cookie()).send({ zoneId: '1', available: 4 })
    expect(res.status).toBe(403)
    expect(repo.insertReport).not.toHaveBeenCalled()
  })

  it('maps an accepted report to the contract', async () => {
    vi.mocked(repo.insertReport).mockResolvedValue(row())
    const res = await request(app).post('/api/operator/reports').set('Cookie', cookie())
      .send({ zoneId: '1', available: 4, observedAt: '2026-11-28T03:00:00.000Z', source: 'manual' })
    expect(res.status).toBe(201)
    expect(res.body.report).toEqual({
      id: '11', zoneId: '1', value: 4, observedAt: '2026-11-28T03:00:00.000Z', source: 'manual',
      verdict: 'Accepted', reasonCode: 'ACCEPTED', reason: 'Availability report accepted', createdAt: '2026-11-28T03:01:00.000Z',
    })
    expect(repo.insertReport).toHaveBeenCalledWith(expect.objectContaining({ zoneId: 1, userId: 7, available: 4 }))
  })

  it('returns the database verdict for rejected reports instead of an HTTP error', async () => {
    vi.mocked(repo.insertReport).mockResolvedValue(row({ status: 'REJECTED_INVALID_COUNT', available_count: 999, rejection_reason: 'available_count 999 outside 0..150' }))
    const res = await request(app).post('/api/operator/reports').set('Cookie', cookie()).send({ zoneId: '1', available: 999 })
    expect(res.status).toBe(201)
    expect(res.body.report).toMatchObject({ verdict: 'Rejected', reasonCode: 'REJECTED_INVALID_COUNT', reason: 'available_count 999 outside 0..150' })
  })

  it('validates input and unknown zones', async () => {
    const bad = await request(app).post('/api/operator/reports').set('Cookie', cookie()).send({ zoneId: 'x', available: 1.5 })
    expect(bad.status).toBe(422)
    expect(Object.keys(bad.body.error.fields)).toEqual(expect.arrayContaining(['zoneId', 'available']))
    vi.mocked(repo.zoneExists).mockResolvedValue(false)
    expect((await request(app).post('/api/operator/reports').set('Cookie', cookie()).send({ zoneId: '9', available: 1 })).status).toBe(404)
  })

  it('paginates history and passes filters to the repository', async () => {
    vi.mocked(repo.listReports).mockResolvedValue({ rows: [row()], total: 25 })
    const res = await request(app).get('/api/operator/reports?page=2&pageSize=10&zoneId=1&status=rejected').set('Cookie', cookie())
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ page: 2, pageSize: 10, total: 25 })
    expect(res.body.reports).toHaveLength(1)
    expect(repo.listReports).toHaveBeenCalledWith({ userId: 7, role: 'OPERATOR', zoneId: 1, status: 'rejected', limit: 10, offset: 10 })
    expect((await request(app).get('/api/operator/reports?status=bogus').set('Cookie', cookie())).status).toBe(422)
  })
})
