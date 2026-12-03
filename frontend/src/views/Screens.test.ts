// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia'
import { createApp, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { ApiSpot, ApiZone, ParkingSession } from '../api/types'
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

async function setupScreen(path: string, session: ParkingSession | null, spots: ApiSpot[]) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const auth = useAuthStore()
  auth.currentUser = { id: '1', email: 'driver@example.test', name: 'Driver', role: 'driver' }
  const parking = useParkingStore()
  parking.zones = zones
  parking.zonesLoaded = true
  parking.selectedZoneId = path === '/spots' ? '2' : '1'
  parking.spotsZoneId = '2'
  parking.spots = spots
  vi.spyOn(parking, 'loadZones').mockResolvedValue(true)
  vi.spyOn(parking, 'loadSpots').mockResolvedValue(true)
  const sessions = useSessionStore()
  sessions.session = session
  sessions.loaded = true
  vi.spyOn(sessions, 'load').mockResolvedValue()

  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['/zones', '/zones/:id', '/profile', '/spots', '/session', '/payment'].map((routePath) => ({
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
  return { screen: root, router, parking }
}

function buttonWithText(screen: HTMLElement, text: string) {
  const button = [...screen.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === text)
  if (!button) throw new Error(`Button not found: ${text}`)
  return button
}

function spotButton(screen: HTMLElement, label: string) {
  const button = screen.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  if (!button) throw new Error(`Spot button not found: ${label}`)
  return button
}

describe('reservation screens', () => {
  it('opens another selected zone in view-only mode without changing the session', async () => {
    const { screen, router, parking } = await setupScreen('/zones', activeSession, [
      spot('L1-001', 'available'),
    ])
    parking.spotsZoneId = '1'

    buttonWithText(screen, 'View selected parking map').click()
    await flushUpdates()

    expect(router.currentRoute.value.path).toBe('/spots')
    expect(parking.selectedZoneId).toBe('1')
    expect(screen.textContent).toContain(zones[0]!.name)
    expect(screen.textContent).toContain('Spots 1-10 of 50')
    expect(screen.textContent).toContain('View-only map')
    const available = spotButton(screen, 'L1-001: L1-001')
    expect(available.disabled).toBe(true)
    available.click()
    expect(parking.selectedSpot).toBe('')
    expect(useSessionStore().session).toEqual(activeSession)
    expect(screen.textContent).not.toContain('Confirm Parking Spot')
  })

  it('opens the reserved spot on the correct page and prevents another selection', async () => {
    const { screen, router, parking } = await setupScreen('/zones', activeSession, [
      spot('B-11', 'available'),
      spot('B-12', 'in_session', true),
      spot('B-13', 'in_session'),
    ])

    buttonWithText(screen, 'View my reserved spot').click()
    await flushUpdates()

    expect(router.currentRoute.value.path).toBe('/spots')
    expect(parking.selectedZoneId).toBe('2')
    expect(screen.textContent).toContain('Spots 11-20 of 30')
    expect(spotButton(screen, 'B-12: Reserved').disabled).toBe(true)
    expect(spotButton(screen, 'B-13: Occupied').disabled).toBe(true)
    const available = spotButton(screen, 'B-11: B-11')
    expect(available.disabled).toBe(true)
    available.click()
    expect(parking.selectedSpot).toBe('')
    expect(screen.textContent).not.toContain('Confirm Parking Spot')

    buttonWithText(screen, 'Go to My Parking').click()
    await flushUpdates()
    expect(router.currentRoute.value.path).toBe('/session')
  })

  it('opens payment rather than the spot map when payment is pending', async () => {
    const { screen, router } = await setupScreen(
      '/zones', { ...activeSession, status: 'payment_pending' }, [],
    )

    buttonWithText(screen, 'Continue to payment').click()
    await flushUpdates()

    expect(router.currentRoute.value.path).toBe('/payment')
  })

  it('allows viewing another map with payment pending and links back to payment', async () => {
    const { screen, router, parking } = await setupScreen(
      '/zones', { ...activeSession, status: 'payment_pending' }, [spot('L1-001', 'available')],
    )
    parking.spotsZoneId = '1'

    buttonWithText(screen, 'View selected parking map').click()
    await flushUpdates()

    expect(router.currentRoute.value.path).toBe('/spots')
    expect(spotButton(screen, 'L1-001: L1-001').disabled).toBe(true)
    expect(screen.textContent).toContain('complete payment before choosing another.')
    buttonWithText(screen, 'Continue to payment').click()
    await flushUpdates()
    expect(router.currentRoute.value.path).toBe('/payment')
  })

  it('still lets a driver without a session select an available spot', async () => {
    const { screen, parking } = await setupScreen('/spots', null, [spot('A-01', 'available')])
    const available = spotButton(screen, 'A-01: A-01')
    expect(available.disabled).toBe(false)

    available.click()
    await nextTick()

    expect(parking.selectedSpot).toBe('A-01')
    expect(buttonWithText(screen, 'Confirm Parking Spot').disabled).toBe(false)
  })
})
