import { ApiError } from '../api/client'
import { isApiUser } from '../api/types'
import type {
  ApiUser,
  AuthResult,
  OperatorReport,
  OperatorReportInput,
  OperatorReportResult,
  OperatorSpotReport,
  OperatorSpotReportInput,
  SignupInput,
  UserRole,
  ZoneListResult,
} from '../api/types'
import { initialOperatorEntries, initialZones } from './data'

const MOCK_AUTH_KEY = 'parkly-mock-auth'
const MOCK_USERS_KEY = 'parkly-mock-users'
const MOCK_REPORTS_KEY = 'parkly-mock-reports'
const MOCK_SPOT_REPORTS_KEY = 'parkly-mock-spot-reports'
const MOCK_ZONES_KEY = 'parkly-mock-zones'
const MOCK_PROFILES_KEY = 'parkly-mock-profiles'
const MOCK_OPERATOR_EMAIL = 'operator1@gmail.com'
const MOCK_OPERATOR_PASSWORD = '123456789'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function loadUsers(): ApiUser[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(MOCK_USERS_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    const users = parsed.filter(isApiUser).map((user) => ({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      ...(user.licensePlate !== undefined ? { licensePlate: user.licensePlate } : {}),
      ...(user.carModel !== undefined ? { carModel: user.carModel } : {}),
    }))
    if (JSON.stringify(users) !== JSON.stringify(parsed)) saveUsers(users)
    return users
  } catch {
    return []
  }
}

function saveUsers(users: ApiUser[]): void {
  localStorage.setItem(MOCK_USERS_KEY, JSON.stringify(users))
}

function loadReports(): OperatorReport[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(MOCK_REPORTS_KEY) ?? 'null')
    if (Array.isArray(parsed)) {
      return parsed.filter((report): report is OperatorReport =>
        isRecord(report)
        && typeof report.id === 'string'
        && typeof report.zoneId === 'string'
        && typeof report.value === 'number'
        && typeof report.observedAt === 'string'
        && typeof report.source === 'string'
        && (report.verdict === 'Accepted' || report.verdict === 'Rejected')
        && typeof report.reasonCode === 'string'
        && typeof report.reason === 'string'
        && typeof report.createdAt === 'string',
      )
    }
  } catch {
    return []
  }
  const now = new Date().toISOString()
  return initialOperatorEntries.map((entry) => ({
    id: String(entry.id),
    zoneId: 'phy',
    value: entry.value,
    observedAt: now,
    source: 'simulated',
    verdict: entry.accepted ? 'Accepted' : 'Rejected',
    reasonCode: entry.reason.toUpperCase().replaceAll(/[^A-Z0-9]+/g, '_'),
    reason: entry.reason,
    createdAt: now,
  }))
}

function loadSpotReports(): OperatorSpotReport[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(MOCK_SPOT_REPORTS_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((report): report is OperatorSpotReport =>
      isRecord(report)
      && typeof report.id === 'string'
      && typeof report.zoneId === 'string'
      && typeof report.sectionId === 'string'
      && typeof report.spotNumber === 'number'
      && Number.isInteger(report.spotNumber)
      && report.spotNumber > 0
      && typeof report.available === 'boolean'
      && typeof report.observedAt === 'string'
      && typeof report.createdAt === 'string',
    )
  } catch {
    return []
  }
}

function currentUser(): ApiUser | null {
  const email = sessionStorage.getItem(MOCK_AUTH_KEY)
  if (!email) return null
  if (email === MOCK_OPERATOR_EMAIL) {
    return applyProfile({
      id: `mock-${MOCK_OPERATOR_EMAIL}`,
      email: MOCK_OPERATOR_EMAIL,
      name: 'Operator 1',
      role: 'operator',
    })
  }
  const user = loadUsers().find((candidate) => candidate.email === email)
  if (user) return applyProfile({ ...user, role: 'driver' })
  return applyProfile({
    id: `mock-${email.toLowerCase()}`,
    email,
    name: 'Mock Driver',
    role: 'driver',
    licensePlate: '',
    carModel: '',
  })
}

function applyProfile(user: ApiUser): ApiUser {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(MOCK_PROFILES_KEY) ?? '{}')
    const storedProfile = isRecord(stored) ? stored[user.email.toLowerCase()] : undefined
    if (isRecord(storedProfile)) {
      const profile = storedProfile
      return {
        ...user,
        ...(typeof profile.name === 'string' ? { name: profile.name } : {}),
        ...(typeof profile.licensePlate === 'string' ? { licensePlate: profile.licensePlate } : {}),
        ...(typeof profile.carModel === 'string' ? { carModel: profile.carModel } : {}),
      }
    }
  } catch {
    return user
  }
  return user
}

function tokenResult(user: ApiUser): AuthResult {
  sessionStorage.setItem(MOCK_AUTH_KEY, user.email)
  return { user }
}

export function getMockLoginRole(email: string, password: string): UserRole | null {
  const normalizedEmail = email.trim().toLowerCase()
  if (!password) return null
  if (normalizedEmail === MOCK_OPERATOR_EMAIL) {
    return password === MOCK_OPERATOR_PASSWORD ? 'operator' : null
  }
  return 'driver'
}

export async function mockLogin(email: string, password: string): Promise<AuthResult> {
  const normalizedEmail = email.trim().toLowerCase()
  const role = getMockLoginRole(normalizedEmail, password)
  if (!role) {
    throw new ApiError({
      code: 'INVALID_CREDENTIALS',
      message: 'Incorrect email or password',
      status: 401,
    })
  }
  const savedUser = role === 'driver'
    ? loadUsers().find((user) => user.email === normalizedEmail)
    : undefined
  const user: ApiUser = savedUser
    ? { ...savedUser, role: 'driver' }
    : {
        id: `mock-${normalizedEmail}`,
        email: normalizedEmail,
        name: role === 'operator' ? 'Operator 1' : 'Mock Driver',
        role,
        ...(role === 'driver' ? { licensePlate: '', carModel: '' } : {}),
      }
  return tokenResult(applyProfile(user))
}

export async function mockSignup(input: SignupInput): Promise<AuthResult> {
  const email = input.email.trim().toLowerCase()
  if (email === MOCK_OPERATOR_EMAIL || loadUsers().some((user) => user.email === email)) {
    throw new ApiError({
      code: 'EMAIL_TAKEN',
      message: 'This email is not available',
      status: 409,
      fields: { email: 'This email is not available' },
    })
  }
  const user: ApiUser = {
    id: `mock-${crypto.randomUUID()}`,
    email,
    name: input.name.trim(),
    role: 'driver',
    licensePlate: input.licensePlate ?? '',
    carModel: input.carModel ?? '',
  }
  saveUsers([...loadUsers(), user])
  return tokenResult(user)
}

export async function mockMe(): Promise<ApiUser> {
  const user = currentUser()
  if (!user) throw new ApiError({ code: 'UNAUTHENTICATED', message: 'Please log in.', status: 401 })
  return user
}

export async function mockLogout(): Promise<void> {
  sessionStorage.removeItem(MOCK_AUTH_KEY)
}

export async function mockUpdateProfile(input: ApiUser): Promise<ApiUser> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(MOCK_PROFILES_KEY) ?? '{}')
    const profiles = isRecord(stored) ? stored : {}
    profiles[input.email.toLowerCase()] = {
      name: input.name,
      licensePlate: input.licensePlate ?? '',
      carModel: input.carModel ?? '',
    }
    localStorage.setItem(MOCK_PROFILES_KEY, JSON.stringify(profiles))
  } catch {
    localStorage.setItem(MOCK_PROFILES_KEY, JSON.stringify({
      [input.email.toLowerCase()]: {
        name: input.name,
        licensePlate: input.licensePlate ?? '',
        carModel: input.carModel ?? '',
      },
    }))
  }
  const users = loadUsers()
  const userIndex = users.findIndex((user) => user.email === input.email)
  if (userIndex >= 0) {
    const user = users[userIndex]
    if (user) users[userIndex] = { ...user, ...input }
    saveUsers(users)
  }
  return input
}

function mockZonePayloads() {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(MOCK_ZONES_KEY) ?? 'null')
    if (Array.isArray(parsed) && parsed.every((zone) =>
      isRecord(zone)
      && typeof zone.id === 'string'
      && typeof zone.name === 'string'
      && typeof zone.capacity === 'number'
      && typeof zone.available === 'number'
      && typeof zone.observedAt === 'string'
      && typeof zone.source === 'string')) {
      return parsed
    }
  } catch {
    return initialZones.slice(0, 2).map((zone) => ({
      id: zone.id,
      name: zone.name,
      capacity: zone.capacity,
      available: zone.available,
      observedAt: new Date(Date.now() - zone.updatedMinutesAgo * 60_000).toISOString(),
      source: 'simulated',
    }))
  }
  const result = initialZones.slice(0, 2).map((zone) => ({
    id: zone.id,
    name: zone.name,
    capacity: zone.capacity,
    available: zone.available,
    observedAt: new Date(Date.now() - zone.updatedMinutesAgo * 60_000).toISOString(),
    source: 'simulated',
  }))
  localStorage.setItem(MOCK_ZONES_KEY, JSON.stringify(result))
  return result
}

export async function mockZones(): Promise<ZoneListResult> {
  const now = Date.now()
  return {
    zones: mockZonePayloads().map((zone) => ({
      id: zone.id,
      name: zone.name,
      capacity: zone.capacity,
      available: zone.available,
      observedAt: zone.observedAt,
      source: zone.source,
      status: 'Unknown',
      updatedMinutesAgo: null,
    })),
    serverNow: now,
    freshnessThresholdMinutes: null,
  }
}

export async function mockZone(id: string): Promise<{
  zone: ZoneListResult['zones'][number]
  serverNow: number
  freshnessThresholdMinutes: number | null
}> {
  const result = await mockZones()
  const zone = result.zones.find((candidate) => candidate.id === id)
  if (!zone) throw new ApiError({ code: 'NOT_FOUND', message: 'Zone not found.', status: 404 })
  return { zone, serverNow: result.serverNow, freshnessThresholdMinutes: null }
}

export async function mockSubmitReport(input: OperatorReportInput): Promise<OperatorReport> {
  const zone = mockZonePayloads().find((candidate) => candidate.id === input.zoneId)
  if (!zone) throw new ApiError({ code: 'NOT_FOUND', message: 'Zone not found.', status: 404 })
  const accepted = input.available >= 0 && input.available <= zone.capacity
  const report: OperatorReport = {
    id: `mock-${crypto.randomUUID()}`,
    zoneId: zone.id,
    value: input.available,
    observedAt: input.observedAt,
    source: input.source,
    verdict: accepted ? 'Accepted' : 'Rejected',
    reasonCode: accepted ? 'ACCEPTED' : input.available < 0 ? 'BELOW_ZERO' : 'ABOVE_CAPACITY',
    reason: accepted ? 'Accepted' : input.available < 0 ? 'Below zero' : `Above capacity (${zone.capacity})`,
    createdAt: new Date().toISOString(),
  }
  const reports = loadReports()
  localStorage.setItem(MOCK_REPORTS_KEY, JSON.stringify([report, ...reports]))
  if (accepted) {
    const zones = mockZonePayloads().map((candidate) => candidate.id === zone.id
      ? { ...candidate, available: input.available, observedAt: input.observedAt, source: input.source }
      : candidate)
    localStorage.setItem(MOCK_ZONES_KEY, JSON.stringify(zones))
  }
  return report
}

export async function mockSubmitSpotReport(input: OperatorSpotReportInput): Promise<OperatorSpotReport> {
  const report: OperatorSpotReport = {
    id: `mock-${crypto.randomUUID()}`,
    ...input,
    createdAt: new Date().toISOString(),
  }
  const reports = loadSpotReports()
  localStorage.setItem(MOCK_SPOT_REPORTS_KEY, JSON.stringify([report, ...reports]))
  return report
}

export async function mockSpotReports(zoneId?: string): Promise<OperatorSpotReport[]> {
  const reports = loadSpotReports()
  return zoneId ? reports.filter((report) => report.zoneId === zoneId) : reports
}

export async function mockReports(filters: {
  page: number
  pageSize: number
  zoneId?: string
  status?: string
}): Promise<OperatorReportResult> {
  let reports = loadReports()
  if (filters.zoneId) reports = reports.filter((report) => report.zoneId === filters.zoneId)
  if (filters.status) reports = reports.filter((report) => report.verdict.toLowerCase() === filters.status?.toLowerCase())
  const total = reports.length
  const start = (filters.page - 1) * filters.pageSize
  return {
    reports: reports.slice(start, start + filters.pageSize),
    page: filters.page,
    pageSize: filters.pageSize,
    total,
  }
}
