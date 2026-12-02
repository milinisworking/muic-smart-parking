import { describe, expect, it } from 'vitest'
import { getMockLoginRole } from './api'

describe('mock role assignment', () => {
  it('grants operator role only to the configured demo credentials', () => {
    expect(getMockLoginRole('operator1@gmail.com', '123456789')).toBe('operator')
    expect(getMockLoginRole('operator1@gmail.com', 'wrong-password')).toBeNull()
    expect(getMockLoginRole('other@gmail.com', '123456789')).toBe('driver')
  })

  it('treats email matching as case-insensitive and requires a password', () => {
    expect(getMockLoginRole('  OPERATOR1@GMAIL.COM ', '123456789')).toBe('operator')
    expect(getMockLoginRole('driver@gmail.com', '')).toBeNull()
  })
})
