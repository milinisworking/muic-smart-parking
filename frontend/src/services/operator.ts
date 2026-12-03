import type {
  OperatorSpotReport,
  OperatorSpotReportInput,
  OperatorSpotReportResult,
} from '../api/types'
import { apiAdapter } from './apiAdapter'

export function formatOperatorVerdict(report: Pick<OperatorSpotReport, 'verdict' | 'reasonCode' | 'reason'>): string {
  return `${report.verdict} · ${report.reasonCode}: ${report.reason}`
}

export const submitOperatorSpotReport = (input: OperatorSpotReportInput): Promise<OperatorSpotReport> =>
  apiAdapter.submitSpotReport(input)

export const getOperatorSpotReports = (filters: {
  page: number
  pageSize: number
  zoneId?: string
  status?: string
}): Promise<OperatorSpotReportResult> => apiAdapter.spotReports(filters)
