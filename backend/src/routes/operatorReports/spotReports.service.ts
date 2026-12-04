import { HttpError } from '../../middleware/errorHandler.js'
import type { DbRole } from '../../repositories/auth.repository.js'
import * as repo from '../../repositories/spotReports.repository.js'
import * as zonesRepo from '../../repositories/zones.repository.js'
import type { CreateSpotReportInput, ListSpotReportsQuery } from '../../schemas/spotReports.schema.js'
import { toSource } from '../zones/zones.service.js'

export interface SpotReportDto {
  id: string
  zoneId: string
  sectionId: string
  spotNumber: number
  spotId: string
  available: boolean
  observedAt: string
  source: string
  verdict: 'Accepted' | 'Rejected'
  reasonCode: string
  reason: string
  createdAt: string
  releasedSessionId: string | null
}

export function toSpotReportDto(row: repo.SpotReportRow): SpotReportDto {
  const accepted = row.status === 'ACCEPTED'
  return {
    id: String(row.spot_report_id),
    zoneId: String(row.zone_id),
    sectionId: row.level_or_row,
    spotNumber: Number(row.slot_code.split('-').at(-1)),
    spotId: row.slot_code,
    available: row.reported_state === 'AVAILABLE',
    observedAt: row.observed_at.toISOString(),
    source: toSource(row.source),
    verdict: accepted ? 'Accepted' : 'Rejected',
    reasonCode: row.status,
    reason: accepted
      ? row.released_session_id
        ? 'Spot report accepted; the parking session on this spot was closed'
        : 'Spot report accepted'
      : (row.rejection_reason ?? 'Spot report rejected'),
    createdAt: row.received_at.toISOString(),
    releasedSessionId: row.released_session_id ? String(row.released_session_id) : null,
  }
}

export async function listReportableZoneIds(userId: number, role: DbRole): Promise<string[]> {
  const zoneIds = await repo.listReportableZoneIds(userId, role)
  return zoneIds.map(String)
}

export async function submitSpotReport(userId: number, input: CreateSpotReportInput): Promise<SpotReportDto> {
  const zoneId = Number(input.zoneId)
  if (!(await zonesRepo.zoneExists(zoneId))) {
    throw new HttpError(404, 'ZONE_NOT_FOUND', 'Parking zone not found', { zoneId: 'Unknown zone' })
  }
  const slot = await zonesRepo.findSlot(zoneId, input.sectionId, input.spotNumber)
  if (!slot) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'This spot does not exist in the selected building and section', {
      spotNumber: 'No such spot in this section',
    })
  }
  const row = await repo.insertSpotReport({
    slotId: slot.slot_id,
    userId,
    available: input.available,
    observedAt: input.observedAt ? new Date(input.observedAt) : new Date(),
  })
  return toSpotReportDto(row)
}

export async function listSpotReports(
  user: { userId: number; role: DbRole },
  query: ListSpotReportsQuery,
): Promise<{ reports: SpotReportDto[]; page: number; pageSize: number; total: number }> {
  const { rows, total } = await repo.listSpotReports({
    userId: user.userId,
    role: user.role,
    zoneId: query.zoneId ? Number(query.zoneId) : undefined,
    status: query.status,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  })
  return { reports: rows.map(toSpotReportDto), page: query.page, pageSize: query.pageSize, total }
}
