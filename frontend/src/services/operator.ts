import type {
  OperatorReport,
  OperatorReportInput,
  OperatorReportResult,
  OperatorSpotReport,
  OperatorSpotReportInput,
} from '../api/types'
import { apiAdapter } from './apiAdapter'

export function formatOperatorVerdict(report: OperatorReport): string {
  return `${report.verdict} · ${report.reasonCode}: ${report.reason}`
}

export const submitOperatorReport = (input: OperatorReportInput): Promise<OperatorReport> =>
  apiAdapter.submitReport(input)

export const getOperatorReports = (filters: {
  page: number
  pageSize: number
  zoneId?: string
  status?: string
}): Promise<OperatorReportResult> => apiAdapter.reports(filters)

export const submitOperatorSpotReport = (input: OperatorSpotReportInput): Promise<OperatorSpotReport> =>
  apiAdapter.submitSpotReport(input)

export const getOperatorSpotReports = (zoneId?: string): Promise<OperatorSpotReport[]> =>
  apiAdapter.spotReports(zoneId)
