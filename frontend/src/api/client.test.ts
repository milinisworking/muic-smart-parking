import { describe, expect, it } from 'vitest'
import { normalizeApiError } from './client'

describe('API error normalization', () => {
  it('normalizes server JSON, status, code, message, and validation fields', () => {
    const error = normalizeApiError({
      code: 'INVALID_REPORT',
      message: 'Availability is outside capacity',
      fields: { available: 'Must not exceed capacity' },
    }, 422)

    expect(error).toMatchObject({
      code: 'INVALID_REPORT',
      message: 'Availability is outside capacity',
      status: 422,
      fields: { available: 'Must not exceed capacity' },
    })
  })

  it('normalizes a network failure without exposing an Axios error object', () => {
    expect(normalizeApiError(null, 0)).toMatchObject({
      code: 'NETWORK_ERROR',
      message: 'Network connection unavailable.',
      status: 0,
    })
  })
})
