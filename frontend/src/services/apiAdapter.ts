import { apiClient, apiRequest, ApiError } from '../api/client'
import {
  isAuthResult,
  isApiUser,
  isOperatorSpotReport,
  isOperatorSpotReportResult,
  isParkingSession,
  isRecord,
  isSpotInventoryPayload,
  isZoneDetailPayload,
  isZonePayloadResult,
  type ApiUser,
  type AuthResult,
  type OperatorSpotReport,
  type OperatorSpotReportInput,
  type OperatorSpotReportResult,
  type ParkingSession,
  type SignupInput,
  type SpotInventory,
  type ZoneListResult,
  type ZonePayload,
} from '../api/types'
import { zoneStatusFromServer } from './freshness'

const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false'
// Endpoint paths; documented in frontend/CONTRACT.md.
const API_PATHS = {
  login: '/auth/login',
  logout: '/auth/logout',
  signup: '/auth/signup',
  me: '/auth/me',
  zones: '/zones',
  spotReports: '/operator/spot-reports',
  spotReportPermissions: '/operator/spot-reports/permissions',
  currentSession: '/sessions/current',
  sessions: '/sessions',
  stopSession: '/sessions/current/stop',
  confirmPayment: '/sessions/current/confirm-payment',
} as const

function invalidPayload(resource: string): ApiError {
  return new ApiError({
    code: 'INVALID_RESPONSE',
    message: `The server returned an invalid ${resource} response.`,
    status: 502,
  })
}

function requireAuthResult(value: unknown): AuthResult {
  if (!isAuthResult(value)) throw invalidPayload('authentication')
  return value
}

function requireUser(value: unknown): ApiUser {
  const candidate = isRecord(value) && 'user' in value ? value.user : value
  if (!isApiUser(candidate)) {
    throw invalidPayload('user')
  }
  return candidate
}

function serverTime(now: string | null | undefined, dateHeader: string | undefined): number {
  const serverValue = now ? Date.parse(now) : Number.NaN
  const headerValue = dateHeader ? Date.parse(dateHeader) : Number.NaN
  return Number.isFinite(serverValue) ? serverValue : Number.isFinite(headerValue) ? headerValue : Date.now()
}

function requireZoneList(value: unknown, dateHeader: string | undefined): ZoneListResult {
  if (!isZonePayloadResult(value)) throw invalidPayload('zone list')
  return {
    zones: value.zones.map((zone) => normalizeZone(zone)),
    serverNow: serverTime(value.now, dateHeader),
    freshnessThresholdMinutes: value.freshnessThresholdMinutes,
  }
}

// The database decides Available/Full/Stale/Unknown; the client only falls back to its own rule without it.
function normalizeZone(zone: ZonePayload): ZoneListResult['zones'][number] {
  const serverStatus = zoneStatusFromServer(zone.availabilityStatus)
  return {
    ...zone,
    status: serverStatus ?? 'Unknown',
    statusFromServer: serverStatus !== null,
    updatedMinutesAgo: null,
    ...(typeof zone.unknown === 'number' ? { unknownSpots: zone.unknown } : {}),
    ...(typeof zone.stale === 'number' ? { staleSpots: zone.stale } : {}),
  }
}

function requireSession(value: unknown): ParkingSession {
  const candidate = isRecord(value) && 'session' in value ? value.session : value
  if (!isParkingSession(candidate)) throw invalidPayload('parking session')
  return candidate
}

function mockMode() {
  return import('../mock/api')
}

export const apiAdapter = {
  async login(email: string, password: string): Promise<AuthResult> {
    if (USE_MOCK) return (await mockMode()).mockLogin(email, password)
    const data: unknown = await apiRequest({ method: 'post', url: API_PATHS.login, data: { email, password } })
    return requireAuthResult(data)
  },
  async signup(input: SignupInput): Promise<AuthResult> {
    if (USE_MOCK) return (await mockMode()).mockSignup(input)
    const data: unknown = await apiRequest({ method: 'post', url: API_PATHS.signup, data: input })
    return requireAuthResult(data)
  },
  // Like me(), plus the token the API returns, so a tab restored from the shared cookie can keep its own token.
  async restoreSession(): Promise<AuthResult> {
    if (USE_MOCK) return { user: await (await mockMode()).mockMe() }
    const data: unknown = await apiRequest({ method: 'get', url: API_PATHS.me })
    return isAuthResult(data) ? data : { user: requireUser(data) }
  },
  async me(): Promise<ApiUser> {
    if (USE_MOCK) return (await mockMode()).mockMe()
    const data: unknown = await apiRequest({ method: 'get', url: API_PATHS.me })
    return requireUser(data)
  },
  async updateProfile(input: { name: string; licensePlate?: string; carModel?: string }): Promise<ApiUser> {
    if (USE_MOCK) {
      const current = await (await mockMode()).mockMe()
      return (await mockMode()).mockUpdateProfile({ ...current, ...input })
    }
    const data: unknown = await apiRequest({ method: 'patch', url: API_PATHS.me, data: input })
    return requireUser(data)
  },
  async logout(): Promise<void> {
    if (USE_MOCK) {
      await (await mockMode()).mockLogout()
      return
    }
    await apiRequest({ method: 'post', url: API_PATHS.logout })
  },
  async zones(): Promise<ZoneListResult> {
    if (USE_MOCK) return (await mockMode()).mockZones()
    const response = await apiClient.get<unknown>(API_PATHS.zones)
    return requireZoneList(response.data, response.headers.date)
  },
  async zone(id: string): Promise<{ zone: ZoneListResult['zones'][number]; serverNow: number; freshnessThresholdMinutes: number | null }> {
    if (USE_MOCK) return (await mockMode()).mockZone(id)
    const response = await apiClient.get<unknown>(`${API_PATHS.zones}/${encodeURIComponent(id)}`)
    const payload = response.data
    if (!isZoneDetailPayload(payload)) throw invalidPayload('zone detail')
    return {
      zone: normalizeZone(payload.zone),
      serverNow: serverTime(payload.now, response.headers.date),
      freshnessThresholdMinutes: payload.freshnessThresholdMinutes ?? null,
    }
  },
  async zoneSpots(zoneId: string): Promise<SpotInventory> {
    if (USE_MOCK) return (await mockMode()).mockZoneSpots(zoneId)
    const response = await apiClient.get<unknown>(`${API_PATHS.zones}/${encodeURIComponent(zoneId)}/spots`)
    const payload = response.data
    if (!isSpotInventoryPayload(payload)) throw invalidPayload('spot inventory')
    return { zoneId: payload.zoneId, spots: payload.spots, serverNow: serverTime(payload.now, response.headers.date) }
  },
  async submitSpotReport(input: OperatorSpotReportInput): Promise<OperatorSpotReport> {
    if (USE_MOCK) return (await mockMode()).mockSubmitSpotReport(input)
    const { note, ...requestInput } = input
    const data: unknown = await apiRequest({ method: 'post', url: API_PATHS.spotReports, data: requestInput })
    const candidate = isRecord(data) && 'report' in data ? data.report : data
    if (!isOperatorSpotReport(candidate)) throw invalidPayload('spot report')
    return { ...candidate, note: note?.trim() || null }
  },
  async spotReportPermissions(): Promise<string[]> {
    if (USE_MOCK) {
      const result = await (await mockMode()).mockZones()
      return result.zones.map((zone) => zone.id)
    }
    const data: unknown = await apiRequest({ method: 'get', url: API_PATHS.spotReportPermissions })
    if (!isRecord(data) || !Array.isArray(data.zoneIds)
      || !data.zoneIds.every((zoneId): zoneId is string => typeof zoneId === 'string')) {
      throw invalidPayload('operator zone permissions')
    }
    return data.zoneIds
  },
  async spotReports(filters: { page: number; pageSize: number; zoneId?: string; status?: string }): Promise<OperatorSpotReportResult> {
    if (USE_MOCK) return (await mockMode()).mockSpotReports(filters)
    const data: unknown = await apiRequest({
      method: 'get',
      url: API_PATHS.spotReports,
      params: {
        page: filters.page,
        pageSize: filters.pageSize,
        ...(filters.zoneId ? { zoneId: filters.zoneId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
      },
    })
    if (!isOperatorSpotReportResult(data)) throw invalidPayload('spot report history')
    return data
  },
  async currentSession(): Promise<ParkingSession | null> {
    if (USE_MOCK) return (await mockMode()).mockCurrentSession()
    const data: unknown = await apiRequest({ method: 'get', url: API_PATHS.currentSession })
    if (isRecord(data) && data.session === null) return null
    return requireSession(data)
  },
  async startSession(zoneId: string, spotId: string): Promise<ParkingSession> {
    if (USE_MOCK) return (await mockMode()).mockStartSession(zoneId, spotId)
    return requireSession(await apiRequest({ method: 'post', url: API_PATHS.sessions, data: { zoneId, spotId } }))
  },
  async stopSession(): Promise<ParkingSession> {
    if (USE_MOCK) return (await mockMode()).mockStopSession()
    return requireSession(await apiRequest({ method: 'post', url: API_PATHS.stopSession }))
  },
  async confirmPayment(): Promise<ParkingSession> {
    if (USE_MOCK) return (await mockMode()).mockConfirmPayment()
    return requireSession(await apiRequest({ method: 'post', url: API_PATHS.confirmPayment }))
  },
}
