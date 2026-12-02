import { HttpError } from '../../middleware/errorHandler.js'
import * as repo from '../../repositories/reports.repository.js'
import type { CreateReportInput, ListReportsQuery } from '../../schemas/reports.schema.js'
import { toSource } from '../zones/zones.service.js'

export interface ReportDto {
  id: string
  zoneId: string
  value: number
  observedAt: string
  source: string
  verdict: 'Accepted' | 'Rejected'
  reasonCode: string
  reason: string
  createdAt: string
}

export function toReportDto(row: repo.ReportRow): ReportDto {
  const accepted = row.status === 'ACCEPTED'
  return {
    id: String(row.report_id),
    zoneId: String(row.zone_id),
    value: row.available_count,
    observedAt: row.observed_at.toISOString(),
    source: toSource(row.source),
    verdict: accepted ? 'Accepted' : 'Rejected',
    reasonCode: row.status,
    reason: accepted ? 'Availability report accepted' : (row.rejection_reason ?? 'Availability report rejected'),
    createdAt: row.received_at.toISOString(),
  }
}

export async function submitReport(userId: number, input: CreateReportInput): Promise<ReportDto> {
  const zoneId = Number(input.zoneId)
  if (!(await repo.zoneExists(zoneId))) {
    throw new HttpError(404, 'ZONE_NOT_FOUND', 'Parking zone not found', { zoneId: 'Unknown zone' })
  }
  const row = await repo.insertReport({
    zoneId,
    userId,
    available: input.available,
    observedAt: input.observedAt ? new Date(input.observedAt) : new Date(),
  })
  return toReportDto(row)
}

export async function listReports(
  user: { userId: number; role: repo.ReportFilter['role'] },
  query: ListReportsQuery,
): Promise<{ reports: ReportDto[]; page: number; pageSize: number; total: number }> {
  const { rows, total } = await repo.listReports({
    userId: user.userId,
    role: user.role,
    zoneId: query.zoneId ? Number(query.zoneId) : undefined,
    status: query.status,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  })
  return { reports: rows.map(toReportDto), page: query.page, pageSize: query.pageSize, total }
}
