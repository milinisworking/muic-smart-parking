import { query } from '../db/pool.js'

export type SessionStatus = 'ACTIVE' | 'PAYMENT_PENDING' | 'COMPLETED'

export interface SessionRow {
  session_id: string
  status: SessionStatus
  started_at: Date
  stopped_at: Date | null
  fee_baht: number | null
  completed_at: Date | null
  completion: 'DRIVER_SELF_CONFIRMED' | 'OPERATOR_RELEASED' | null
  payment_declared_at: Date | null
  slot_code: string
  level_or_row: string
  zone_id: number
  zone_name: string
}

// Rule violations raised by the session functions in database/04_spots_sessions.sql (custom SQLSTATE PS001-PS007).
export type SessionRuleCode = 'PS001' | 'PS002' | 'PS003' | 'PS004' | 'PS005' | 'PS006' | 'PS007'

export class SessionRuleError extends Error {
  constructor(public readonly code: SessionRuleCode, message: string) {
    super(message)
  }
}

function rethrowRule(error: unknown): never {
  const pgError = error as { code?: string; message?: string }
  if (typeof pgError?.code === 'string' && /^PS00[1-7]$/.test(pgError.code)) {
    throw new SessionRuleError(pgError.code as SessionRuleCode, pgError.message ?? 'Session rule violated')
  }
  throw error
}

const SELECT_SESSION = `
  SELECT ps.session_id, ps.status, ps.started_at, ps.stopped_at, ps.fee_baht, ps.completed_at,
         ps.completion, ps.payment_declared_at, s.slot_code, s.level_or_row, z.zone_id, z.zone_name
    FROM parking_session ps
    JOIN parking_slot s ON s.slot_id = ps.slot_id
    JOIN parking_zone z ON z.zone_id = s.zone_id`

export async function findOpenSession(driverId: number): Promise<SessionRow | undefined> {
  const rows = await query<SessionRow>(`${SELECT_SESSION} WHERE ps.driver_id = $1 AND ps.status <> 'COMPLETED'`, [driverId])
  return rows[0]
}

export async function findSession(sessionId: string): Promise<SessionRow | undefined> {
  const rows = await query<SessionRow>(`${SELECT_SESSION} WHERE ps.session_id = $1`, [sessionId])
  return rows[0]
}

// The database function checks the driver, the spot's live status and both "one unfinished session" rules
// under a row lock; the partial unique indexes are the final guarantee for concurrent requests.
async function callSessionFunction(sql: string, params: unknown[]): Promise<SessionRow> {
  let sessionId: string
  try {
    const rows = await query<{ session_id: string }>(sql, params)
    sessionId = rows[0]!.session_id
  } catch (error) {
    rethrowRule(error)
  }
  return (await findSession(sessionId))!
}

export function startSession(driverId: number, slotId: number): Promise<SessionRow> {
  return callSessionFunction('SELECT session_id FROM start_session($1, $2)', [driverId, slotId])
}

export function stopSession(driverId: number): Promise<SessionRow> {
  return callSessionFunction('SELECT session_id FROM stop_session($1)', [driverId])
}

export function confirmPayment(driverId: number): Promise<SessionRow> {
  return callSessionFunction('SELECT session_id FROM confirm_session_payment($1)', [driverId])
}
