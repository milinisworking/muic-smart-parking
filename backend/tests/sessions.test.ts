import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/repositories/auth.repository.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/repositories/auth.repository.js')>()),
  findUserById: vi.fn(),
}))
vi.mock('../src/repositories/zones.repository.js', () => ({
  findSlotByCode: vi.fn(),
}))
vi.mock('../src/repositories/sessions.repository.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/repositories/sessions.repository.js')>()),
  findOpenSession: vi.fn(),
  startSession: vi.fn(),
  stopSession: vi.fn(),
  confirmPayment: vi.fn(),
}))

import { createApp } from '../src/app.js'
import * as authRepo from '../src/repositories/auth.repository.js'
import * as repo from '../src/repositories/sessions.repository.js'
import * as zonesRepo from '../src/repositories/zones.repository.js'
import { issueToken } from '../src/routes/auth/auth.service.js'

const app = createApp()
const cookie = () => `parkly_session=${issueToken(7)}`

function user(role: authRepo.DbRole): authRepo.UserRow {
  return { user_id: 7, full_name: 'U', email: 'u@example.test', role, password_hash: null, is_active: true, plate_number: null, car_model: null }
}

function session(overrides: Partial<repo.SessionRow> = {}): repo.SessionRow {
  return {
    session_id: '5', status: 'ACTIVE', started_at: new Date('2026-11-28T03:00:00Z'), stopped_at: null, fee_baht: null,
    completed_at: null, completion: null, payment_declared_at: null,
    slot_code: 'A-07', level_or_row: 'A', zone_id: 2, zone_name: 'Physics', ...overrides,
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(authRepo.findUserById).mockResolvedValue(user('DRIVER'))
  vi.mocked(zonesRepo.findSlotByCode).mockResolvedValue({ slot_id: 157, zone_id: 2, slot_code: 'A-07', level_or_row: 'A' })
})

describe('parking sessions', () => {
  it('requires a logged-in driver; operators get 403', async () => {
    expect((await request(app).get('/api/sessions/current')).status).toBe(401)
    vi.mocked(authRepo.findUserById).mockResolvedValue(user('OPERATOR'))
    const res = await request(app).post('/api/sessions').set('Cookie', cookie()).send({ zoneId: '2', spotId: 'A-07' })
    expect(res.status).toBe(403)
    expect(repo.startSession).not.toHaveBeenCalled()
  })

  it('returns null when the driver has no unfinished session', async () => {
    vi.mocked(repo.findOpenSession).mockResolvedValue(undefined)
    const res = await request(app).get('/api/sessions/current').set('Cookie', cookie())
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ session: null })
    expect(repo.findOpenSession).toHaveBeenCalledWith(7)
  })

  it('starts a session for the caller on the requested spot', async () => {
    vi.mocked(repo.startSession).mockResolvedValue(session())
    const res = await request(app).post('/api/sessions').set('Cookie', cookie()).send({ zoneId: '2', spotId: 'A-07' })
    expect(res.status).toBe(201)
    expect(zonesRepo.findSlotByCode).toHaveBeenCalledWith(2, 'A-07')
    expect(repo.startSession).toHaveBeenCalledWith(7, 157)
    expect(res.body.session).toEqual({
      id: '5', zoneId: '2', zoneName: 'Physics', spotId: 'A-07', section: 'A', status: 'active',
      startedAt: '2026-11-28T03:00:00.000Z', stoppedAt: null, feeBaht: null, completedAt: null, completion: null, paymentDeclaredAt: null,
    })
  })

  it.each([
    ['PS003', 409, 'SPOT_UNAVAILABLE'],
    ['PS004', 409, 'SPOT_TAKEN'],
    ['PS005', 409, 'SESSION_EXISTS'],
    ['PS001', 403, 'FORBIDDEN'],
  ] as const)('maps database rule %s to HTTP %i %s', async (dbCode, status, code) => {
    vi.mocked(repo.startSession).mockRejectedValue(new repo.SessionRuleError(dbCode, 'rule'))
    const res = await request(app).post('/api/sessions').set('Cookie', cookie()).send({ zoneId: '2', spotId: 'A-07' })
    expect(res.status).toBe(status)
    expect(res.body.error.code).toBe(code)
  })

  it('validates the spot code and rejects spots outside the zone', async () => {
    expect((await request(app).post('/api/sessions').set('Cookie', cookie()).send({ zoneId: '2', spotId: 'a7' })).status).toBe(422)
    vi.mocked(zonesRepo.findSlotByCode).mockResolvedValue(undefined)
    expect((await request(app).post('/api/sessions').set('Cookie', cookie()).send({ zoneId: '1', spotId: 'A-07' })).status).toBe(404)
    expect(repo.startSession).not.toHaveBeenCalled()
  })

  it('stops the session and returns the demo fee', async () => {
    vi.mocked(repo.stopSession).mockResolvedValue(session({ status: 'PAYMENT_PENDING', stopped_at: new Date('2026-11-28T04:30:00Z'), fee_baht: 40 }))
    const res = await request(app).post('/api/sessions/current/stop').set('Cookie', cookie())
    expect(res.status).toBe(200)
    expect(repo.stopSession).toHaveBeenCalledWith(7)
    expect(res.body.session).toMatchObject({ status: 'payment_pending', feeBaht: 40 })
  })

  it('records the driver payment declaration and returns the completed session for the receipt', async () => {
    vi.mocked(repo.confirmPayment).mockResolvedValue(session({
      status: 'COMPLETED', stopped_at: new Date('2026-11-28T04:30:00Z'), fee_baht: 40,
      completed_at: new Date('2026-11-28T04:31:00Z'), completion: 'DRIVER_SELF_CONFIRMED', payment_declared_at: new Date('2026-11-28T04:31:00Z'),
    }))
    const res = await request(app).post('/api/sessions/current/confirm-payment').set('Cookie', cookie())
    expect(res.status).toBe(200)
    expect(res.body.session).toMatchObject({ status: 'completed', completion: 'driver_self_confirmed', paymentDeclaredAt: '2026-11-28T04:31:00.000Z' })
  })

  it('refuses to confirm payment before Stop, or without a session', async () => {
    vi.mocked(repo.confirmPayment).mockRejectedValue(new repo.SessionRuleError('PS007', 'rule'))
    const notStopped = await request(app).post('/api/sessions/current/confirm-payment').set('Cookie', cookie())
    expect([notStopped.status, notStopped.body.error.code]).toEqual([409, 'SESSION_NOT_STOPPED'])
    vi.mocked(repo.stopSession).mockRejectedValue(new repo.SessionRuleError('PS006', 'rule'))
    const none = await request(app).post('/api/sessions/current/stop').set('Cookie', cookie())
    expect([none.status, none.body.error.code]).toEqual([404, 'NO_ACTIVE_SESSION'])
  })
})
