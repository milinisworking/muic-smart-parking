import { describe, expect, it } from 'vitest'
import { mockFee } from './api'

// Mirrors database/tests/test_demo_fee.sql F01–F10, so mock mode shows the same amounts as the database.
const start = '2030-05-06T01:00:00.000Z'
const after = (seconds: number) => new Date(Date.parse(start) + seconds * 1000).toISOString()

describe('mock demo fee', () => {
  it.each([
    [0, 0], [4 * 60 + 59, 0], [5 * 60, 0], [5 * 60 + 1, 20], [3600, 20],
    [3601, 40], [7200, 40], [7201, 60], [9000, 60],
  ])('a session of %i s costs ฿%i', (seconds, fee) => {
    expect(mockFee(start, after(seconds))).toBe(fee)
  })

  it('treats a stop time before the start as zero length', () => {
    expect(mockFee(start, after(-60))).toBe(0)
  })
})
