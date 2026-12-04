import { query, withTransaction } from '../db/pool.js'
import type { DbRole } from './auth.repository.js'

export interface SpotReportRow {
  spot_report_id: string
  zone_id: number
  slot_code: string
  level_or_row: string
  reported_state: 'AVAILABLE' | 'OCCUPIED'
  observed_at: Date
  received_at: Date
  source: string
  status: string
  rejection_reason: string | null
  released_session_id: string | null
}

// released_session_id: the session this report closed (operator confirmed the car left), if any.
const SELECT_REPORT = `
  SELECT r.spot_report_id, s.zone_id, s.slot_code, s.level_or_row, r.reported_state,
         r.observed_at, r.received_at, r.source, r.status, r.rejection_reason,
         (SELECT ps.session_id FROM parking_session ps WHERE ps.completed_by_report = r.spot_report_id) AS released_session_id
    FROM spot_report r
    JOIN parking_slot s ON s.slot_id = r.slot_id`

// The trigger decides ACCEPTED/REJECTED_* and, for an accepted "Available", closes the spot's session.
// Both statements run in one transaction so the read-back sees the session the trigger closed.
export async function insertSpotReport(input: {
  slotId: number
  userId: number
  available: boolean
  observedAt: Date
}): Promise<SpotReportRow> {
  return withTransaction(async (client) => {
    const inserted = await client.query<{ spot_report_id: string }>(
      `INSERT INTO spot_report (slot_id, reported_by, reported_state, observed_at, source, is_simulated)
       VALUES ($1, $2, $3, $4, 'OPERATOR_MANUAL', TRUE)
       RETURNING spot_report_id`,
      [input.slotId, input.userId, input.available ? 'AVAILABLE' : 'OCCUPIED', input.observedAt],
    )
    const result = await client.query<SpotReportRow>(`${SELECT_REPORT} WHERE r.spot_report_id = $1`, [
      inserted.rows[0]!.spot_report_id,
    ])
    return result.rows[0]!
  })
}

export interface SpotReportFilter {
  userId: number
  role: DbRole
  zoneId?: number | undefined
  status?: 'accepted' | 'rejected' | undefined
  limit: number
  offset: number
}

export async function listReportableZoneIds(userId: number, role: DbRole): Promise<number[]> {
  const rows = role === 'ADMIN'
    ? await query<{ zone_id: number }>(
      'SELECT zone_id FROM parking_zone WHERE is_active ORDER BY zone_id',
    )
    : await query<{ zone_id: number }>(
      `SELECT z.zone_id
         FROM operator_zone_assignment oza
         JOIN parking_zone z ON z.zone_id = oza.zone_id
        WHERE oza.user_id = $1 AND z.is_active
        ORDER BY z.zone_id`,
      [userId],
    )
  return rows.map(({ zone_id }) => zone_id)
}

// Same visibility rule as zone reports: admins see all; others see their own plus their assigned zones.
// The log lists only reports typed in by operators. The simulated sensor feed (seed:spots / seed:spots:watch)
// adds ~240 accepted reports a minute; listing them pushed operators' own (and rejected) reports off page 1.
function buildWhere(filter: SpotReportFilter): { sql: string; params: unknown[] } {
  const params: unknown[] = []
  const clauses: string[] = ["r.source = 'OPERATOR_MANUAL'"]
  if (filter.role !== 'ADMIN') {
    params.push(filter.userId)
    clauses.push(`(r.reported_by = $${params.length} OR s.zone_id IN (
      SELECT zone_id FROM operator_zone_assignment WHERE user_id = $${params.length}))`)
  }
  if (filter.zoneId !== undefined) {
    params.push(filter.zoneId)
    clauses.push(`s.zone_id = $${params.length}`)
  }
  if (filter.status === 'accepted') clauses.push("r.status = 'ACCEPTED'")
  if (filter.status === 'rejected') clauses.push("r.status <> 'ACCEPTED'")
  return { sql: `WHERE ${clauses.join(' AND ')}`, params }
}

export async function listSpotReports(filter: SpotReportFilter): Promise<{ rows: SpotReportRow[]; total: number }> {
  const { sql, params } = buildWhere(filter)
  const totalRows = await query<{ total: string }>(
    `SELECT count(*) AS total FROM spot_report r JOIN parking_slot s ON s.slot_id = r.slot_id ${sql}`,
    params,
  )
  const rows = await query<SpotReportRow>(
    `${SELECT_REPORT} ${sql}
      ORDER BY r.received_at DESC, r.spot_report_id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, filter.limit, filter.offset],
  )
  return { rows, total: Number(totalRows[0]!.total) }
}
