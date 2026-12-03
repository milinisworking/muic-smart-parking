import type { ParkingSession } from '../api/types'
import { apiAdapter } from './apiAdapter'

export const getCurrentSession = (): Promise<ParkingSession | null> => apiAdapter.currentSession()
export const startSession = (zoneId: string, spotId: string): Promise<ParkingSession> => apiAdapter.startSession(zoneId, spotId)
export const stopSession = (): Promise<ParkingSession> => apiAdapter.stopSession()
export const confirmPayment = (): Promise<ParkingSession> => apiAdapter.confirmPayment()

/** Elapsed whole seconds between start and end (or now), never negative. */
export function elapsedSeconds(session: Pick<ParkingSession, 'startedAt' | 'stoppedAt'>, now: number): number {
  const start = Date.parse(session.startedAt)
  const end = session.stoppedAt ? Date.parse(session.stoppedAt) : now
  return Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, Math.floor((end - start) / 1000)) : 0
}

export function formatDuration(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':')
}
