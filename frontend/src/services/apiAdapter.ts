import { apiClient, apiRequest, ApiError } from '../api/client'
import {
  isAuthResult,
  isApiUser,
  isOperatorReport,
  isOperatorReportResult,
  isRecord,
  isZoneDetailPayload,
  isZonePayloadResult,
  type ApiUser,
  type AuthResult,
  type OperatorReport,
  type OperatorReportInput,
  type OperatorReportResult,
  type OperatorSpotReport,
  type OperatorSpotReportInput,
  type SignupInput,
  type ZoneListResult,
  type ZonePayload,
} from '../api/types'

const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false'
const API_ASSUMPTIONS = {
  login: '/auth/login',
  logout: '/auth/logout',
  signup: '/auth/signup',
  me: '/auth/me',
  zones: '/zones',
  report: '/operator/reports',
  reports: '/operator/reports',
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

function requireZoneList(value: unknown, dateHeader: string | undefined): ZoneListResult {
  if (!isZonePayloadResult(value)) throw invalidPayload('zone list')
  const headerTime = dateHeader ? Date.parse(dateHeader) : Number.NaN
  const serverTime = value.now ? Date.parse(value.now) : Number.NaN
  const serverNow = Number.isFinite(serverTime) ? serverTime : Number.isFinite(headerTime) ? headerTime : Date.now()
  return {
    zones: value.zones.map((zone) => normalizeZone(zone)),
    serverNow,
    freshnessThresholdMinutes: value.freshnessThresholdMinutes,
  }
}

function normalizeZone(zone: ZonePayload): ZoneListResult['zones'][number] {
  return {
    ...zone,
    status: 'Unknown',
    updatedMinutesAgo: null,
  }
}

function requireReport(value: unknown): OperatorReport {
  if (!isOperatorReport(value)) throw invalidPayload('operator report')
  return value
}

function requireReportList(value: unknown): OperatorReportResult {
  if (!isOperatorReportResult(value)) throw invalidPayload('operator report history')
  return value
}

function mockMode() {
  return import('../mock/api')
}

export const apiAdapter = {
  async login(email: string, password: string): Promise<AuthResult> {
    if (USE_MOCK) return (await mockMode()).mockLogin(email, password)
    const data: unknown = await apiRequest({ method: 'post', url: API_ASSUMPTIONS.login, data: { email, password } })
    return requireAuthResult(data)
  },
  async signup(input: SignupInput): Promise<AuthResult> {
    if (USE_MOCK) return (await mockMode()).mockSignup(input)
    const data: unknown = await apiRequest({ method: 'post', url: API_ASSUMPTIONS.signup, data: input })
    return requireAuthResult(data)
  },
  async me(): Promise<ApiUser> {
    if (USE_MOCK) return (await mockMode()).mockMe()
    const data: unknown = await apiRequest({ method: 'get', url: API_ASSUMPTIONS.me })
    return requireUser(data)
  },
  async updateProfile(input: { name: string; licensePlate?: string; carModel?: string }): Promise<ApiUser> {
    if (USE_MOCK) {
      const current = await (await mockMode()).mockMe()
      return (await mockMode()).mockUpdateProfile({ ...current, ...input })
    }
    const data: unknown = await apiRequest({
      method: 'patch',
      url: API_ASSUMPTIONS.me,
      data: input,
    })
    return requireUser(data)
  },
  async logout(): Promise<void> {
    if (USE_MOCK) {
      await (await mockMode()).mockLogout()
      return
    }
    await apiRequest({ method: 'post', url: API_ASSUMPTIONS.logout })
  },
  async zones(): Promise<ZoneListResult> {
    if (USE_MOCK) return (await mockMode()).mockZones()
    const response = await apiClient.get<unknown>(API_ASSUMPTIONS.zones)
    return requireZoneList(response.data, response.headers.date)
  },
  async zone(id: string): Promise<{ zone: ZoneListResult['zones'][number]; serverNow: number; freshnessThresholdMinutes: number | null }> {
    if (USE_MOCK) return (await mockMode()).mockZone(id)
    const response = await apiClient.get<unknown>(`${API_ASSUMPTIONS.zones}/${encodeURIComponent(id)}`)
    const payload = response.data
    if (!isZoneDetailPayload(payload)) {
      throw invalidPayload('zone detail')
    }
    const headerTime = response.headers.date ? Date.parse(response.headers.date) : Number.NaN
    const serverTime = payload.now ? Date.parse(payload.now) : Number.NaN
    return {
      zone: normalizeZone(payload.zone),
      serverNow: Number.isFinite(serverTime) ? serverTime : Number.isFinite(headerTime) ? headerTime : Date.now(),
      freshnessThresholdMinutes: payload.freshnessThresholdMinutes ?? null,
    }
  },
  async submitReport(input: OperatorReportInput): Promise<OperatorReport> {
    if (USE_MOCK) return (await mockMode()).mockSubmitReport(input)
    const data: unknown = await apiRequest({ method: 'post', url: API_ASSUMPTIONS.report, data: input })
    const candidate = isRecord(data) && 'report' in data ? data.report : data
    return requireReport(candidate)
  },
  async reports(filters: { page: number; pageSize: number; zoneId?: string; status?: string }): Promise<OperatorReportResult> {
    if (USE_MOCK) return (await mockMode()).mockReports(filters)
    const response: unknown = await apiRequest({
      method: 'get',
      url: API_ASSUMPTIONS.reports,
      params: {
        page: filters.page,
        pageSize: filters.pageSize,
        ...(filters.zoneId ? { zoneId: filters.zoneId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
      },
    })
    return requireReportList(response)
  },
  async submitSpotReport(input: OperatorSpotReportInput): Promise<OperatorSpotReport> {
    if (USE_MOCK) return (await mockMode()).mockSubmitSpotReport(input)
    throw new ApiError({
      code: 'FEATURE_UNSUPPORTED',
      message: 'Individual parking-spot reports are not supported by the configured API.',
      status: 501,
    })
  },
  async spotReports(zoneId?: string): Promise<OperatorSpotReport[]> {
    if (USE_MOCK) return (await mockMode()).mockSpotReports(zoneId)
    throw new ApiError({
      code: 'FEATURE_UNSUPPORTED',
      message: 'Individual parking-spot reports are not supported by the configured API.',
      status: 501,
    })
  },
}
