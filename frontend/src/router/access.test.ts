import { describe, expect, it } from 'vitest'
import { routeAccess } from './access'

describe('routeAccess', () => {
  it('requires authentication except for login and signup', () => {
    expect(routeAccess('/login', null)).toBe(true)
    expect(routeAccess('/signup', null)).toBe(true)
    expect(routeAccess('/zones', null)).toBe('/login')
  })

  it('redirects users to routes allowed for their server-provided role', () => {
    expect(routeAccess('/operator/log', 'driver')).toBe('/zones')
    expect(routeAccess('/zones', 'operator')).toBe('/operator/update')
    expect(routeAccess('/operator/log', 'operator')).toBe(true)
    expect(routeAccess('/zones', 'driver')).toBe(true)
  })
})
