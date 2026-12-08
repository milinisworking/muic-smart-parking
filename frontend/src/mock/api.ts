import { ApiError } from '../api/client'
import { isApiUser, isOperatorSpotReport, isParkingSession } from '../api/types'
import type {
  ApiSpot,
  ApiUser,
  AuthResult,
  OperatorSpotReport,
  OperatorSpotReportInput,
  OperatorSpotReportResult,
  ParkingSession,
  SignupInput,
  SpotInventory,
  UserRole,
  ZoneListResult,
} from '../api/types'
import { formatSpotCode, getSpots, getSpotSections, isAvailableByZoneSnapshot } from '../services/spotLayout'
import { initialZones } from './data'

const MOCK_AUTH_KEY = 'parkly-mock-auth'
const MOCK_USERS_KEY = 'parkly-mock-users'
const MOCK_SPOT_REPORTS_KEY = 'parkly-mock-spot-reports-v2'
const MOCK_SESSIONS_KEY = 'parkly-mock-sessions'
const MOCK_FEE_PER_HOUR = 20
const MOCK_FEE_FREE_SECONDS = 5 * 60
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

function loadSpotReports(): OperatorSpotReport[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(MOCK_SPOT_REPORTS_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(isOperatorSpotReport) : []
  } catch {
    return []
  }
}

interface MockSession extends ParkingSession {
  ownerEmail: string
}

function loadSessions(): MockSession[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(MOCK_SESSIONS_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((value): value is MockSession =>
      isParkingSession(value) && typeof (value as { ownerEmail?: unknown }).ownerEmail === 'string')
  } catch {
    return []
  }
}

function saveSessions(sessions: MockSession[]): void {
  localStorage.setItem(MOCK_SESSIONS_KEY, JSON.stringify(sessions))
}

function withoutOwner(session: MockSession): ParkingSession {
  return {
    id: session.id,
    zoneId: session.zoneId,
    zoneName: session.zoneName,
    spotId: session.spotId,
    section: session.section,
    status: session.status,
    startedAt: session.startedAt,
    stoppedAt: session.stoppedAt,
    feeBaht: session.feeBaht,
    completedAt: session.completedAt,
    completion: session.completion,
    paymentDeclaredAt: session.paymentDeclaredAt,
  }
}

function mockError(status: number, code: string, message: string): ApiError {
  return new ApiError({ code, message, status })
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

// The two mock car parks. `baselineAvailable` stands in for a simulated sensor feed that is always
// current: spots no operator has reported follow it, observed "now". It is never frozen in storage.
function mockZonePayloads() {
  return initialZones.slice(0, 2).map((zone) => ({
    id: zone.id,
    name: zone.name,
    capacity: zone.capacity,
    baselineAvailable: zone.available,
  }))
}

type MockZone = ReturnType<typeof mockZonePayloads>[number]

// Mirrors spot_inventory() in database/04_spots_sessions.sql: a session wins; otherwise the newest of
// an accepted report or a finished session (spot free at that moment). Mock mode behaves like the real
// backend with `npm run seed:spots:watch` running: a simulated sensor keeps re-confirming every spot's
// latest state, so every spot is equally current and none goes stale. (Demonstrate Stale with the real API.)
function buildMockSpots(zone: MockZone, userEmail: string | null, now: number): ApiSpot[] {
  const reports = loadSpotReports().filter((report) => report.zoneId === zone.id && report.verdict === 'Accepted')
  const sessions = loadSessions().filter((session) => session.zoneId === zone.id)
  const nowIso = new Date(now).toISOString()
  return getSpotSections(zone.id, zone.name, zone.capacity).flatMap((section) =>
    getSpots(section).map((spot) => {
      const open = sessions.find((candidate) => candidate.spotId === spot.id && candidate.status !== 'completed')
      const report = reports
        .filter((candidate) => candidate.spotId === spot.id)
        .sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt))[0]
      const finished = sessions
        .filter((candidate) => candidate.spotId === spot.id && candidate.completedAt)
        .map((candidate) => candidate.completedAt!)
        .sort((a, b) => Date.parse(b) - Date.parse(a))[0]
      let available: boolean
      if (finished && (!report || Date.parse(finished) > Date.parse(report.observedAt))) available = true
      else if (report) available = report.available
      else available = isAvailableByZoneSnapshot(section, spot, zone.baselineAvailable)
      const status: ApiSpot['status'] = open ? 'in_session' : available ? 'available' : 'occupied'
      return {
        id: spot.id,
        section: section.id,
        number: spot.index + 1,
        status,
        observedAt: nowIso,
        heldByYou: Boolean(open && userEmail && open.ownerEmail === userEmail),
      }
    }))
}

// Mirrors zone_spot_availability(): totals come from the spots, FULL only when every spot is fresh.
function mockZoneFromSpots(zone: MockZone, spots: ApiSpot[], now: number): ZoneListResult['zones'][number] {
  const count = (status: ApiSpot['status']) => spots.filter((spot) => spot.status === status).length
  const available = count('available')
  const parked = count('occupied') + count('in_session')
  const stale = count('stale')
  const unknown = count('unknown')
  const status = available > 0 ? 'Available' : stale + unknown === 0 ? 'Full' : stale > 0 ? 'Stale' : 'Unknown'
  const latest = spots.reduce((max, spot) => Math.max(max, spot.observedAt ? Date.parse(spot.observedAt) : 0), 0)
  return {
    id: zone.id,
    name: zone.name,
    capacity: zone.capacity,
    available,
    parked,
    observedAt: latest ? new Date(latest).toISOString() : null,
    source: 'simulated',
    status,
    statusFromServer: true,
    updatedMinutesAgo: latest ? Math.max(0, Math.floor((now - latest) / 60_000)) : null,
    unknownSpots: unknown,
    staleSpots: stale,
  }
}

export async function mockZones(): Promise<ZoneListResult> {
  const now = Date.now()
  const email = currentUser()?.email ?? null
  return {
    zones: mockZonePayloads().map((zone) => mockZoneFromSpots(zone, buildMockSpots(zone, email, now), now)),
    serverNow: now,
    freshnessThresholdMinutes: 10,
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
  return { zone, serverNow: result.serverNow, freshnessThresholdMinutes: result.freshnessThresholdMinutes }
}

// --- Per-spot reports and sessions (browser-only imitation of database/04_spots_sessions.sql) ---

function requireMockUser(): ApiUser {
  const user = currentUser()
  if (!user) throw mockError(401, 'UNAUTHENTICATED', 'Please log in.')
  return user
}

function openSessions(): MockSession[] {
  return loadSessions().filter((session) => session.status !== 'completed')
}

export async function mockSubmitSpotReport(input: OperatorSpotReportInput): Promise<OperatorSpotReport> {
  const user = requireMockUser()
  if (user.role !== 'operator') throw mockError(403, 'FORBIDDEN', 'No access')
  const now = Date.now()
  const observedAt = input.observedAt ?? new Date(now).toISOString()
  const spotId = formatSpotCode(input.sectionId, input.spotNumber)
  const reports = loadSpotReports()
  const latest = reports.find((report) => report.zoneId === input.zoneId && report.spotId === spotId && report.verdict === 'Accepted')
  let reasonCode = 'ACCEPTED'
  let reason = 'Spot report accepted'
  if (Date.parse(observedAt) > now + 2 * 60_000) {
    reasonCode = 'REJECTED_FUTURE_TIMESTAMP'
    reason = 'Observation time is in the future'
  } else if (latest && Date.parse(observedAt) <= Date.parse(latest.observedAt)) {
    reasonCode = 'REJECTED_OUT_OF_ORDER'
    reason = 'Observation is not newer than the latest accepted report'
  }
  let releasedSessionId: string | null = null
  if (reasonCode === 'ACCEPTED' && input.available) {
    const sessions = loadSessions()
    const held = sessions.find((session) => session.status !== 'completed' && session.zoneId === input.zoneId
      && session.spotId === spotId && Date.parse(session.startedAt) < Date.parse(observedAt))
    if (held) {
      const completedAt = new Date(now).toISOString()
      held.stoppedAt ??= observedAt
      held.feeBaht ??= mockFee(held.startedAt, held.stoppedAt)
      Object.assign(held, { status: 'completed', completedAt, completion: 'operator_released', paymentDeclaredAt: completedAt })
      saveSessions(sessions)
      releasedSessionId = held.id
      reason = 'Spot report accepted; the parking session on this spot was closed'
    }
  }
  const report: OperatorSpotReport = {
    id: `mock-${crypto.randomUUID()}`,
    zoneId: input.zoneId,
    sectionId: input.sectionId,
    spotNumber: input.spotNumber,
    spotId,
    available: input.available,
    observedAt,
    source: 'manual',
    verdict: reasonCode === 'ACCEPTED' ? 'Accepted' : 'Rejected',
    reasonCode,
    reason,
    createdAt: new Date(now).toISOString(),
    note: input.note?.trim() || null,
    releasedSessionId,
  }
  localStorage.setItem(MOCK_SPOT_REPORTS_KEY, JSON.stringify([report, ...reports]))
  return report
}

export async function mockSpotReports(filters: {
  page: number
  pageSize: number
  zoneId?: string
  status?: string
}): Promise<OperatorSpotReportResult> {
  let reports = loadSpotReports()
  if (filters.zoneId) reports = reports.filter((report) => report.zoneId === filters.zoneId)
  if (filters.status) reports = reports.filter((report) => report.verdict.toLowerCase() === filters.status?.toLowerCase())
  const start = (filters.page - 1) * filters.pageSize
  return { reports: reports.slice(start, start + filters.pageSize), page: filters.page, pageSize: filters.pageSize, total: reports.length }
}

export async function mockZoneSpots(zoneId: string): Promise<SpotInventory> {
  const user = requireMockUser()
  const zone = mockZonePayloads().find((candidate) => candidate.id === zoneId)
  if (!zone) throw mockError(404, 'ZONE_NOT_FOUND', 'Parking zone not found')
  const now = Date.now()
  return { zoneId, spots: buildMockSpots(zone, user.email, now), serverNow: now }
}

// Same rule as demo_fee() in database/05_demo_fee_free_minutes.sql: the first 5 minutes are free,
// then ฿20 per started hour counted from the start. Used only in mock mode.
export function mockFee(startedAt: string, stoppedAt: string): number {
  const ms = Math.max(0, Date.parse(stoppedAt) - Date.parse(startedAt))
  if (ms <= MOCK_FEE_FREE_SECONDS * 1000) return 0
  return Math.ceil(ms / 3_600_000) * MOCK_FEE_PER_HOUR
}

export async function mockCurrentSession(): Promise<ParkingSession | null> {
  const user = requireMockUser()
  const session = openSessions().find((candidate) => candidate.ownerEmail === user.email)
  return session ? withoutOwner(session) : null
}

export async function mockStartSession(zoneId: string, spotId: string): Promise<ParkingSession> {
  const user = requireMockUser()
  if (user.role !== 'driver') throw mockError(403, 'FORBIDDEN', 'Only driver accounts can park')
  if (openSessions().some((session) => session.ownerEmail === user.email)) {
    throw mockError(409, 'SESSION_EXISTS', 'You already have an unfinished parking session')
  }
  const spot = (await mockZoneSpots(zoneId)).spots.find((candidate) => candidate.id === spotId)
  if (!spot) throw mockError(404, 'SPOT_NOT_FOUND', 'Parking spot not found')
  if (spot.status === 'in_session') throw mockError(409, 'SPOT_TAKEN', 'Another driver has just taken this spot. Please choose another one.')
  if (spot.status !== 'available') throw mockError(409, 'SPOT_UNAVAILABLE', 'This spot is not available any more. The map has been refreshed.')
  const zone = mockZonePayloads().find((candidate) => candidate.id === zoneId)
  const session: MockSession = {
    id: `mock-${crypto.randomUUID()}`,
    ownerEmail: user.email,
    zoneId,
    zoneName: zone?.name ?? zoneId,
    spotId,
    section: spot.section,
    status: 'active',
    startedAt: new Date().toISOString(),
    stoppedAt: null,
    feeBaht: null,
    completedAt: null,
    completion: null,
    paymentDeclaredAt: null,
  }
  saveSessions([...loadSessions(), session])
  return withoutOwner(session)
}

export async function mockStopSession(): Promise<ParkingSession> {
  const user = requireMockUser()
  const sessions = loadSessions()
  const session = sessions.find((candidate) => candidate.ownerEmail === user.email && candidate.status !== 'completed')
  if (!session) throw mockError(404, 'NO_ACTIVE_SESSION', 'You have no unfinished parking session')
  if (session.status === 'active') {
    session.status = 'payment_pending'
    session.stoppedAt = new Date().toISOString()
    session.feeBaht = mockFee(session.startedAt, session.stoppedAt)
    saveSessions(sessions)
  }
  return withoutOwner(session)
}

export async function mockConfirmPayment(): Promise<ParkingSession> {
  const user = requireMockUser()
  const sessions = loadSessions()
  const session = sessions.find((candidate) => candidate.ownerEmail === user.email && candidate.status !== 'completed')
  if (!session) throw mockError(404, 'NO_ACTIVE_SESSION', 'You have no unfinished parking session')
  if (session.status === 'active') throw mockError(409, 'SESSION_NOT_STOPPED', 'Stop the parking session before confirming payment')
  const now = new Date().toISOString()
  Object.assign(session, { status: 'completed', completedAt: now, completion: 'driver_self_confirmed', paymentDeclaredAt: now })
  saveSessions(sessions)
  return withoutOwner(session)
}
