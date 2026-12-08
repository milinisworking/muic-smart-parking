export type UserRole = 'operator' | 'driver'

export interface ApiUser {
  id: string
  email: string
  name: string
  role: UserRole
  licensePlate?: string
  carModel?: string
}

export interface AuthResult {
  user: ApiUser
  token?: string
}

export type ZoneSource = 'live' | 'manual' | 'simulated' | 'unknown' | string
export type ZoneStatus = 'Available' | 'Full' | 'Stale' | 'Unknown'

export interface ApiZone {
  id: string
  name: string
  capacity: number
  available: number
  parked?: number
  observedAt: string | null
  source: ZoneSource
  status: ZoneStatus
  updatedMinutesAgo: number | null
  /** True when `status` was decided by the server (database rules); the client then never recomputes it. */
  statusFromServer?: boolean
  /** Spots that never reported or whose report is old; they are not counted as available. */
  unknownSpots?: number
  staleSpots?: number
}

export interface ZonePayload {
  id: string
  name: string
  capacity: number
  available: number
  parked?: number
  observedAt: string | null
  source: ZoneSource
  /** Database status: AVAILABLE, LIMITED, FULL, STALE or UNKNOWN. */
  availabilityStatus?: string
  unknown?: number
  stale?: number
}

export type SpotStatus = 'available' | 'occupied' | 'in_session' | 'stale' | 'unknown'

export interface ApiSpot {
  id: string
  section: string
  number: number
  status: SpotStatus
  observedAt: string | null
  heldByYou: boolean
}

export interface SpotInventory {
  zoneId: string
  spots: ApiSpot[]
  serverNow: number
}

export type ParkingSessionStatus = 'active' | 'payment_pending' | 'completed'

export interface ParkingSession {
  id: string
  zoneId: string
  zoneName: string
  spotId: string
  section: string
  status: ParkingSessionStatus
  startedAt: string
  stoppedAt: string | null
  feeBaht: number | null
  completedAt: string | null
  completion: 'driver_self_confirmed' | 'operator_released' | null
  /** Manual demo declaration only; never a verified payment. */
  paymentDeclaredAt: string | null
}

export interface ZoneListResult {
  zones: ApiZone[]
  serverNow: number
  freshnessThresholdMinutes: number | null
}

export interface ZonePayloadResult {
  zones: ZonePayload[]
  now: string | null
  freshnessThresholdMinutes: number | null
}

export interface OperatorReport {
  id: string
  zoneId: string
  value: number
  observedAt: string
  source: ZoneSource
  verdict: 'Accepted' | 'Rejected'
  reasonCode: string
  reason: string
  createdAt: string
}

export interface OperatorReportResult {
  reports: OperatorReport[]
  page: number
  pageSize: number
  total: number
}

export interface OperatorReportInput {
  zoneId: string
  available: number
  observedAt: string
  source: ZoneSource
}

export interface OperatorSpotReport {
  id: string
  zoneId: string
  sectionId: string
  spotNumber: number
  spotId: string
  available: boolean
  observedAt: string
  source: ZoneSource
  verdict: 'Accepted' | 'Rejected'
  reasonCode: string
  reason: string
  createdAt: string
  note?: string | null
  /** Set when this "Available" report closed a driver's parking session. */
  releasedSessionId: string | null
}

export interface OperatorSpotReportResult {
  reports: OperatorSpotReport[]
  page: number
  pageSize: number
  total: number
}

export interface OperatorSpotReportInput {
  zoneId: string
  sectionId: string
  spotNumber: number
  available: boolean
  /** Omit to let the server use the moment it receives the report. */
  observedAt?: string
  note?: string
}

export interface SignupInput {
  email: string
  password: string
  name: string
  licensePlate?: string
  carModel?: string
}

export interface ApiErrorPayload {
  code: string
  message: string
  status: number
  fields?: Record<string, string>
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isDateString(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

function isUserRole(value: unknown): value is UserRole {
  return value === 'driver' || value === 'operator'
}

export function isApiUser(value: unknown): value is ApiUser {
  return isRecord(value)
    && typeof value.id === 'string' && value.id.length > 0
    && typeof value.email === 'string' && value.email.length > 0
    && typeof value.name === 'string' && value.name.length > 0
    && isUserRole(value.role)
    && (value.licensePlate === undefined || typeof value.licensePlate === 'string')
    && (value.carModel === undefined || typeof value.carModel === 'string')
}

export function isAuthResult(value: unknown): value is AuthResult {
  return isRecord(value)
    && isApiUser(value.user)
    && (value.token === undefined || typeof value.token === 'string')
}

export function isApiZone(value: unknown): value is ApiZone {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.name === 'string'
    && typeof value.capacity === 'number'
    && Number.isFinite(value.capacity)
    && typeof value.available === 'number'
    && Number.isFinite(value.available)
    && (value.parked === undefined || (typeof value.parked === 'number' && Number.isFinite(value.parked)))
    && (value.observedAt === null || typeof value.observedAt === 'string')
    && typeof value.source === 'string'
    && (value.status === 'Available' || value.status === 'Full' || value.status === 'Stale' || value.status === 'Unknown')
    && (value.updatedMinutesAgo === null || typeof value.updatedMinutesAgo === 'number')
}

export function isZonePayload(value: unknown): value is ZonePayload {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.name === 'string'
    && typeof value.capacity === 'number'
    && Number.isFinite(value.capacity) && value.capacity >= 0
    && typeof value.available === 'number'
    && Number.isFinite(value.available) && value.available >= 0
    && (value.parked === undefined
      || (typeof value.parked === 'number' && Number.isFinite(value.parked) && value.parked >= 0))
    && (value.observedAt === null || isDateString(value.observedAt))
    && typeof value.source === 'string'
}

export function isZoneDetailPayload(value: unknown): value is {
  zone: ZonePayload
  now?: string | null
  freshnessThresholdMinutes?: number | null
} {
  return isRecord(value)
    && isZonePayload(value.zone)
    && (value.now === undefined || value.now === null || isDateString(value.now))
    && (value.freshnessThresholdMinutes === undefined
      || value.freshnessThresholdMinutes === null
      || (typeof value.freshnessThresholdMinutes === 'number'
        && Number.isFinite(value.freshnessThresholdMinutes)
        && value.freshnessThresholdMinutes >= 0))
}

export function isZonePayloadResult(value: unknown): value is ZonePayloadResult {
  return isRecord(value)
    && Array.isArray(value.zones)
    && value.zones.every(isZonePayload)
    && (value.now === null || isDateString(value.now))
    && (value.freshnessThresholdMinutes === null
      || (typeof value.freshnessThresholdMinutes === 'number'
        && Number.isFinite(value.freshnessThresholdMinutes)
        && value.freshnessThresholdMinutes >= 0))
}

export function isZoneListResult(value: unknown): value is ZoneListResult {
  return isRecord(value)
    && Array.isArray(value.zones)
    && value.zones.every(isApiZone)
    && typeof value.serverNow === 'number'
    && Number.isFinite(value.serverNow)
    && (value.freshnessThresholdMinutes === null
      || (typeof value.freshnessThresholdMinutes === 'number' && Number.isFinite(value.freshnessThresholdMinutes)))
}

export function isOperatorReport(value: unknown): value is OperatorReport {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.zoneId === 'string'
    && typeof value.value === 'number'
    && Number.isFinite(value.value)
    && isDateString(value.observedAt)
    && typeof value.source === 'string'
    && (value.verdict === 'Accepted' || value.verdict === 'Rejected')
    && typeof value.reasonCode === 'string'
    && typeof value.reason === 'string'
    && isDateString(value.createdAt)
}

const SPOT_STATUSES: readonly string[] = ['available', 'occupied', 'in_session', 'stale', 'unknown']

export function isApiSpot(value: unknown): value is ApiSpot {
  return isRecord(value)
    && typeof value.id === 'string' && value.id.length > 0
    && typeof value.section === 'string'
    && typeof value.number === 'number' && Number.isInteger(value.number)
    && typeof value.status === 'string' && SPOT_STATUSES.includes(value.status)
    && (value.observedAt === null || isDateString(value.observedAt))
    && typeof value.heldByYou === 'boolean'
}

export function isSpotInventoryPayload(value: unknown): value is { zoneId: string; spots: ApiSpot[]; now?: string | null } {
  return isRecord(value)
    && typeof value.zoneId === 'string'
    && Array.isArray(value.spots)
    && value.spots.every(isApiSpot)
    && (value.now === undefined || value.now === null || isDateString(value.now))
}

const SESSION_STATUSES: readonly string[] = ['active', 'payment_pending', 'completed']

export function isParkingSession(value: unknown): value is ParkingSession {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.zoneId === 'string'
    && typeof value.zoneName === 'string'
    && typeof value.spotId === 'string'
    && typeof value.section === 'string'
    && typeof value.status === 'string' && SESSION_STATUSES.includes(value.status)
    && isDateString(value.startedAt)
    && (value.stoppedAt === null || isDateString(value.stoppedAt))
    && (value.feeBaht === null || (typeof value.feeBaht === 'number' && Number.isFinite(value.feeBaht)))
    && (value.completedAt === null || isDateString(value.completedAt))
    && (value.completion === null || value.completion === 'driver_self_confirmed' || value.completion === 'operator_released')
    && (value.paymentDeclaredAt === null || isDateString(value.paymentDeclaredAt))
}

export function isOperatorSpotReport(value: unknown): value is OperatorSpotReport {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.zoneId === 'string'
    && typeof value.sectionId === 'string'
    && typeof value.spotNumber === 'number' && Number.isInteger(value.spotNumber)
    && typeof value.spotId === 'string'
    && typeof value.available === 'boolean'
    && isDateString(value.observedAt)
    && typeof value.source === 'string'
    && (value.verdict === 'Accepted' || value.verdict === 'Rejected')
    && typeof value.reasonCode === 'string'
    && typeof value.reason === 'string'
    && isDateString(value.createdAt)
    && (value.note === undefined || value.note === null || typeof value.note === 'string')
    && (value.releasedSessionId === null || typeof value.releasedSessionId === 'string')
}

export function isOperatorSpotReportResult(value: unknown): value is OperatorSpotReportResult {
  return isRecord(value)
    && Array.isArray(value.reports)
    && value.reports.every(isOperatorSpotReport)
    && typeof value.page === 'number' && Number.isInteger(value.page) && value.page > 0
    && typeof value.pageSize === 'number' && Number.isInteger(value.pageSize) && value.pageSize > 0
    && typeof value.total === 'number' && Number.isInteger(value.total) && value.total >= 0
}

export function isOperatorReportResult(value: unknown): value is OperatorReportResult {
  return isRecord(value)
    && Array.isArray(value.reports)
    && value.reports.every(isOperatorReport)
    && typeof value.page === 'number' && Number.isInteger(value.page) && value.page > 0
    && typeof value.pageSize === 'number' && Number.isInteger(value.pageSize) && value.pageSize > 0
    && typeof value.total === 'number' && Number.isInteger(value.total) && value.total >= 0
}
