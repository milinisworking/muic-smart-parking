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
  observedAt: string | null
  source: ZoneSource
  status: ZoneStatus
  updatedMinutesAgo: number | null
}

export interface ZonePayload {
  id: string
  name: string
  capacity: number
  available: number
  observedAt: string | null
  source: ZoneSource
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
  available: boolean
  observedAt: string
  createdAt: string
}

export interface OperatorSpotReportInput {
  zoneId: string
  sectionId: string
  spotNumber: number
  available: boolean
  observedAt: string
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

export function isOperatorReportResult(value: unknown): value is OperatorReportResult {
  return isRecord(value)
    && Array.isArray(value.reports)
    && value.reports.every(isOperatorReport)
    && typeof value.page === 'number' && Number.isInteger(value.page) && value.page > 0
    && typeof value.pageSize === 'number' && Number.isInteger(value.pageSize) && value.pageSize > 0
    && typeof value.total === 'number' && Number.isInteger(value.total) && value.total >= 0
}
