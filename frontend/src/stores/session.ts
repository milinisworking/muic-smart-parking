import { defineStore } from 'pinia'
import { ref } from 'vue'

const SESSION_KEY_PREFIX = 'parkly-parking-session:'
const OCCUPIED_KEY = 'parkly-occupied-spots'

export type ParkingSessionStatus = 'active' | 'stopped' | 'paid'

export interface ParkingSession {
  zoneId: string
  spotId: string
  startedAt: number
  status: ParkingSessionStatus
}

interface OccupiedSpot {
  zoneId: string
  spotId: string
}

function isParkingSession(value: unknown): value is ParkingSession {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Record<string, unknown>
  return typeof candidate.zoneId === 'string'
    && typeof candidate.spotId === 'string'
    && typeof candidate.startedAt === 'number'
    && (candidate.status === 'active' || candidate.status === 'stopped' || candidate.status === 'paid')
}

function readSession(ownerEmail: string): ParkingSession | null {
  const raw = localStorage.getItem(`${SESSION_KEY_PREFIX}${ownerEmail.toLowerCase()}`)
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return isParkingSession(parsed) ? parsed : null
  } catch {
    return null
  }
}

function readOccupiedSpots(): OccupiedSpot[] {
  const raw = localStorage.getItem(OCCUPIED_KEY)
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((spot): spot is OccupiedSpot =>
      typeof spot === 'object'
      && spot !== null
      && typeof spot.zoneId === 'string'
      && typeof spot.spotId === 'string',
    )
  } catch {
    return []
  }
}

export const useSessionStore = defineStore('session', () => {
  const session = ref<ParkingSession | null>(null)
  const ownerEmail = ref<string | null>(null)
  const occupiedSpotsState = ref<OccupiedSpot[]>(readOccupiedSpots())

  function persistOccupiedSpots(): void {
    localStorage.setItem(OCCUPIED_KEY, JSON.stringify(occupiedSpotsState.value))
  }

  function setOccupied(spot: OccupiedSpot): void {
    if (!occupiedSpotsState.value.some((entry) => entry.zoneId === spot.zoneId && entry.spotId === spot.spotId)) {
      occupiedSpotsState.value = [...occupiedSpotsState.value, spot]
      persistOccupiedSpots()
    }
  }

  function freeSpot(spot: OccupiedSpot): void {
    occupiedSpotsState.value = occupiedSpotsState.value.filter(
      (entry) => entry.zoneId !== spot.zoneId || entry.spotId !== spot.spotId,
    )
    persistOccupiedSpots()
  }

  function persist(): void {
    if (!ownerEmail.value) return
    const sessionKey = `${SESSION_KEY_PREFIX}${ownerEmail.value.toLowerCase()}`
    if (session.value) localStorage.setItem(sessionKey, JSON.stringify(session.value))
    else localStorage.removeItem(sessionKey)
  }

  function refreshFromStorage(): void {
    occupiedSpotsState.value = readOccupiedSpots()
    if (!ownerEmail.value) return
    session.value = readSession(ownerEmail.value)
  }

  function setOwner(email: string | null): void {
    const nextOwner = email?.toLowerCase() ?? null
    if (ownerEmail.value === nextOwner) {
      refreshFromStorage()
      return
    }
    ownerEmail.value = nextOwner
    session.value = nextOwner ? readSession(nextOwner) : null
    occupiedSpotsState.value = readOccupiedSpots()
  }

  function start(zoneId: string, spotId: string): boolean {
    refreshFromStorage()
    if (session.value?.status === 'active' || session.value?.status === 'stopped') return false
    session.value = { zoneId, spotId, startedAt: Date.now(), status: 'active' }
    setOccupied({ zoneId, spotId })
    persist()
    return true
  }

  function stop(): void {
    if (session.value?.status !== 'active') return
    session.value.status = 'stopped'
    persist()
  }

  function markPaid(): void {
    if (session.value?.status !== 'stopped') return
    freeSpot({ zoneId: session.value.zoneId, spotId: session.value.spotId })
    session.value.status = 'paid'
    persist()
  }

  function isOccupied(zoneId: string, spotId: string): boolean {
    const globallyOccupied = occupiedSpotsState.value.some((spot) => spot.zoneId === zoneId && spot.spotId === spotId)
    const currentSession = session.value
    const sessionOccupied = currentSession?.zoneId === zoneId
      && currentSession.spotId === spotId
      && (currentSession.status === 'active' || currentSession.status === 'stopped')
    return globallyOccupied || sessionOccupied
  }

  return { session, refreshFromStorage, setOwner, start, stop, markPaid, isOccupied }
})
