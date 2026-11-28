import { describe, expect, it } from 'vitest'
import type { OperatorReport } from '../api/types'
import { formatOperatorVerdict } from './operator'

describe('operator verdict display', () => {
  it('preserves the server verdict and reason code in the displayed text', () => {
    const report: OperatorReport = {
      id: 'report-1',
      zoneId: 'zone-1',
      value: -1,
      observedAt: '2026-11-28T03:00:00.000Z',
      source: 'manual',
      verdict: 'Rejected',
      reasonCode: 'BELOW_ZERO',
      reason: 'Reported availability cannot be negative',
      createdAt: '2026-11-28T03:01:00.000Z',
    }

    expect(formatOperatorVerdict(report)).toBe('Rejected · BELOW_ZERO: Reported availability cannot be negative')
  })
})
