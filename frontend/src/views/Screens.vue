<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BaseButton from '../components/BaseButton.vue'
import FieldInput from '../components/FieldInput.vue'
import StatusBadge from '../components/StatusBadge.vue'
import UiCard from '../components/UiCard.vue'
import UiTabs from '../components/UiTabs.vue'
import type { ApiZone } from '../api/types'
import { apiErrorFrom } from '../api/client'
import { useAuthStore } from '../stores/auth'
import { useParkingStore } from '../stores/parking'
import { useSessionStore } from '../stores/session'
import { apiAdapter } from '../services/apiAdapter'
import { displayParked } from '../services/freshness'
import { elapsedSeconds, formatDuration } from '../services/sessions'
import {
  getPillarNumber,
  getPillarNumberForSpotId,
  getParkingBuildingType,
  getPillarNumbersForPage,
  getSpotNumberDigits,
  formatSpotCode,
  getSpotPageCount,
  getSpotPageForId,
  getSpotSections,
  getSpots,
  getSpotsOnPage,
  SPOTS_PER_SIDE,
  type ParkingSpot,
} from '../services/spotLayout'

const route = useRoute()
const router = useRouter()
const store = useParkingStore()
const authStore = useAuthStore()
const sessionStore = useSessionStore()
const screen = computed(() => route.path)
const isLogin = computed(() => screen.value === '/login')
const isSignup = computed(() => screen.value === '/signup')
const isZones = computed(() => screen.value === '/zones')
const isZoneDetail = computed(() => screen.value.startsWith('/zones/') && !isZones.value)
const isSpots = computed(() => screen.value === '/spots')
const isSession = computed(() => screen.value === '/session')
const isPayment = computed(() => screen.value === '/payment')
const isSuccess = computed(() => screen.value === '/success')
const isProfile = computed(() => screen.value === '/profile')
const isOperatorUpdate = computed(() => screen.value === '/operator/update')
const isOperatorLog = computed(() => screen.value === '/operator/log')
const isDriver = computed(() => authStore.sessionRole === 'driver')
const parkingMapReadOnly = computed(() => isDriver.value && (!sessionStore.loaded || sessionStore.session !== null))
const zoneHeader = computed(() => isZones.value)
const headerBackRoute = computed(() => {
  if (isSignup.value) return '/login'
  if (isOperatorUpdate.value) return '/operator/log'
  if (isOperatorLog.value) return '/operator/update'
  if (isZoneDetail.value || isSpots.value || isSession.value || isPayment.value || isProfile.value) return '/zones'
  return null
})

const email = ref('')
const password = ref('')
const loginError = ref('')
const loginFieldErrors = ref<Record<string, string>>({})
const signupName = ref('')
const signupEmail = ref('')
const signupPassword = ref('')
const signupPlate = ref('')
const signupCarModel = ref('')
const signupError = ref('')
const signupFieldErrors = ref<Record<string, string>>({})
const reportFieldErrors = ref<Record<string, string>>({})
const profileFieldErrors = ref<Record<string, string>>({})
const confirmingSpot = ref(false)
const sessionBusy = ref(false)
const submittingReport = ref(false)
const floor = ref('L1')
const spotPage = ref(0)
const activeLogFilter = ref('All')
const profileName = ref(authStore.currentUser?.name ?? '')
const profileEmail = ref(authStore.currentUser?.email ?? '')
const profilePlate = ref(authStore.currentUser?.licensePlate ?? '')
const profileCar = ref(authStore.currentUser?.carModel ?? '')
const operatorZoneId = ref('')
const operatorAuthorizedZoneIds = ref<string[] | null>(null)
const operatorPermissionsLoading = ref(false)
const operatorPermissionsError = ref('')
const operatorSectionId = ref('')
const operatorSpotNumber = ref('')
const operatorSpotAvailable = ref(true)
const operatorNote = ref('')
// Empty means "the moment the operator presses Submit" (stamped by the server). A value is an explicit earlier time.
const observedAtOverride = ref('')
const currentTime = ref(Date.now())
const paymentQrLoaded = ref(true)
const paymentQrUrl = '/payment-qr.png'

const EMPTY_ZONE: ApiZone = {
  id: '',
  name: '',
  capacity: 0,
  available: 0,
  observedAt: null,
  source: 'unknown',
  status: 'Unknown',
  updatedMinutesAgo: null,
}

const routeZone = computed<ApiZone>(() => {
  const id = typeof route.params.id === 'string' ? route.params.id : store.selectedZoneId
  return store.zones.find((zone) => zone.id === id) ?? EMPTY_ZONE
})
const hasRouteZone = computed(() => routeZone.value.id !== '')
// Suggest another zone only when its data is fresh and shows free spaces (the database status says Available).
const alternativeZone = computed(() =>
  store.zones.find((zone) => zone.id !== routeZone.value.id && zone.status === 'Available' && zone.available > 0) ?? null,
)
const operatorZone = computed<ApiZone>(() => store.zones.find((zone) => zone.id === operatorZoneId.value) ?? EMPTY_ZONE)
const operatorZones = computed(() => store.zones.filter((zone) =>
  getParkingBuildingType(zone.id, zone.name) !== null,
))
const operatorSections = computed(() => getSpotSections(
  operatorZone.value.id,
  operatorZone.value.name,
  operatorZone.value.capacity,
))
const operatorSection = computed(() =>
  operatorSections.value.find((section) => section.id === operatorSectionId.value) ?? operatorSections.value[0],
)
const operatorSpots = computed(() => operatorSection.value ? getSpots(operatorSection.value) : [])
const shownSession = computed(() => sessionStore.session ?? (isSuccess.value ? sessionStore.receipt : null))
const sessionSeconds = computed(() => shownSession.value ? elapsedSeconds(shownSession.value, currentTime.value) : 0)
const formattedSession = computed(() => formatDuration(sessionSeconds.value))
const paymentAmount = computed(() => shownSession.value?.feeBaht ?? null)
const selectedZone = computed(() => store.selectedZone ?? EMPTY_ZONE)
const spotSections = computed(() => getSpotSections(
  selectedZone.value.id,
  selectedZone.value.name,
  selectedZone.value.capacity,
))
const activeSpotSection = computed(() =>
  spotSections.value.find((section) => section.id === floor.value) ?? spotSections.value[0]!,
)
const spotPageCount = computed(() => getSpotPageCount(activeSpotSection.value))
const spotNumberDigits = computed(() => getSpotNumberDigits(activeSpotSection.value.id))
const spotsOnPage = computed(() => getSpotsOnPage(activeSpotSection.value, spotPage.value))
const leftSpots = computed(() => spotsOnPage.value.slice(0, SPOTS_PER_SIDE))
const rightSpots = computed(() => spotsOnPage.value.slice(SPOTS_PER_SIDE, SPOTS_PER_SIDE * 2))
const pillarNumbers = computed(() => getPillarNumbersForPage(spotPage.value))
const spotPageRange = computed(() => {
  const start = spotPage.value * 10 + 1
  const end = Math.min((spotPage.value + 1) * 10, activeSpotSection.value.spotCount)
  return `${start}-${end}`
})
const availableInSection = computed(() =>
  getSpots(activeSpotSection.value).filter((spot) => isSpotAvailable(spot)).length,
)
const sessionZoneName = computed(() => shownSession.value?.zoneName ?? selectedZone.value.name)
const sessionSpot = computed(() => shownSession.value?.spotId ?? '')
const sessionFloor = computed(() => shownSession.value?.section ?? floor.value)
const sessionPillar = computed(() => getPillarNumberForSpotId(sessionSpot.value))
const sessionPillarDigits = computed(() => getSpotNumberDigits(sessionFloor.value))
const selectedSpotOnPage = computed(() => spotsOnPage.value.find((spot) => spot.id === store.selectedSpot))
const selectedPillar = computed(() =>
  selectedSpotOnPage.value ? getPillarNumber(selectedSpotOnPage.value.index) : null,
)
const showSimulationBadge = computed(() => {
  const sources = store.zones.map((zone) => zone.source.toLowerCase())
  if (routeZone.value.id) sources.push(routeZone.value.source.toLowerCase())
  if (operatorZone.value.id) sources.push(operatorZone.value.source.toLowerCase())
  return isSpots.value || isOperatorUpdate.value
    || sources.some((sourceValue) => sourceValue === 'manual' || sourceValue === 'simulated')
})
const POLL_MS = 10_000
const SPOT_MAP_LOCATION_KEY = 'parkly-spot-map-location'
let pollTimer: number | undefined
let pollingDelay = POLL_MS
let clockTimer: number | undefined
let isUnmounted = false
let restoreSpotLocationOnLoad = isSpots.value
let operatorPermissionsRequest: Promise<boolean> | null = null

function saveSpotMapLocation(): void {
  if (!store.selectedZoneId) return
  sessionStorage.setItem(SPOT_MAP_LOCATION_KEY, JSON.stringify({
    zoneId: store.selectedZoneId,
    section: floor.value,
    page: spotPage.value,
  }))
}

function restoreSpotMapLocation(): boolean {
  const saved = sessionStorage.getItem(SPOT_MAP_LOCATION_KEY)
  if (!saved) return false

  let location: unknown
  try {
    location = JSON.parse(saved)
  } catch (error: unknown) {
    if (!(error instanceof SyntaxError)) throw error
    console.warn('Invalid saved parking map location', error)
    sessionStorage.removeItem(SPOT_MAP_LOCATION_KEY)
    return false
  }
  if (typeof location !== 'object' || location === null
    || !('zoneId' in location) || typeof location.zoneId !== 'string'
    || !('section' in location) || typeof location.section !== 'string'
    || !('page' in location) || typeof location.page !== 'number'
    || !Number.isInteger(location.page) || location.page < 0) {
    console.warn('Invalid saved parking map location')
    sessionStorage.removeItem(SPOT_MAP_LOCATION_KEY)
    return false
  }

  const zone = store.zones.find((candidate) => candidate.id === location.zoneId)
  const section = zone && getSpotSections(zone.id, zone.name, zone.capacity)
    .find((candidate) => candidate.id === location.section)
  if (!zone || !section || location.page >= getSpotPageCount(section)) {
    console.warn('Saved parking map location is no longer available')
    sessionStorage.removeItem(SPOT_MAP_LOCATION_KEY)
    return false
  }

  store.chooseZone(zone.id)
  floor.value = section.id
  store.selectedFloor = section.id
  spotPage.value = location.page
  return true
}

function clearPoll(): void {
  if (pollTimer !== undefined) window.clearTimeout(pollTimer)
  pollTimer = undefined
}

function isDocumentHidden(): boolean {
  return document.visibilityState === 'hidden'
}

async function loadSession(): Promise<boolean> {
  try {
    await sessionStore.load()
    return true
  } catch {
    return false
  }
}

function loadOperatorPermissions(): Promise<boolean> {
  if (operatorPermissionsRequest) return operatorPermissionsRequest
  operatorPermissionsLoading.value = true
  operatorPermissionsError.value = ''
  operatorPermissionsRequest = (async () => {
    try {
      const zoneIds = await apiAdapter.spotReportPermissions()
      const hadLoadedPermissions = operatorAuthorizedZoneIds.value !== null
      operatorAuthorizedZoneIds.value = zoneIds
      const firstAuthorizedZone = operatorZones.value.find((zone) => zoneIds.includes(zone.id))
      const selectedZoneIsAuthorized = zoneIds.includes(operatorZoneId.value)
      const currentZone = operatorZones.value.find((zone) => zone.id === operatorZoneId.value)
      const nextZoneId = selectedZoneIsAuthorized
        ? operatorZoneId.value
        : hadLoadedPermissions
          ? currentZone?.id ?? firstAuthorizedZone?.id ?? operatorZones.value[0]?.id ?? ''
          : firstAuthorizedZone?.id ?? currentZone?.id ?? operatorZones.value[0]?.id ?? ''
      operatorZoneId.value = nextZoneId
      return true
    } catch (error: unknown) {
      operatorAuthorizedZoneIds.value = null
      operatorPermissionsError.value = apiErrorFrom(error).message
      return false
    } finally {
      operatorPermissionsLoading.value = false
      operatorPermissionsRequest = null
    }
  })()
  return operatorPermissionsRequest
}

// Session and payment screens must match the server state (a reload, another tab or an operator may change it).
async function syncSessionRoute(): Promise<void> {
  if (!sessionStore.loaded) return
  const current = sessionStore.session
  if (isSession.value || isPayment.value) {
    if (!current) await router.replace('/zones')
    else if (isSession.value && current.status === 'payment_pending') await router.replace('/payment')
    else if (isPayment.value && current.status === 'active') await router.replace('/session')
  }
  if (isSuccess.value && !sessionStore.receipt) await router.replace('/zones')
}

// Polls only the data the visible screen needs, every 10 s; stops while the tab is hidden.
async function pollCurrentScreen(): Promise<void> {
  if (isDocumentHidden() || isUnmounted) return
  let succeeded = true
  if (isZones.value) {
    const [zonesOk, sessionOk] = await Promise.all([store.loadZones(), loadSession()])
    succeeded = zonesOk && sessionOk
  } else if (isZoneDetail.value && typeof route.params.id === 'string') {
    succeeded = await store.loadZone(route.params.id)
  } else if (isSpots.value) {
    if (!store.zonesLoaded) await store.loadZones()
    if (restoreSpotLocationOnLoad && store.zonesLoaded && isSpots.value) {
      if (!restoreSpotMapLocation()) {
        const firstSection = getSpotSections(
          selectedZone.value.id,
          selectedZone.value.name,
          selectedZone.value.capacity,
        )[0]
        if (firstSection) {
          floor.value = firstSection.id
          store.selectedFloor = firstSection.id
          spotPage.value = 0
        }
      }
      restoreSpotLocationOnLoad = false
    }
    const [spotsOk, sessionOk] = await Promise.all([store.loadSpots(store.selectedZoneId), loadSession()])
    succeeded = spotsOk && sessionOk
  } else if (isSession.value || isPayment.value) {
    succeeded = await loadSession()
    await syncSessionRoute()
  } else if (isOperatorLog.value) {
    const [zonesOk, reportsOk] = await Promise.all([store.loadZones(), store.loadReports()])
    succeeded = zonesOk && reportsOk
  } else if (isOperatorUpdate.value) {
    const zonesOk = await store.loadZones()
    const permissionsOk = await loadOperatorPermissions()
    succeeded = zonesOk && permissionsOk
  }
  pollingDelay = succeeded ? POLL_MS : Math.min(pollingDelay * 2, 60_000)
  clearPoll()
  if (!isUnmounted && !isDocumentHidden()) {
    pollTimer = window.setTimeout(() => { void pollCurrentScreen() }, pollingDelay)
  }
}

function handleVisibilityChange(): void {
  clearPoll()
  if (!isDocumentHidden()) {
    pollingDelay = POLL_MS
    void pollCurrentScreen()
  }
}

// Refresh at once instead of waiting for the next 10 s poll: when the window regains focus, and (mock
// mode) when another tab changes the browser-stored demo data, e.g. an operator report or a payment.
function refreshNow(): void {
  handleVisibilityChange()
}

function handleStorage(event: StorageEvent): void {
  if (event.key?.startsWith('parkly-mock-')) refreshNow()
}

async function go(path: string) {
  await new Promise((resolve) => window.setTimeout(resolve, 300))
  await router.push(path)
}

async function login() {
  loginError.value = ''
  loginFieldErrors.value = {}
  try {
    await authStore.login(email.value, password.value)
    sessionStore.clear()
    await go(authStore.sessionRole === 'operator' ? '/operator/update' : '/zones')
  } catch (error: unknown) {
    const apiError = apiErrorFrom(error)
    loginFieldErrors.value = apiError.fields ?? {}
    loginError.value = authStore.error || apiError.message
    return
  }
}

async function signup() {
  signupError.value = ''
  signupFieldErrors.value = {}
  if (!signupName.value.trim() || !signupEmail.value.trim() || !signupPassword.value) {
    signupError.value = 'Complete all required fields'
    return
  }
  try {
    await authStore.signup({
      email: signupEmail.value.trim(),
      password: signupPassword.value,
      name: signupName.value.trim(),
      licensePlate: signupPlate.value.trim(),
      carModel: signupCarModel.value.trim(),
    })
    sessionStore.clear()
    await go('/zones')
  } catch (error: unknown) {
    const apiError = apiErrorFrom(error)
    signupFieldErrors.value = apiError.fields ?? {}
    signupError.value = apiError.fields?.email ?? authStore.error ?? apiError.message
  }
}

function openZone(zone: ApiZone) {
  store.chooseZone(zone.id)
  void router.push(`/zones/${zone.id}`)
}

function selectZone(zoneId: string) {
  store.chooseZone(zoneId)
}

function openSpotMap() {
  const firstSection = getSpotSections(
    selectedZone.value.id,
    selectedZone.value.name,
    selectedZone.value.capacity,
  )[0]
  if (firstSection) changeFloor(firstSection.id)
  store.selectedSpot = ''
  saveSpotMapLocation()
  void router.push('/spots')
}

function openMySpot() {
  const current = sessionStore.session
  if (!current) return
  if (current.status === 'payment_pending') {
    void router.push('/payment')
    return
  }

  store.chooseZone(current.zoneId)
  const zone = store.zones.find((candidate) => candidate.id === current.zoneId)
  const section = zone && getSpotSections(zone.id, zone.name, zone.capacity)
    .find((candidate) => candidate.id === current.section)
  const mapSection = section ?? (zone
    ? getSpotSections(zone.id, zone.name, zone.capacity)[0]
    : undefined)
  if (mapSection) {
    floor.value = mapSection.id
    store.selectedFloor = mapSection.id
    spotPage.value = section ? getSpotPageForId(section, current.spotId) : 0
  }
  store.selectedSpot = ''
  saveSpotMapLocation()
  void router.push('/spots')
}

function viewCurrentSession() {
  void router.push(sessionStore.session?.status === 'payment_pending' ? '/payment' : '/session')
}

function navigateBack() {
  if (headerBackRoute.value) void router.push(headerBackRoute.value)
}

async function confirmSpot() {
  if (!store.selectedSpot || confirmingSpot.value || parkingMapReadOnly.value) return
  confirmingSpot.value = true
  try {
    // The backend re-checks availability and both "one unfinished session" rules atomically.
    await sessionStore.start(store.selectedZoneId, store.selectedSpot)
    store.selectedSpot = ''
    await router.replace('/session')
  } catch (error: unknown) {
    const apiError = apiErrorFrom(error)
    store.showToast(apiError.message)
    if (apiError.code === 'SESSION_EXISTS') {
      await loadSession()
      await router.replace(sessionStore.session?.status === 'payment_pending' ? '/payment' : '/session')
    } else {
      store.selectedSpot = ''
      await store.loadSpots(store.selectedZoneId)
    }
  } finally {
    confirmingSpot.value = false
  }
}

async function stopSession() {
  if (!window.confirm('Stop this parking session and continue to payment?')) return
  sessionBusy.value = true
  try {
    await sessionStore.stop()
    await router.replace('/payment')
  } catch (error: unknown) {
    store.showToast(apiErrorFrom(error).message)
    await loadSession()
    await syncSessionRoute()
  } finally {
    sessionBusy.value = false
  }
}

async function paymentSuccess() {
  sessionBusy.value = true
  try {
    await sessionStore.confirmPayment()
    await go('/success')
  } catch (error: unknown) {
    store.showToast(apiErrorFrom(error).message)
    await loadSession()
    await syncSessionRoute()
  } finally {
    sessionBusy.value = false
  }
}

function backHome() {
  store.selectedSpot = ''
  sessionStore.receipt = null
  void router.push('/zones')
}

async function saveProfile() {
  profileFieldErrors.value = {}
  if (!profileName.value.trim()) {
    profileFieldErrors.value = { name: 'Name is required' }
    return
  }
  try {
    await authStore.updateProfile({
      name: profileName.value.trim(),
      licensePlate: profilePlate.value.trim(),
      carModel: profileCar.value.trim(),
    })
    store.showToast('Profile saved')
  } catch (error: unknown) {
    const apiError = apiErrorFrom(error)
    profileFieldErrors.value = apiError.fields ?? {}
    store.showToast(apiError.status === 403 ? 'No access' : apiError.message)
  }
}

async function logout() {
  try {
    await authStore.logout()
  } catch (error: unknown) {
    store.showToast(apiErrorFrom(error).message)
  } finally {
    sessionStore.clear()
    await router.replace('/login')
  }
}

async function operatorSubmit() {
  reportFieldErrors.value = {}
  if (operatorAuthorizedZoneIds.value === null) {
    store.showToast('Could not verify your building permissions. Retry before submitting.')
    return
  }
  const spotNumber = Number(operatorSpotNumber.value)
  const zoneId = operatorZoneId.value
  const section = operatorSection.value
  const available = operatorSpotAvailable.value
  const zoneName = operatorZone.value.name
  const note = operatorNote.value.trim()
  if (!zoneId || !section || !Number.isInteger(spotNumber) || spotNumber < 1) {
    store.showToast('Select a building, zone and parking spot')
    return
  }
  let observedAt: string | undefined
  if (observedAtOverride.value) {
    const observedDate = new Date(observedAtOverride.value)
    if (Number.isNaN(observedDate.getTime())) {
      store.showToast('Enter a valid observation time')
      return
    }
    observedAt = observedDate.toISOString()
  }
  try {
    submittingReport.value = true
    const inventoryLoaded = await store.loadSpots(zoneId)
    if (!inventoryLoaded) {
      if (!window.confirm(`Could not verify the current status of spot ${section.label} ${spotNumber}. Submit the report anyway?`)) {
        return
      }
    } else {
      const currentSpot = store.spotsZoneId === zoneId
        ? store.spots.find((spot) => spot.section === section.id && spot.number === spotNumber)
        : undefined
      const sameStatus = currentSpot && (
        available
          ? currentSpot.status === 'available'
          : currentSpot.status === 'occupied' || currentSpot.status === 'in_session'
      )
      if (sameStatus) {
        const state = available ? 'Available' : 'Occupied'
        const spotId = formatSpotCode(section.id, spotNumber)
        if (!window.confirm(`${zoneName} · ${spotId} is already marked ${state}. Submit this report again?`)) {
          return
        }
      }
    }
    const report = await store.submitSpotReport({
      zoneId,
      sectionId: section.id,
      spotNumber,
      available,
      ...(observedAt ? { observedAt } : {}),
      ...(note ? { note } : {}),
    })
    const state = report.available ? 'Available' : 'Occupied'
    store.showToast(report.verdict === 'Accepted'
      ? `Saved ${report.spotId} as ${state}${report.releasedSessionId ? ' · parking session closed' : ''}`
      : `Rejected: ${report.reason}`)
    observedAtOverride.value = ''
    operatorNote.value = ''
    await router.push('/operator/log')
  } catch (error: unknown) {
    const apiError = apiErrorFrom(error)
    if (apiError.status === 403) store.showToast('No access')
    else if (apiError.status >= 500) store.showToast('Server is temporarily unavailable. Please try again.')
    else {
      reportFieldErrors.value = apiError.fields ?? {}
      store.showToast(apiError.message)
    }
  } finally {
    submittingReport.value = false
  }
}

function reportTime(value: string): string {
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString()
}

function zoneName(zoneId: string): string {
  return store.zones.find((zone) => zone.id === zoneId)?.name ?? 'Parking building'
}

function selectSpot(spot: ParkingSpot) {
  if (!parkingMapReadOnly.value && isSpotAvailable(spot) && store.selectedZone) store.selectedSpot = spot.id
}

// Only a fresh "available" spot that nobody holds can be chosen; stale/unknown/reserved/occupied cannot.
function isSpotAvailable(spot: ParkingSpot): boolean {
  return store.spotFor(spot.id)?.status === 'available'
}

function spotClass(spot: ParkingSpot): Record<string, boolean> {
  const status = store.spotFor(spot.id)?.status ?? 'unknown'
  const selected = store.selectedSpot === spot.id
  return {
    selected,
    available: status === 'available' && !selected,
    occupied: status === 'occupied' || (status === 'in_session' && !store.spotFor(spot.id)?.heldByYou),
    held: status === 'in_session' && store.spotFor(spot.id)?.heldByYou === true,
    'not-known': status === 'stale' || status === 'unknown',
  }
}

function spotLabel(spot: ParkingSpot): string {
  if (store.selectedSpot === spot.id) return 'Selected'
  const info = store.spotFor(spot.id)
  switch (info?.status) {
    case 'available': return spot.label
    case 'occupied': return 'Occupied'
    case 'in_session': return info.heldByYou ? 'Reserved' : 'Occupied'
    case 'stale': return 'Old data'
    default: return 'Unknown'
  }
}

function changeFloor(value: string) {
  floor.value = value
  spotPage.value = 0
  store.selectedFloor = value
  store.selectedSpot = ''
  if (isSpots.value && !restoreSpotLocationOnLoad) saveSpotMapLocation()
}

function changeSpotPage(direction: -1 | 1) {
  const nextPage = spotPage.value + direction
  if (nextPage < 0 || nextPage >= spotPageCount.value) return
  spotPage.value = nextPage
  store.selectedSpot = ''
  if (!restoreSpotLocationOnLoad) saveSpotMapLocation()
}

onMounted(() => {
  document.addEventListener('visibilitychange', handleVisibilityChange)
  window.addEventListener('focus', refreshNow)
  window.addEventListener('storage', handleStorage)
  clockTimer = window.setInterval(() => { currentTime.value = Date.now() }, 1000)
})

watch(
  () => route.path,
  () => {
    clearPoll()
    if (isSpots.value && !spotSections.value.some((section) => section.id === floor.value)) {
      const firstSection = spotSections.value[0]
      if (firstSection) changeFloor(firstSection.id)
    }
    if (isZones.value || isZoneDetail.value || isSpots.value || isSession.value || isPayment.value
      || isOperatorLog.value || isOperatorUpdate.value) {
      pollingDelay = POLL_MS
      void pollCurrentScreen()
    }
    if (isSuccess.value) void syncSessionRoute()
    if (!isProfile.value || !authStore.currentUser) return
    profileName.value = authStore.currentUser.name
    profileEmail.value = authStore.currentUser.email
    profilePlate.value = authStore.currentUser.licensePlate ?? ''
    profileCar.value = authStore.currentUser.carModel ?? ''
  },
  { immediate: true },
)

// The spot map follows the zone chosen on the zones screen.
watch(() => store.selectedZoneId, (zoneId) => {
  if (!isSpots.value || restoreSpotLocationOnLoad || !zoneId) return
  floor.value = getSpotSections(selectedZone.value.id, selectedZone.value.name, selectedZone.value.capacity)[0]?.id ?? 'L1'
  spotPage.value = 0
  void store.loadSpots(zoneId)
}, { flush: 'sync' })

// An operator reported the spot Available after the car left: the session is over; return to the home state.
watch(() => sessionStore.endedElsewhere, (ended) => {
  if (!ended) return
  sessionStore.acknowledgeEnded()
  store.showToast('An operator confirmed your car has left. Your parking session is closed.')
  void router.replace('/zones')
})

watch(
  () => store.zones,
  (zones) => {
    const supportedZones = zones.filter((zone) => getParkingBuildingType(zone.id, zone.name) !== null)
    if ((!operatorZoneId.value || !supportedZones.some((zone) => zone.id === operatorZoneId.value)) && supportedZones.length > 0) {
      operatorZoneId.value = supportedZones[0]!.id
    }
  },
  { immediate: true },
)

watch(operatorZoneId, (zoneId) => {
  if (!zoneId) {
    operatorSectionId.value = ''
    operatorSpotNumber.value = ''
    return
  }
  if (operatorAuthorizedZoneIds.value && !operatorAuthorizedZoneIds.value.includes(zoneId)) {
    const attemptedZone = operatorZones.value.find((candidate) => candidate.id === zoneId)
    store.showToast(`You do not have permission to report for ${attemptedZone?.name ?? 'this building'}.`)
  }
  const zone = operatorZones.value.find((candidate) => candidate.id === zoneId)
  const sections = zone ? getSpotSections(zone.id, zone.name, zone.capacity) : []
  operatorSectionId.value = sections[0]?.id ?? ''
  operatorSpotNumber.value = ''
})

watch(operatorSectionId, () => {
  operatorSpotNumber.value = ''
})

watch(activeLogFilter, async (filter) => {
  store.reportsStatusFilter = filter === 'All' ? '' : filter.toLowerCase()
  store.reportsPage = 1
  await store.loadReports()
})
onBeforeUnmount(() => {
  isUnmounted = true
  clearPoll()
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  window.removeEventListener('focus', refreshNow)
  window.removeEventListener('storage', handleStorage)
  if (clockTimer !== undefined) window.clearInterval(clockTimer)
})
</script>

<template>
  <main class="screen">
    <header class="screen-header">
      <div class="header-left">
        <button
          v-if="headerBackRoute"
          type="button"
          class="icon-link"
          :aria-label="isOperatorUpdate ? 'Go to report log' : 'Go back'"
          @click="navigateBack"
        >
          ‹
        </button>
        <h1 v-if="zoneHeader" class="page-title">Choose your parking spot</h1>
        <div v-else>
          <div class="brand">MAHIDOL PARKING</div>
          <div class="brand-sub">PARKING, SIMPLIFIED</div>
        </div>
      </div>
      <div class="header-right">
        <span v-if="showSimulationBadge" class="simulation">SIMULATION</span>
        <RouterLink v-if="isZones || isZoneDetail" to="/profile" class="icon-link" aria-label="Profile">◉</RouterLink>
      </div>
    </header>

    <section v-if="isLogin" class="screen-content login-wrap">
      <h1 class="login-heading">Welcome back</h1>
      <p class="login-copy">Log in to find your parking spot.</p>
      <div v-if="authStore.error" class="mb-3 rounded-xl bg-red-50 p-3 text-xs text-red-700" role="alert">
        {{ authStore.error }}
        <button class="text-link ml-2" @click="authStore.retryCurrentUser()">Retry</button>
      </div>
      <form @submit.prevent="login">
        <FieldInput id="login-email" v-model="email" label="Email" type="email" placeholder="Enter your email" :required="true" />
        <p v-if="loginFieldErrors.email" class="mt-1 text-xs text-red-600">{{ loginFieldErrors.email }}</p>
        <FieldInput id="login-password" v-model="password" label="Password" type="password" placeholder="Enter your password" :required="true" />
        <p v-if="loginFieldErrors.password" class="mt-1 text-xs text-red-600">{{ loginFieldErrors.password }}</p>
        <p v-if="loginError" class="mt-2 text-xs font-semibold text-red-600" role="alert">{{ loginError }}</p>
        <div class="pt-6"><BaseButton type="submit">Log in</BaseButton></div>
      </form>
      <p class="mt-8 text-center text-xs text-slate-500">Don’t have an account? <RouterLink to="/signup" class="helper-link">Sign up</RouterLink></p>
    </section>

    <section v-else-if="isSignup" class="screen-content">
      <h1 class="page-title">Create account</h1>
      <p class="page-subtitle">A few details to get you started.</p>
      <form class="mt-4" @submit.prevent="signup">
        <FieldInput id="signup-name" v-model="signupName" label="Name" placeholder="Your name" :required="true" />
        <p v-if="signupFieldErrors.name" class="mt-1 text-xs text-red-600">{{ signupFieldErrors.name }}</p>
        <FieldInput id="signup-email" v-model="signupEmail" label="Email" type="email" placeholder="you@example.com" :required="true" />
        <p v-if="signupFieldErrors.email" class="mt-1 text-xs text-red-600">{{ signupFieldErrors.email }}</p>
        <FieldInput id="signup-password" v-model="signupPassword" label="Password" type="password" placeholder="Create a password" :required="true" />
        <p v-if="signupFieldErrors.password" class="mt-1 text-xs text-red-600">{{ signupFieldErrors.password }}</p>
        <FieldInput id="signup-plate" v-model="signupPlate" label="License plate" placeholder="Optional" />
        <FieldInput id="signup-car" v-model="signupCarModel" label="Car model" placeholder="Optional" />
        <p v-if="signupError" class="mt-2 text-xs font-semibold text-red-600" role="alert">{{ signupError }}</p>
        <div class="bottom-action"><BaseButton type="submit">Create account</BaseButton></div>
      </form>
      <p class="mt-5 text-center text-xs text-slate-500">Already have an account? <RouterLink to="/login" class="helper-link">Log in</RouterLink></p>
    </section>

    <section v-else-if="isZones" class="screen-content">
      <p class="page-subtitle mb-5">Select a zone to check parking availability.</p>
      <div v-if="store.zonesLoading && store.zones.length === 0" class="grid gap-3" aria-label="Loading parking zones">
        <div v-for="item in 2" :key="item" class="loading-skeleton" />
      </div>
      <div v-if="store.zonesError && store.zones.length === 0" class="ui-card text-center">
        <p class="text-sm text-red-600">{{ store.zonesError }}</p>
        <BaseButton variant="secondary" @click="store.loadZones()">Retry</BaseButton>
      </div>
      <div v-if="store.zonesLoaded && store.zones.length === 0 && !store.zonesError" class="ui-card text-center text-sm text-slate-500">No parking zones are available.</div>
      <div v-if="store.zonesError && store.zones.length > 0" class="mb-3 text-center text-xs text-amber-700" role="status">
        Could not refresh parking data. Showing the last loaded information.
      </div>
      <div v-if="store.zones.length > 0" class="zone-card-list">
        <article v-for="zone in store.zones.slice(0, 2)" :key="zone.id" class="zone-tile" :class="{ selected: selectedZone.id === zone.id }">
          <button class="zone-select-card" type="button" :aria-pressed="selectedZone.id === zone.id" @click="selectZone(zone.id)">
            <div class="flex items-start justify-between gap-2">
              <strong>{{ zone.name }}</strong>
              <StatusBadge :status="zone.status" />
            </div>
            <div
              class="zone-card-count"
              :class="{ 'zone-card-count-stale': zone.status === 'Stale' || zone.status === 'Unknown' }"
              :aria-label="`${zone.status === 'Stale' || zone.status === 'Unknown' ? 'Last known ' : ''}${displayParked(zone)} cars parked out of ${zone.capacity} spaces`"
            >
              {{ displayParked(zone) }}<span> / {{ zone.capacity }}</span>
            </div>
            <small>{{ zone.status === 'Stale' || zone.status === 'Unknown' ? 'Last known cars parked / total spaces' : 'Cars parked / total spaces' }}</small>
            <small v-if="zone.status === 'Stale'">Information is out of date</small>
            <small v-else-if="zone.status === 'Unknown'">No recent spot reports</small>
            <small v-else-if="zone.updatedMinutesAgo !== null">Updated {{ zone.updatedMinutesAgo }} min ago</small>
            <small v-else>Update time unknown</small>
          </button>
          <RouterLink class="zone-details-link" :to="`/zones/${zone.id}`">View details <span aria-hidden="true">→</span></RouterLink>
        </article>
      </div>
      <p v-if="['manual', 'simulated'].includes(selectedZone.source.toLowerCase())" class="disclaimer">Availability is based on {{ selectedZone.source }} reports and may not be current.</p>
      <div v-if="isDriver && sessionStore.session" class="suggestion" role="status">
        You are parked at {{ sessionStore.session.spotId }} ({{ sessionStore.session.zoneName }}).
      </div>
      <div v-if="isDriver" class="bottom-action">
        <template v-if="sessionStore.session">
          <BaseButton @click="openMySpot">
            {{ sessionStore.session.status === 'payment_pending' ? 'Continue to payment' : 'View my reserved spot' }}
          </BaseButton>
          <BaseButton
            variant="secondary"
            :disabled="!selectedZone.id"
            @click="openSpotMap"
          >
            View selected parking map
          </BaseButton>
        </template>
        <BaseButton
          v-else
          :disabled="!selectedZone.id"
          @click="openSpotMap"
        >
          Select Parking Spot
        </BaseButton>
      </div>
    </section>

    <section v-else-if="isZoneDetail" class="screen-content">
      <div class="mb-3 flex items-start justify-between">
        <div><h1 class="page-title">Zone Detail</h1><p class="page-subtitle">{{ routeZone?.name }}</p></div>
      </div>
      <div v-if="store.zoneDetailLoading && !hasRouteZone" class="loading-skeleton" aria-label="Loading zone details" />
      <div v-else-if="store.zoneDetailError" class="ui-card text-center">
        <p class="text-sm text-red-600">{{ store.zoneDetailError }}</p>
        <BaseButton variant="secondary" @click="typeof route.params.id === 'string' && store.loadZone(route.params.id)">Retry</BaseButton>
      </div>
      <div v-else-if="!hasRouteZone" class="ui-card text-center text-sm text-slate-500">Zone not found.</div>
      <template v-else>
      <div class="flex justify-between gap-2 pt-3">
        <button v-for="zone in store.zones.slice(0, 2)" :key="zone.id" class="zone-choice min-h-0 flex-1 text-center" :class="{ active: routeZone.id === zone.id }" @click="openZone(zone)">
          <strong>{{ zone.name }}</strong><small>{{ zone.status === 'Available' ? `${zone.available} available` : zone.status }}</small>
        </button>
      </div>
      <div class="mt-3 flex justify-center"><StatusBadge :status="routeZone.status" /></div>
      <div class="detail-ring" :class="routeZone.status.toLowerCase()">
          <div>
            <strong :class="{ 'parked-count-stale': routeZone.status === 'Stale' || routeZone.status === 'Unknown' }">{{ displayParked(routeZone) }}/{{ routeZone.capacity }}</strong>
            <span>{{ routeZone.status }}</span>
            <small>{{ routeZone.status === 'Stale' || routeZone.status === 'Unknown' ? 'Last known cars parked / total spaces' : 'Cars parked / total spaces' }}</small>
          </div>
      </div>
      <p class="freshness">{{ routeZone.updatedMinutesAgo === null ? 'Update time unknown' : `Latest report ${routeZone.updatedMinutesAgo} min ago` }}<small v-if="routeZone.status === 'Stale'">This information is out of date, so free spaces are not counted</small><small v-else-if="routeZone.status === 'Unknown'">Not enough recent reports to know the availability</small><small v-else-if="(routeZone.unknownSpots ?? 0) + (routeZone.staleSpots ?? 0) > 0">{{ (routeZone.unknownSpots ?? 0) + (routeZone.staleSpots ?? 0) }} spots have no recent report and are not counted</small></p>
      <div v-if="routeZone.status !== 'Available'" class="suggestion" role="status">
        <template v-if="alternativeZone">
          {{ routeZone.name }} is {{ routeZone.status === 'Full' ? 'full' : 'not reliably known' }}.<br />Try {{ alternativeZone.name }} — {{ alternativeZone.available }} spots available.
        </template>
        <template v-else>No reliable alternative is known.</template>
      </div>
      <p v-if="['manual', 'simulated'].includes(routeZone.source.toLowerCase())" class="disclaimer">Availability is based on {{ routeZone.source }} reports and may not be current.</p>
      </template>
      <div class="bottom-action grid gap-2">
        <BaseButton
          v-if="isDriver"
          variant="primary"
          :disabled="!hasRouteZone"
          @click="openSpotMap"
        >
          {{ sessionStore.session ? 'View parking map' : 'Select Parking Spot' }}
        </BaseButton>
        <BaseButton
          variant="secondary"
          @click="router.push('/zones')"
        >
          Back to zones
        </BaseButton>
      </div>
    </section>

    <section v-else-if="isSpots" class="screen-content">
      <div class="mb-4 flex items-start justify-between">
        <div>
          <h1 class="page-title">{{ parkingMapReadOnly ? 'Parking Map' : 'Select a Spot' }}</h1>
          <p class="page-subtitle">{{ selectedZone.name }}</p>
        </div>
      </div>
      <p
        v-if="parkingMapReadOnly"
        class="suggestion"
        role="status"
      >
        <template v-if="sessionStore.session">
          Viewing only. Your spot {{ sessionStore.session.spotId }} is reserved at {{ sessionStore.session.zoneName }}.
          {{ sessionStore.session.status === 'payment_pending'
            ? 'Complete payment before choosing another spot.'
            : 'Stop your session in My Parking before choosing another spot.' }}
        </template>
        <template v-else>
          Checking your parking session. Spot selection is disabled until the check finishes.
        </template>
      </p>
      <div class="spot-section-tabs" role="tablist" :aria-label="selectedZone.name + ' parking areas'">
        <button
          v-for="section in spotSections"
          :key="section.id"
          type="button"
          role="tab"
          :aria-selected="floor === section.id"
          :class="{ active: floor === section.id }"
          @click="changeFloor(section.id)"
        >
          {{ section.label }}
        </button>
      </div>
      <div class="floor-info">
        <span>{{ availableInSection }} available in {{ activeSpotSection.label }} · updates every 10 s</span>
        <span>{{ activeSpotSection.label }} · Entrance ↑</span>
      </div>
      <div class="spot-page-controls">
        <button type="button" aria-label="Previous group of parking spots" :disabled="spotPage === 0" @click="changeSpotPage(-1)">‹</button>
        <span>Spots {{ spotPageRange }} of {{ activeSpotSection.spotCount }} · Group {{ spotPage + 1 }}/{{ spotPageCount }}</span>
        <button type="button" aria-label="Next group of parking spots" :disabled="spotPage + 1 >= spotPageCount" @click="changeSpotPage(1)">›</button>
      </div>
      <div class="legend">
        <span><i />Occupied</span>
        <span><i class="legend-open" />Available</span>
        <span><i class="legend-unknown" />Unknown / old</span>
        <span>
          <i :class="parkingMapReadOnly ? 'legend-held' : 'legend-selected'" />
          {{ sessionStore.session ? 'Reserved' : 'Selected' }}
        </span>
      </div>
      <p v-if="store.spotsError" class="text-center text-xs text-red-600" role="alert">{{ store.spotsError }}</p>
      <div class="parking-map">
        <div class="spot-column">
          <button
            v-for="spot in leftSpots"
            :key="spot.id"
            class="parking-spot"
            :class="spotClass(spot)"
            :disabled="parkingMapReadOnly || !isSpotAvailable(spot)"
            :aria-label="`${spot.label}: ${spotLabel(spot)}`"
            @click="selectSpot(spot)"
          >
            <strong>{{ spotLabel(spot) }}</strong>
          </button>
        </div>
        <div class="lane"><span aria-hidden="true">↑</span><small>Entrance</small></div>
        <div class="spot-column">
          <button
            v-for="spot in rightSpots"
            :key="spot.id"
            class="parking-spot"
            :class="spotClass(spot)"
            :disabled="parkingMapReadOnly || !isSpotAvailable(spot)"
            :aria-label="`${spot.label}: ${spotLabel(spot)}`"
            @click="selectSpot(spot)"
          >
            <strong>{{ spotLabel(spot) }}</strong>
          </button>
        </div>
      </div>
      <div class="pillar-labels" aria-label="Parking pillar numbers">
        <span>Pillar {{ String(pillarNumbers.left).padStart(spotNumberDigits, '0') }}</span>
        <span></span>
        <span>Pillar {{ String(pillarNumbers.right).padStart(spotNumberDigits, '0') }}</span>
      </div>
      <p class="spot-layout-note">Spot status comes from simulated operator reports (older than 10 min = unknown). It is not live sensor data.</p>
      <div class="summary-strip">
        <div><strong>{{ store.selectedSpot || (parkingMapReadOnly ? 'View-only map' : 'Choose a spot') }}</strong><small>{{ activeSpotSection.label }}<template v-if="selectedPillar"> · Pillar {{ String(selectedPillar).padStart(spotNumberDigits, '0') }}</template></small></div>
        <div class="text-right"><span class="font-semibold">{{ new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) }}</span><small>{{ new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) }}</small></div>
      </div>
      <div class="bottom-action">
        <BaseButton
          v-if="parkingMapReadOnly && sessionStore.session"
          @click="viewCurrentSession"
        >
          {{ sessionStore.session.status === 'payment_pending' ? 'Continue to payment' : 'Go to My Parking' }}
        </BaseButton>
        <BaseButton
          v-else
          :disabled="parkingMapReadOnly || !store.selectedSpot || confirmingSpot"
          @click="confirmSpot"
        >
          {{ confirmingSpot ? 'Starting session…' : parkingMapReadOnly ? 'Checking session…' : 'Confirm Parking Spot' }}
        </BaseButton>
      </div>
    </section>

    <section v-else-if="isSession" class="screen-content">
      <div class="text-center"><h1 class="page-title">My Parking</h1><p class="page-subtitle">{{ sessionZoneName }}</p></div>
      <div class="zone-options mt-5">
        <div v-for="zone in store.zones.slice(0, 2)" :key="zone.id" class="zone-choice text-center" :class="{ active: zone.id === shownSession?.zoneId }">
          <strong>{{ zone.name }}</strong><small>{{ zone.id === shownSession?.zoneId ? 'In use' : zone.status }}</small>
        </div>
      </div>
      <div class="mx-auto mt-3 w-fit rounded-full bg-sky-50 px-3 py-1 text-[10px] font-semibold text-sky-600">✓ Currently parked</div>
      <div class="progress-track"><svg viewBox="0 0 100 100" fill="none" aria-hidden="true"><path d="M22 56c0-15 12-27 28-27s28 12 28 27" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M43 52h14v22H43zM40 56h20v11H40z" fill="currentColor" opacity=".8"/><circle cx="45" cy="75" r="3" fill="currentColor"/><circle cx="55" cy="75" r="3" fill="currentColor"/></svg></div>
      <div class="timer">{{ formattedSession }}</div>
      <div class="summary-strip mt-5">
        <div><strong>{{ sessionSpot }}</strong><small>{{ sessionFloor }} · Pillar {{ String(sessionPillar ?? 1).padStart(sessionPillarDigits, '0') }}</small></div>
        <div class="text-right"><span class="font-semibold">STARTED</span><small>{{ shownSession ? new Date(shownSession.startedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '--:--' }}</small></div>
      </div>
      <p class="disclaimer">Your spot stays reserved until you stop the session or an operator confirms your car has left.</p>
      <div class="bottom-action"><BaseButton :disabled="!sessionStore.session || sessionBusy" @click="stopSession">{{ sessionBusy ? 'Stopping…' : 'Stop' }}</BaseButton></div>
    </section>

    <section v-else-if="isPayment" class="screen-content">
      <div class="text-center"><h1 class="page-title">Payment</h1><p class="page-subtitle">{{ sessionZoneName }}</p></div>
      <div class="payment-total mt-5"><div><strong>{{ sessionSpot }}</strong><small class="block text-[10px] text-slate-400">{{ sessionFloor }} · Pillar {{ String(sessionPillar ?? 1).padStart(sessionPillarDigits, '0') }} · {{ formattedSession }}</small></div><div class="text-right"><small class="block text-[10px] text-slate-400">Demo parking fee</small><strong>{{ paymentAmount === null ? '…' : `฿${paymentAmount}` }}</strong></div></div>
      <UiCard class="mt-4 !bg-slate-50 text-center">
        <p class="m-0 text-xs font-semibold">Scan to pay with any banking app</p>
        <div class="payment-qr-frame">
          <img
            v-if="paymentQrLoaded"
            class="payment-qr-image"
            :src="paymentQrUrl"
            alt="Payment QR code"
            @error="paymentQrLoaded = false"
          />
          <div v-else class="payment-qr-placeholder" role="img" aria-label="Payment QR image not added">
            <strong>Payment QR image</strong>
            <span>Add your QR image at</span>
            <code>frontend/public/payment-qr.png</code>
          </div>
        </div>
        <p class="m-0 text-xs font-semibold">Mahidol University</p>
      </UiCard>
      <p class="countdown">Enter the fee shown above in your banking app, then come back and confirm below. This demo does not check whether a transfer happened or whether the amount is correct.</p>
      <div class="text-center text-[10px] text-slate-400">DEMO · Payment is confirmed manually</div>
      <div class="bottom-action grid gap-2">
        <BaseButton variant="secondary" @click="store.showToast('QR saved to Photos (simulation)')">Save QR to Photos</BaseButton>
        <BaseButton :disabled="!sessionStore.session || sessionBusy" @click="paymentSuccess">{{ sessionBusy ? 'Confirming…' : 'I have paid — confirm' }}</BaseButton>
      </div>
    </section>

    <section v-else-if="isSuccess" class="screen-content">
      <div class="success-mark">✓</div>
      <h1 class="page-title text-center">Session complete</h1>
      <p class="page-subtitle text-center">You confirmed the demo payment. Your spot has been released.</p>
      <UiCard class="mt-7">
        <div class="flex justify-between border-b border-slate-100 pb-3"><span class="text-slate-500">Parking spot</span><strong>{{ sessionSpot }}</strong></div>
        <div class="flex justify-between border-b border-slate-100 py-3"><span class="text-slate-500">Zone</span><strong>{{ sessionZoneName }}</strong></div>
        <div class="flex justify-between border-b border-slate-100 py-3"><span class="text-slate-500">Duration</span><strong>{{ formattedSession }}</strong></div>
        <div class="flex justify-between pt-3"><span class="text-slate-500">Fee you confirmed</span><strong class="text-parkly">{{ paymentAmount === null ? '–' : `฿${paymentAmount}` }}</strong></div>
      </UiCard>
      <p class="disclaimer">Demo receipt. The app recorded your own confirmation only; no payment was verified.</p>
      <div class="bottom-action"><BaseButton @click="backHome">Back to Home</BaseButton></div>
    </section>

    <section v-else-if="isProfile" class="screen-content">
      <div class="mb-4">
        <h1 class="page-title">My profile</h1>
        <p class="page-subtitle">Manage your personal and vehicle details.</p>
      </div>
      <FieldInput id="profile-name" v-model="profileName" label="Name" :required="true" />
      <p v-if="profileFieldErrors.name" class="mt-1 text-xs text-red-600">{{ profileFieldErrors.name }}</p>
      <FieldInput id="profile-email" v-model="profileEmail" label="Email" type="email" :readonly="true" />
      <FieldInput id="profile-plate" v-model="profilePlate" label="License plate" />
      <p v-if="profileFieldErrors.licensePlate" class="mt-1 text-xs text-red-600">{{ profileFieldErrors.licensePlate }}</p>
      <FieldInput id="profile-car" v-model="profileCar" label="Car model" />
      <p v-if="profileFieldErrors.carModel" class="mt-1 text-xs text-red-600">{{ profileFieldErrors.carModel }}</p>
      <div class="mt-5"><BaseButton @click="saveProfile">Save changes</BaseButton></div>
      <div class="bottom-action"><BaseButton variant="secondary" @click="logout">Log out</BaseButton></div>
    </section>

    <section v-else-if="isOperatorUpdate" class="screen-content flex flex-col">
      <div class="mb-5 text-center"><h1 class="page-title">Update availability</h1><p class="page-subtitle">Operator report</p></div>
      <div v-if="store.zonesLoading && store.zones.length === 0" class="loading-skeleton" aria-label="Loading operator zones" />
      <div v-else-if="store.zonesError" class="ui-card text-center">
        <p class="text-sm text-red-600">{{ store.zonesError }}</p>
        <BaseButton variant="secondary" @click="store.loadZones()">Retry</BaseButton>
      </div>
      <div v-else-if="store.zonesLoaded && operatorZones.length === 0" class="ui-card text-center text-sm text-slate-500">No supported parking buildings are available for reporting.</div>
      <div v-else-if="operatorPermissionsLoading" class="ui-card text-center text-sm text-slate-500" role="status">
        Checking which buildings you can report for…
      </div>
      <div v-else-if="operatorPermissionsError" class="ui-card text-center" role="alert">
        <p class="text-sm text-red-600">Could not verify your building permissions: {{ operatorPermissionsError }}</p>
        <BaseButton variant="secondary" @click="loadOperatorPermissions">Retry</BaseButton>
      </div>
      <template v-else-if="operatorZone.id">
        <label class="field-label" for="operator-building">Parking building</label>
        <select
          id="operator-building"
          v-model="operatorZoneId"
          class="select-input"
          :disabled="operatorPermissionsLoading || operatorAuthorizedZoneIds === null"
        >
          <option v-for="zone in operatorZones" :key="zone.id" :value="zone.id">
            {{ getParkingBuildingType(zone.id, zone.name) === 'physics' ? 'Physics' : 'Adithayathon' }}
          </option>
        </select>
        <p
          v-if="operatorAuthorizedZoneIds && !operatorAuthorizedZoneIds.includes(operatorZoneId)"
          class="text-xs text-amber-700"
          role="status"
        >
          You are not assigned to this building. The server will reject reports submitted for it.
        </p>
        <p v-if="reportFieldErrors.zoneId" class="text-right text-xs text-red-600">{{ reportFieldErrors.zoneId }}</p>
        <label class="field-label" for="operator-section">Zone</label>
        <select id="operator-section" v-model="operatorSectionId" class="select-input" :disabled="!operatorSections.length">
          <option v-for="section in operatorSections" :key="section.id" :value="section.id">{{ section.label }}</option>
        </select>
        <label class="field-label" for="operator-spot">Parking spot number</label>
        <select id="operator-spot" v-model="operatorSpotNumber" class="select-input" :disabled="!operatorSection">
          <option value="" disabled>Select a parking spot</option>
          <option v-for="spot in operatorSpots" :key="spot.id" :value="String(spot.index + 1)">
            {{ spot.index + 1 }}
          </option>
        </select>
        <p v-if="reportFieldErrors.spotNumber" class="text-right text-xs text-red-600">{{ reportFieldErrors.spotNumber }}</p>
        <UiCard class="operator-panel mt-3">
          <div class="operator-status-choice">
            <label class="field-label">Parking spot status</label>
            <label class="operator-status-option">
              <input v-model="operatorSpotAvailable" type="radio" :value="true" name="operator-spot-status" />
              Available
            </label>
            <label class="operator-status-option">
              <input v-model="operatorSpotAvailable" type="radio" :value="false" name="operator-spot-status" />
              Occupied
            </label>
          </div>
          <div class="operator-row"><label class="field-label" for="observed-time">Observation time</label><input id="observed-time" v-model="observedAtOverride" class="field-input !w-[170px] !min-h-[38px] !bg-white !text-right" type="datetime-local" /></div>
          <p class="m-0 text-right text-[10px] text-slate-400">
            <template v-if="observedAtOverride">Using the time above. <button type="button" class="text-link" @click="observedAtOverride = ''">Use submit time</button></template>
            <template v-else>Leave empty to use the moment you press Submit.</template>
          </p>
          <p v-if="reportFieldErrors.observedAt" class="text-right text-xs text-red-600">{{ reportFieldErrors.observedAt }}</p>
          <label class="field-label mt-3" for="operator-note">Note (optional)</label>
          <textarea
            id="operator-note"
            v-model="operatorNote"
            class="field-input min-h-[76px] resize-y !bg-white"
            maxlength="500"
            placeholder="Add context for this status report"
          />
          <p class="m-0 text-right text-[10px] text-slate-400">{{ operatorNote.length }}/500</p>
        </UiCard>
        <p class="disclaimer">This is a manual demo report, not live sensor data. Reporting an occupied spot as Available closes the driver's session on it.</p>
        <div class="operator-actions">
          <BaseButton
            :disabled="submittingReport || !operatorSpotNumber || operatorAuthorizedZoneIds === null"
            @click="operatorSubmit"
          >{{ submittingReport ? 'Submitting…' : 'Submit spot report' }}</BaseButton>
          <RouterLink to="/operator/log" class="text-center text-xs text-slate-400 no-underline">View report log</RouterLink>
          <button class="text-link py-2 text-xs" @click="logout">Log out</button>
        </div>
      </template>
      <div class="mt-3 flex justify-center"><RouterLink to="/operator/log" class="helper-link text-[10px]">Report log →</RouterLink></div>
    </section>

    <section v-else-if="isOperatorLog" class="screen-content">
      <div class="mb-5 flex items-start justify-between"><div><h1 class="page-title">Report log</h1><p class="page-subtitle">Operator · Availability reports</p></div><RouterLink to="/operator/update" class="icon-link" aria-label="Add availability update">＋</RouterLink></div>
      <UiTabs v-model="activeLogFilter" :items="['All', 'Accepted', 'Rejected']" />
      <label class="field-label" for="report-zone-filter">Zone filter</label>
      <select id="report-zone-filter" v-model="store.reportsZoneFilter" class="select-input" @change="store.reportsPage = 1; store.loadReports()">
        <option value="">All zones</option>
        <option v-for="zone in store.zones" :key="zone.id" :value="zone.id">{{ zone.name }}</option>
      </select>
      <div v-if="store.reportsLoading && store.spotEntries.length === 0" class="mt-3 grid gap-2" aria-label="Loading operator reports">
        <div v-for="item in 4" :key="item" class="loading-skeleton !min-h-[72px]" />
      </div>
      <div v-else-if="store.reportsError" class="ui-card mt-3 text-center">
        <p class="text-sm text-red-600">{{ store.reportsError }}</p>
        <BaseButton variant="secondary" @click="store.loadReports()">Retry</BaseButton>
      </div>
      <div v-else-if="store.spotEntries.length === 0" class="ui-card mt-3 text-center text-sm text-slate-500">No reports match these filters.</div>
      <div v-else class="mt-3">
        <div v-for="entry in store.spotEntries" :key="entry.id" class="log-row">
          <div class="log-copy">
            <strong>{{ formatSpotCode(entry.sectionId, entry.spotNumber) }} · {{ entry.available ? 'Available' : 'Occupied' }}</strong>
            <small>Observed {{ reportTime(entry.observedAt) }} · {{ zoneName(entry.zoneId) }}</small>
            <small>{{ entry.verdict === 'Accepted' ? entry.reason : `${entry.reasonCode} — ${entry.reason}` }}</small>
            <small v-if="entry.note">Note: {{ entry.note }}</small>
          </div>
          <span class="result-chip" :class="entry.verdict === 'Accepted' ? 'result-accepted' : 'result-rejected'">{{ entry.verdict }}</span>
        </div>
      </div>
      <div v-if="store.reportsTotal > 0" class="mt-4 flex items-center justify-between text-xs text-slate-500">
        <button class="text-link" :disabled="store.reportsPage <= 1" @click="store.reportsPage -= 1; store.loadReports()">Previous</button>
        <span>Page {{ store.reportsPage }} of {{ store.reportsPageCount }}</span>
        <button class="text-link" :disabled="store.reportsPage >= store.reportsPageCount" @click="store.reportsPage += 1; store.loadReports()">Next</button>
      </div>
      <div class="bottom-action"><BaseButton @click="router.push('/operator/update')">Update availability</BaseButton></div>
      <div class="mt-2 text-center"><button class="text-link py-2 text-xs" @click="logout">Log out</button></div>
    </section>
  </main>
</template>
