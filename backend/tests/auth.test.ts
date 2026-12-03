import argon2 from 'argon2'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/repositories/auth.repository.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/repositories/auth.repository.js')>()),
  findUserByEmail: vi.fn(),
  findUserById: vi.fn(),
  createDriver: vi.fn(),
  updateProfile: vi.fn(),
}))

import { createApp } from '../src/app.js'
import * as repo from '../src/repositories/auth.repository.js'
import { issueToken, verifyToken } from '../src/routes/auth/auth.service.js'

const mocked = vi.mocked(repo)
const app = createApp()

function userRow(overrides: Partial<repo.UserRow> = {}): repo.UserRow {
  return {
    user_id: 7,
    full_name: 'Test Driver',
    email: 'driver@example.test',
    role: 'DRIVER',
    password_hash: null,
    is_active: true,
    plate_number: 'ABC 123',
    car_model: 'Civic',
    ...overrides,
  }
}

beforeEach(() => vi.resetAllMocks())

describe('auth', () => {
  it('logs in with a valid password, sets an HttpOnly cookie and hides the hash', async () => {
    mocked.findUserByEmail.mockResolvedValue(userRow({ password_hash: await argon2.hash('correct-password') }))
    const res = await request(app).post('/api/auth/login').send({ email: 'Driver@Example.test', password: 'correct-password' })
    expect(res.status).toBe(200)
    expect(res.body.user).toEqual({ id: '7', email: 'driver@example.test', name: 'Test Driver', role: 'driver', licensePlate: 'ABC 123', carModel: 'Civic' })
    expect(JSON.stringify(res.body)).not.toContain('hash')
    expect(res.headers['set-cookie']?.[0]).toMatch(/HttpOnly/i)
    expect(mocked.findUserByEmail).toHaveBeenCalledWith('driver@example.test')
    // The body token (kept per browser tab by the frontend) identifies the same user as the cookie.
    expect(typeof res.body.token).toBe('string')
    expect(verifyToken(res.body.token)).toBe(7)
  })

  it('GET /auth/me returns a token for the same user, so a new tab that started from the cookie stays that user', async () => {
    mocked.findUserById.mockImplementation(async (id: number) => userRow({ user_id: id, email: `user${id}@example.test` }))
    const fromCookie = await request(app).get('/api/auth/me').set('Cookie', `parkly_session=${issueToken(8)}`)
    expect(fromCookie.status).toBe(200)
    expect(fromCookie.body.user.id).toBe('8')
    expect(verifyToken(fromCookie.body.token)).toBe(8)
    expect(JSON.stringify(fromCookie.body)).not.toContain('hash')
    // Later another account logs in in a different tab (the cookie now belongs to user 7): the pinned tab stays user 8.
    const later = await request(app).get('/api/auth/me')
      .set('Cookie', `parkly_session=${issueToken(7)}`)
      .set('Authorization', `Bearer ${fromCookie.body.token}`)
    expect(later.body.user.id).toBe('8')
  })

  it('prefers the per-tab Bearer token over a cookie left by another login in the same browser', async () => {
    mocked.findUserById.mockImplementation(async (id: number) => userRow({ user_id: id, email: `user${id}@example.test` }))
    const res = await request(app).get('/api/auth/me')
      .set('Cookie', `parkly_session=${issueToken(8)}`)
      .set('Authorization', `Bearer ${issueToken(7)}`)
    expect(res.status).toBe(200)
    expect(res.body.user.id).toBe('7')
    expect(mocked.findUserById).toHaveBeenCalledWith(7)
    expect(mocked.findUserById).not.toHaveBeenCalledWith(8)
    // Without a Bearer header the cookie still works (a fresh tab).
    expect((await request(app).get('/api/auth/me').set('Cookie', `parkly_session=${issueToken(8)}`)).body.user.id).toBe('8')
  })

  it('rejects wrong passwords, unknown users, inactive users and placeholder hashes with the same 401', async () => {
    const hash = await argon2.hash('correct-password')
    const cases = [
      userRow({ password_hash: hash }),
      undefined,
      userRow({ password_hash: hash, is_active: false }),
      userRow({ password_hash: 'placeholder' }),
    ]
    for (const row of cases) {
      mocked.findUserByEmail.mockResolvedValue(row)
      const res = await request(app).post('/api/auth/login').send({ email: 'driver@example.test', password: row?.is_active === false ? 'correct-password' : 'wrong-password' })
      expect(res.status).toBe(401)
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS')
    }
  })

  it('maps ADMIN/OPERATOR database roles to the operator role', async () => {
    mocked.findUserById.mockResolvedValue(userRow({ role: 'ADMIN' }))
    const res = await request(app).get('/api/auth/me').set('Cookie', `parkly_session=${issueToken(7)}`)
    expect(res.status).toBe(200)
    expect(res.body.user.role).toBe('operator')
  })

  it('returns 401 without a valid session', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401)
    expect((await request(app).get('/api/auth/me').set('Authorization', 'Bearer garbage')).status).toBe(401)
  })

  it('signs up a driver, returning 422 field errors and 409 for duplicate emails', async () => {
    const invalid = await request(app).post('/api/auth/signup').send({ email: 'bad', password: 'short', name: '' })
    expect(invalid.status).toBe(422)
    expect(Object.keys(invalid.body.error.fields)).toEqual(expect.arrayContaining(['email', 'password', 'name']))

    mocked.findUserByEmail.mockResolvedValue(userRow())
    const dup = await request(app).post('/api/auth/signup').send({ email: 'driver@example.test', password: 'long-enough-pw', name: 'X' })
    expect(dup.status).toBe(409)

    mocked.findUserByEmail.mockResolvedValue(undefined)
    mocked.createDriver.mockResolvedValue(7)
    mocked.findUserById.mockResolvedValue(userRow())
    const ok = await request(app).post('/api/auth/signup').send({ email: 'driver@example.test', password: 'long-enough-pw', name: 'Test Driver' })
    expect(ok.status).toBe(201)
    expect(verifyToken(ok.body.token)).toBe(7)
    expect(mocked.createDriver.mock.calls[0]![0].passwordHash).toMatch(/^\$argon2/)
  })

  it('clears the cookie on logout', async () => {
    const res = await request(app).post('/api/auth/logout')
    expect(res.status).toBe(204)
    expect(res.headers['set-cookie']?.[0]).toMatch(/parkly_session=;/)
  })
})
