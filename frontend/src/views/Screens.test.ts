// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia'
import { createApp, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { ApiSpot, ApiZone, OperatorSpotReport, ParkingSession } from '../api/types'
import { apiAdapter } from '../services/apiAdapter'
import { useAuthStore } from '../stores/auth'
import { useParkingStore } from '../stores/parking'
import { useSessionStore } from '../stores/session'
import Screens from './Screens.vue'

const zones: ApiZone[] = [
  {
    id: '1', name: 'Aditayathorn Building Car Park', capacity: 150, available: 20,
    observedAt: null, source: 'simulated', status: 'Available', updatedMinutesAgo: 0,
  },
  {
    id: '2', name: 'Faculty of Science (Physics) Open Lot', capacity: 90, available: 20,
    observedAt: null, source: 'simulated', status: 'Available', updatedMinutesAgo: 0,
  },
]

const activeSession: ParkingSession = {
  id: '5', zoneId: '2', zoneName: zones[1]!.name, spotId: 'B-12', section: 'B', status: 'active',
  startedAt: '2026-12-04T00:00:00.000Z', stoppedAt: null, feeBaht: null, completedAt: null,
  completion: null, paymentDeclaredAt: null,
}

function spot(id: string, status: ApiSpot['status'], heldByYou = false): ApiSpot {
  const [section, number] = id.split('-')
  return { id, section: section!, number: Number(number), status, observedAt: null, heldByYou }
}

let app: App | undefined
let root: HTMLElement | undefined

beforeEach(() => {
  sessionStorage.clear()
})

afterEach(() => {
  app?.unmount()
  root?.remove()
  app = undefined
  root = undefined
  vi.restoreAllMocks()
})

async function flushUpdates() {
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
  await nextTick()
}

async function setupScreen(
  path: string,
  session: ParkingSession | null,
  spots: ApiSpot[],
  options: {
    fresh?: boolean
    sessionLoaded?: boolean
    sessionLoad?: () => Promise<void>
    role?: 'driver' | 'operator'
  } = {},
) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const auth = useAuthStore()
  auth.currentUser = {
    id: '1',
    email: options.role === 'operator' ? 'operator@example.test' : 'driver@example.test',
    name: options.role === 'operator' ? 'Operator' : 'Driver',
    role: options.role ?? 'driver',
  }
  const parking = useParkingStore()
  parking.zones = options.fresh ? [] : zones
  parking.zonesLoaded = !options.fresh
  parking.selectedZoneId = options.fresh
    ? ''
    : spots[0]?.id.startsWith('L')
      ? '1'
      : path === '/spots'
        ? '2'
        : '1'
  parking.spotsZoneId = spots[0]?.id.startsWith('L') ? '1' : '2'
  parking.spots = spots
  vi.spyOn(parking, 'loadZones').mockImplementation(async () => {
    if (options.fresh) {
      parking.zones = zones
      parking.zonesLoaded = true
      parking.selectedZoneId = '1'
    }
    return true
  })
  vi.spyOn(parking, 'loadSpots').mockResolvedValue(true)
  const sessions = useSessionStore()
  sessions.session = session
  sessions.loaded = options.sessionLoaded ?? true
  vi.spyOn(sessions, 'load').mockImplementation(options.sessionLoad ?? (async () => {}))

  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['/zones', '/zones/:id', '/operator/update', '/operator/log', '/profile', '/spots', '/session', '/payment'].map((routePath) => ({
      path: routePath,
      component: Screens,
    })),
  })
  await router.push(path)
  await router.isReady()
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp(Screens)
  app.use(pinia)
  app.use(router)
  app.mount(root)
  await flushUpdates()
  return { screen: root, router, parking, sessions }
}

function buttonWithText(screen: HTMLElement, text: string) {
  const button = [...screen.querySelectorAll('button')]
    .find((candidate) => candidate.textContent?.trim() === text)
  if (!button) throw new Error(`Button not found: ${text}`)
  return button
}

function spotButton(screen: HTMLElement, label: string) {
  const button = screen.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  if (!button) throw new Error(`Spot button not found: ${label}`)
  return button
}

async function setupOperatorReport(currentStatus: ApiSpot['status']) {
  vi.spyOn(apiAdapter, 'spotReportPermissions').mockResolvedValue(['1', '2'])
  const result = await setupScreen(
    '/operator/update',
    null,
    [spot('A-01', currentStatus)],
    { role: 'operator' },
  )
  const building = result.screen.querySelector<HTMLSelectElement>('#operator-building')!
  building.value = '2'
  building.dispatchEvent(new Event('change', { bubbles: true }))
  await flushUpdates()
  result.screen.querySelector<HTMLSelectElement>('#operator-spot')!.value = '1'
  result.screen.querySelector<HTMLSelectElement>('#operator-spot')!
    .dispatchEvent(new Event('change', { bubbles: true }))
  await flushUpdates()
  return result
}

describe('parking map navigation', () => {
  it('shows parked cars out of capacity on the zone list and detail screen', async () => {
    const emptyParking = {
      ...zones[0]!,
      available: 150,
      parked: 0,
      status: 'Available' as const,
      staleSpots: 0,
      unknownSpots: 0,
    }
    const fullParking = {
      ...zones[1]!,
      available: 0,
      parked: 90,
      status: 'Full' as const,
      staleSpots: 0,
      unknownSpots: 0,
    }
    const { screen, router, parking } = await setupScreen('/zones', null, [])
    parking.zones = [emptyParking, fullParking]
    parking.zonesLoaded = true
    await nextTick()

    expect(screen.textContent).toContain('0 / 150')
    expect(screen.textContent).toContain('90 / 90')

    await router.push('/zones/2')
    await nextTick()
    expect(screen.textContent).toContain('90/90')
  })

  it('keeps last-known parked count visible for stale zone data', async () => {
    const { screen, parking } = await setupScreen('/zones', null, [])
    parking.zones = [{
      ...zones[1]!,
      available: 0,
      parked: 50,
      status: 'Stale',
      staleSpots: 90,
      unknownSpots: 0,
    }]
    parking.zonesLoaded = true
    await nextTick()

    expect(screen.textContent).toContain('50 / 90')
    expect(screen.textContent).toContain('Last known cars parked / total spaces')
    expect(screen.querySelector('.zone-card-count-stale')).not.toBeNull()
  })

  it('keeps spot selection disabled until the session check finishes', async () => {
    let finishSessionCheck!: () => void
    const pendingSessionCheck = new Promise<void>((resolve) => {
      finishSessionCheck = resolve
    })
    const { screen, parking, sessions } = await setupScreen(
      '/spots',
      null,
      [spot('L1-001', 'available')],
      { sessionLoaded: false, sessionLoad: () => pendingSessionCheck },
    )
    const available = spotButton(screen, 'L1-001: L1-001')

    expect(screen.textContent).toContain('Checking your parking session')
    expect(available.disabled).toBe(true)
    available.click()
    expect(parking.selectedSpot).toBe('')

    finishSessionCheck()
    sessions.session = activeSession
    sessions.loaded = true
    await flushUpdates()

    expect(available.disabled).toBe(true)
    expect(parking.selectedSpot).toBe('')
  })

  it('opens the reserved spot and restores its zone, section, and group after refresh', async () => {
    const first = await setupScreen('/zones', activeSession, [spot('B-12', 'in_session', true)])
    buttonWithText(first.screen, 'View my reserved spot').click()
    await flushUpdates()

    expect(first.parking.selectedZoneId).toBe('2')
    expect(first.screen.textContent).toContain('Spots 11-20 of 30')

    app?.unmount()
    root?.remove()
    const reloaded = await setupScreen('/spots', activeSession, [spot('B-12', 'in_session', true)], {
      fresh: true,
    })

    expect(reloaded.parking.selectedZoneId).toBe('2')
    expect(reloaded.screen.textContent).toContain(zones[1]!.name)
    expect(reloaded.screen.textContent).toContain('Spots 11-20 of 30')
    expect(spotButton(reloaded.screen, 'B-12: Reserved').disabled).toBe(true)
    expect(reloaded.parking.selectedSpot).toBe('')
    expect(reloaded.sessions.session).toEqual(activeSession)
  })

  it('opens the selected zone in view-only mode without changing the active session', async () => {
    const { screen, router, parking, sessions } = await setupScreen(
      '/zones',
      activeSession,
      [spot('L2-011', 'available')],
    )

    buttonWithText(screen, 'View selected parking map').click()
    await flushUpdates()

    expect(router.currentRoute.value.path).toBe('/spots')
    expect(parking.selectedZoneId).toBe('1')
    expect(screen.textContent).toContain(zones[0]!.name)
    expect(screen.textContent).toContain('View-only map')
    expect(sessions.session).toEqual(activeSession)
    expect(screen.textContent).toContain('Go to My Parking')

    buttonWithText(screen, 'L2').click()
    screen.querySelector<HTMLButtonElement>('[aria-label="Next group of parking spots"]')!.click()
    await flushUpdates()
    expect(screen.textContent).toContain('Spots 11-20 of 50')
    expect(spotButton(screen, 'L2-011: L2-011').disabled).toBe(true)

    app?.unmount()
    root?.remove()
    const reloaded = await setupScreen('/spots', activeSession, [spot('L2-011', 'available')], {
      fresh: true,
    })

    expect(reloaded.parking.selectedZoneId).toBe('1')
    expect(reloaded.screen.textContent).toContain('Spots 11-20 of 50')
    expect(reloaded.screen.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()).toBe('L2')
    expect(spotButton(reloaded.screen, 'L2-011: L2-011').disabled).toBe(true)
    expect(reloaded.sessions.session).toEqual(activeSession)
  })

  it('discards an invalid saved map location and falls back to a valid first page', async () => {
    sessionStorage.setItem(
      'parkly-spot-map-location',
      JSON.stringify({ zoneId: '2', section: 'B', page: 99 }),
    )
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { screen, parking } = await setupScreen('/spots', null, [], { fresh: true })

    expect(parking.selectedZoneId).toBe('1')
    expect(screen.textContent).toContain('Spots 1-10 of 50')
    expect(sessionStorage.getItem('parkly-spot-map-location')).toBeNull()
  })

  it('still allows a driver without a session to select an available spot', async () => {
    const { screen, parking } = await setupScreen('/spots', null, [spot('A-01', 'available')])
    const available = spotButton(screen, 'A-01: A-01')

    expect(available.disabled).toBe(false)
    available.click()
    await nextTick()

    expect(parking.selectedSpot).toBe('A-01')
    expect(buttonWithText(screen, 'Confirm Parking Spot').disabled).toBe(false)
  })

  it('keeps the payment shortcut available from the zones screen', async () => {
    const { screen, router } = await setupScreen(
      '/zones',
      { ...activeSession, status: 'payment_pending' },
      [],
    )

    buttonWithText(screen, 'Continue to payment').click()
    await flushUpdates()

    expect(router.currentRoute.value.path).toBe('/payment')
  })

  it('keeps a payment-pending map view-only and links back to payment', async () => {
    const pendingSession = { ...activeSession, status: 'payment_pending' as const }
    const { screen, router, sessions } = await setupScreen(
      '/zones',
      pendingSession,
      [spot('L1-001', 'available')],
    )

    buttonWithText(screen, 'View selected parking map').click()
    await flushUpdates()

    expect(spotButton(screen, 'L1-001: L1-001').disabled).toBe(true)
    expect(screen.textContent).toContain('Complete payment before choosing another spot.')
    expect(sessions.session).toEqual(pendingSession)
    buttonWithText(screen, 'Continue to payment').click()
    await flushUpdates()
    expect(router.currentRoute.value.path).toBe('/payment')
  })

  it('warns but allows selecting an unassigned building and shows the server rejection', async () => {
    vi.spyOn(apiAdapter, 'spotReportPermissions').mockResolvedValue(['2'])
    const { screen, parking, router } = await setupScreen(
      '/operator/update',
      null,
      [],
      { role: 'operator' },
    )
    const buildingSelect = screen.querySelector<HTMLSelectElement>('#operator-building')
    expect(buildingSelect?.value).toBe('2')

    buildingSelect!.value = '1'
    buildingSelect!.dispatchEvent(new Event('change', { bubbles: true }))
    await flushUpdates()

    expect(buildingSelect!.value).toBe('1')
    expect(parking.toast).toBe('You do not have permission to report for Aditayathorn Building Car Park.')
    expect(screen.textContent).toContain('You are not assigned to this building. The server will reject reports submitted for it.')

    screen.querySelector<HTMLSelectElement>('#operator-spot')!.value = '1'
    screen.querySelector<HTMLSelectElement>('#operator-spot')!
      .dispatchEvent(new Event('change', { bubbles: true }))
    await flushUpdates()
    const rejectedReport: OperatorSpotReport = {
      id: '2',
      zoneId: '1',
      sectionId: 'L1',
      spotNumber: 1,
      spotId: 'L1-001',
      available: true,
      observedAt: '2026-12-04T01:00:00.000Z',
      source: 'manual',
      verdict: 'Rejected',
      reasonCode: 'REJECTED_UNAUTHORISED',
      reason: 'Operator is not assigned to this building',
      createdAt: '2026-12-04T01:00:00.000Z',
      releasedSessionId: null,
    }
    const submit = vi.spyOn(parking, 'submitSpotReport').mockResolvedValue(rejectedReport)
    buttonWithText(screen, 'Submit spot report').click()
    await flushUpdates()

    expect(submit).toHaveBeenCalledWith({
      zoneId: '1',
      sectionId: 'L1',
      spotNumber: 1,
      available: true,
    })
    expect(router.currentRoute.value.path).toBe('/operator/log')
    expect(parking.toast).toBe('Rejected: Operator is not assigned to this building')
  })

  it('allows report form selection when the operator has no zone assignments', async () => {
    vi.spyOn(apiAdapter, 'spotReportPermissions').mockResolvedValue([])
    const { screen } = await setupScreen('/operator/update', null, [], { role: 'operator' })

    const buildingSelect = screen.querySelector<HTMLSelectElement>('#operator-building')
    expect(buildingSelect?.value).toBe('1')
    expect(screen.textContent).toContain('You are not assigned to this building.')
    expect(buttonWithText(screen, 'Submit spot report').disabled).toBe(true)

    buildingSelect!.value = '2'
    buildingSelect!.dispatchEvent(new Event('change', { bubbles: true }))
    await flushUpdates()

    expect(buildingSelect!.value).toBe('2')
    expect(screen.textContent).toContain('The server will reject reports submitted for it.')
  })

  it('asks before submitting the same occupied status for the same spot', async () => {
    const { screen, parking } = await setupOperatorReport('occupied')
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const submit = vi.spyOn(parking, 'submitSpotReport')

    screen.querySelector<HTMLInputElement>('input[name="operator-spot-status"][value="false"]')!.click()
    await nextTick()
    buttonWithText(screen, 'Submit spot report').click()
    await flushUpdates()

    expect(confirm).toHaveBeenCalledWith(
      'Faculty of Science (Physics) Open Lot · A-01 is already marked Occupied. Submit this report again?',
    )
    expect(submit).not.toHaveBeenCalled()
  })

  it('allows the operator to confirm and submit the same available status', async () => {
    const { screen, parking } = await setupOperatorReport('available')
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const report: OperatorSpotReport = {
      id: '1',
      zoneId: '2',
      sectionId: 'A',
      spotNumber: 1,
      spotId: 'A-01',
      available: true,
      observedAt: '2026-12-04T01:00:00.000Z',
      source: 'manual',
      verdict: 'Accepted',
      reasonCode: 'ACCEPTED',
      reason: 'Spot report accepted',
      createdAt: '2026-12-04T01:00:00.000Z',
      releasedSessionId: null,
    }
    const submit = vi.spyOn(parking, 'submitSpotReport').mockResolvedValue(report)

    buttonWithText(screen, 'Submit spot report').click()
    await flushUpdates()

    expect(confirm).toHaveBeenCalledWith(
      'Faculty of Science (Physics) Open Lot · A-01 is already marked Available. Submit this report again?',
    )
    expect(submit).toHaveBeenCalledWith({
      zoneId: '2',
      sectionId: 'A',
      spotNumber: 1,
      available: true,
    })
  })

  it('does not warn when the current spot has a different status', async () => {
    const { screen, parking } = await setupOperatorReport('occupied')
    vi.spyOn(window, 'confirm')
    const report: OperatorSpotReport = {
      id: '1',
      zoneId: '2',
      sectionId: 'A',
      spotNumber: 1,
      spotId: 'A-01',
      available: true,
      observedAt: '2026-12-04T01:00:00.000Z',
      source: 'manual',
      verdict: 'Accepted',
      reasonCode: 'ACCEPTED',
      reason: 'Spot report accepted',
      createdAt: '2026-12-04T01:00:00.000Z',
      releasedSessionId: null,
    }
    const submit = vi.spyOn(parking, 'submitSpotReport').mockResolvedValue(report)

    buttonWithText(screen, 'Submit spot report').click()
    await flushUpdates()

    expect(window.confirm).not.toHaveBeenCalled()
    expect(submit).toHaveBeenCalledWith({
      zoneId: '2',
      sectionId: 'A',
      spotNumber: 1,
      available: true,
    })
  })
})
