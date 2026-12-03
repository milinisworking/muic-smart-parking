import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// EVIDENCE B14: a tab opened after login starts from the shared cookie; it must keep its own token so a
// later login in another tab cannot switch it to a different account.
vi.mock('./apiAdapter', () => ({ apiAdapter: { restoreSession: vi.fn(), logout: vi.fn() } }))

import { apiAdapter } from './apiAdapter'
import { getCurrentUser, logout } from './auth'

class MemoryStorage {
  private data = new Map<string, string>()
  getItem(key: string) { return this.data.get(key) ?? null }
  setItem(key: string, value: string) { this.data.set(key, String(value)) }
  removeItem(key: string) { this.data.delete(key) }
  clear() { this.data.clear() }
}

const TOKEN_KEY = 'parkly-api-token'
const user = { id: '8', email: 'milin@example.test', name: 'Milin', role: 'driver' as const }

beforeEach(() => vi.stubGlobal('sessionStorage', new MemoryStorage()))
afterEach(() => vi.unstubAllGlobals())

describe('tab identity', () => {
  it('a new tab keeps the token returned when it restores the login, so it stays this user', async () => {
    vi.mocked(apiAdapter.restoreSession).mockResolvedValue({ user, token: 'token-for-user-8' })
    expect(sessionStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(await getCurrentUser()).toEqual(user)
    expect(sessionStorage.getItem(TOKEN_KEY)).toBe('token-for-user-8')
  })

  it('leaves the tab token alone when no token is returned (mock mode)', async () => {
    sessionStorage.setItem(TOKEN_KEY, 'existing')
    vi.mocked(apiAdapter.restoreSession).mockResolvedValue({ user })
    await getCurrentUser()
    expect(sessionStorage.getItem(TOKEN_KEY)).toBe('existing')
  })

  it('logout still clears the tab token', async () => {
    sessionStorage.setItem(TOKEN_KEY, 'token-for-user-8')
    vi.mocked(apiAdapter.logout).mockResolvedValue(undefined)
    await logout()
    expect(sessionStorage.getItem(TOKEN_KEY)).toBeNull()
  })
})
