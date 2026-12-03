import { HttpError } from '../../middleware/errorHandler.js'
import * as repo from '../../repositories/sessions.repository.js'
import * as zonesRepo from '../../repositories/zones.repository.js'
import type { StartSessionInput } from '../../schemas/sessions.schema.js'

export interface SessionDto {
  id: string
  zoneId: string
  zoneName: string
  spotId: string
  section: string
  status: 'active' | 'payment_pending' | 'completed'
  startedAt: string
  stoppedAt: string | null
  feeBaht: number | null
  completedAt: string | null
  completion: 'driver_self_confirmed' | 'operator_released' | null
  // A manual demo declaration (driver self-confirmed, or operator released the spot). Never a verified payment.
  paymentDeclaredAt: string | null
}

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null)

export function toSessionDto(row: repo.SessionRow): SessionDto {
  return {
    id: String(row.session_id),
    zoneId: String(row.zone_id),
    zoneName: row.zone_name,
    spotId: row.slot_code,
    section: row.level_or_row,
    status: row.status.toLowerCase() as SessionDto['status'],
    startedAt: row.started_at.toISOString(),
    stoppedAt: iso(row.stopped_at),
    feeBaht: row.fee_baht,
    completedAt: iso(row.completed_at),
    completion: row.completion ? (row.completion.toLowerCase() as SessionDto['completion']) : null,
    paymentDeclaredAt: iso(row.payment_declared_at),
  }
}

const RULE_ERRORS: Record<repo.SessionRuleCode, [number, string, string]> = {
  PS001: [403, 'FORBIDDEN', 'Only driver accounts can park'],
  PS002: [404, 'SPOT_NOT_FOUND', 'Parking spot not found'],
  PS003: [409, 'SPOT_UNAVAILABLE', 'This spot is not available any more. The map has been refreshed.'],
  PS004: [409, 'SPOT_TAKEN', 'Another driver has just taken this spot. Please choose another one.'],
  PS005: [409, 'SESSION_EXISTS', 'You already have an unfinished parking session'],
  PS006: [404, 'NO_ACTIVE_SESSION', 'You have no unfinished parking session'],
  PS007: [409, 'SESSION_NOT_STOPPED', 'Stop the parking session before confirming payment'],
}

async function mapRuleErrors<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action()
  } catch (error) {
    if (error instanceof repo.SessionRuleError) {
      const [status, code, message] = RULE_ERRORS[error.code]
      throw new HttpError(status, code, message)
    }
    throw error
  }
}

export async function currentSession(driverId: number): Promise<SessionDto | null> {
  const row = await repo.findOpenSession(driverId)
  return row ? toSessionDto(row) : null
}

export async function startSession(driverId: number, input: StartSessionInput): Promise<SessionDto> {
  const slot = await zonesRepo.findSlotByCode(Number(input.zoneId), input.spotId)
  if (!slot) throw new HttpError(404, 'SPOT_NOT_FOUND', 'Parking spot not found', { spotId: 'No such spot in this zone' })
  return toSessionDto(await mapRuleErrors(() => repo.startSession(driverId, slot.slot_id)))
}

export async function stopSession(driverId: number): Promise<SessionDto> {
  return toSessionDto(await mapRuleErrors(() => repo.stopSession(driverId)))
}

export async function confirmPayment(driverId: number): Promise<SessionDto> {
  return toSessionDto(await mapRuleErrors(() => repo.confirmPayment(driverId)))
}
