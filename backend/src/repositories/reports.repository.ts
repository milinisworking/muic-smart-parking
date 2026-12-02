import { query } from '../db/pool.js'
import type { DbRole } from './auth.repository.js'

export interface ReportRow {
  report_id: string
  zone_id: number
  available_count: number
  observed_at: Date
  received_at: Date
  source: string
  status: string
  rejection_reason: string | null
}

const COLUMNS = 'report_id, zone_id, available_count, observed_at, received_at, source, status, rejection_reason'

export async function zoneExists(zoneId: number): Promise<boolean> {
  const rows = await query<{ zone_id: number }>('SELECT zone_id FROM parking_zone WHERE zone_id = $1', [zoneId])
  return rows.length > 0
}

// Validation (authorisation, range, future time, ordering) happens in the database trigger;
// the resulting status is read back from the inserted row.
export async function insertReport(input: {
  zoneId: number
  userId: number
  available: number
  observedAt: Date
}): Promise<ReportRow> {
  const rows = await query<ReportRow>(
    `INSERT INTO availability_report (zone_id, reported_by, available_count, observed_at, source, is_simulated)
     VALUES ($1, $2, $3, $4, 'OPERATOR_MANUAL', TRUE)
     RETURNING ${COLUMNS}`,
    [input.zoneId, input.userId, input.available, input.observedAt],
  )
  return rows[0]!
}

export interface ReportFilter {
  userId: number
  role: DbRole
  zoneId?: number | undefined
  status?: 'accepted' | 'rejected' | undefined
  limit: number
  offset: number
}

// Admins see every report; others see their own submissions plus reports for zones they are assigned to.
function buildWhere(filter: ReportFilter): { sql: string; params: unknown[] } {
  const params: unknown[] = []
  const clauses: string[] = []
  if (filter.role !== 'ADMIN') {
    params.push(filter.userId)
    clauses.push(`(reported_by = $${params.length} OR zone_id IN (
      SELECT zone_id FROM operator_zone_assignment WHERE user_id = $${params.length}))`)
  }
  if (filter.zoneId !== undefined) {
    params.push(filter.zoneId)
    clauses.push(`zone_id = $${params.length}`)
  }
  if (filter.status === 'accepted') clauses.push("status = 'ACCEPTED'")
  if (filter.status === 'rejected') clauses.push("status <> 'ACCEPTED'")
  return { sql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params }
}

export async function listReports(filter: ReportFilter): Promise<{ rows: ReportRow[]; total: number }> {
  const { sql, params } = buildWhere(filter)
  const totalRows = await query<{ total: string }>(`SELECT count(*) AS total FROM availability_report ${sql}`, params)
  const rows = await query<ReportRow>(
    `SELECT ${COLUMNS} FROM availability_report ${sql}
      ORDER BY received_at DESC, report_id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, filter.limit, filter.offset],
  )
  return { rows, total: Number(totalRows[0]!.total) }
}
