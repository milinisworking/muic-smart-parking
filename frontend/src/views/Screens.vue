<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BaseButton from '../components/BaseButton.vue'
import FieldInput from '../components/FieldInput.vue'
import StatusBadge from '../components/StatusBadge.vue'
import UiCard from '../components/UiCard.vue'
import UiTabs from '../components/UiTabs.vue'
import type { ApiZone, OperatorReport } from '../api/types'
import { apiErrorFrom } from '../api/client'
import { useAuthStore } from '../stores/auth'
import { useParkingStore } from '../stores/parking'
import { spotNumbers, useSessionStore } from '../stores/session'
import { formatOperatorVerdict } from '../services/operator'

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
const zoneHeader = computed(() => isZones.value)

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
const submittingReport = ref(false)
const floor = ref(store.selectedFloor)
const activeLogFilter = ref('All')
const profileName = ref(authStore.currentUser?.name ?? '')
const profileEmail = ref(authStore.currentUser?.email ?? '')
const profilePlate = ref(authStore.currentUser?.licensePlate ?? '')
const profileCar = ref(authStore.currentUser?.carModel ?? '')
const operatorZoneId = ref('')
const reportedAvailable = ref(4)
const observedAt = ref(new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16))
const source = ref('manual')
const currentTime = ref(Date.now())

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
const operatorZone = computed<ApiZone>(() => store.zones.find((zone) => zone.id === operatorZoneId.value) ?? EMPTY_ZONE)
const sessionSeconds = computed(() => {
  const startedAt = sessionStore.session?.startedAt
  if (!startedAt) return 0
  return Math.max(0, Math.floor((currentTime.value - startedAt) / 1000))
})
const formattedSession = computed(() => {
  const hours = Math.floor(sessionSeconds.value / 3600)
  const minutes = Math.floor((sessionSeconds.value % 3600) / 60)
  const seconds = sessionSeconds.value % 60
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':')
})
const paymentAmount = computed(() => Math.max(1, Math.ceil(sessionSeconds.value / 3600)) * 20)
const paymentSecondsLeft = computed(() => {
  if (!sessionStore.paymentCreatedAt) return 300
  return Math.max(0, 300 - Math.floor((currentTime.value - sessionStore.paymentCreatedAt) / 1000))
})
const formattedCountdown = computed(() => {
  const minutes = Math.floor(paymentSecondsLeft.value / 60)
  const seconds = paymentSecondsLeft.value % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
})
const visibleEntries = computed(() => store.entries)
const selectedZone = computed(() => store.selectedZone ?? EMPTY_ZONE)
const sessionZone = computed<ApiZone>(() =>
  store.zones.find((zone) => zone.id === sessionStore.session?.zoneId) ?? selectedZone.value,
)
const sessionFloor = computed(() => sessionStore.session?.spotId.split('-')[0] ?? floor.value)
const sessionSpot = computed(() => sessionStore.session?.spotId ?? '')
const showSimulationBadge = computed(() => {
  const sources = store.zones.map((zone) => zone.source.toLowerCase())
  if (routeZone.value.id) sources.push(routeZone.value.source.toLowerCase())
  if (operatorZone.value.id) sources.push(operatorZone.value.source.toLowerCase())
  return sources.some((sourceValue) => sourceValue === 'manual' || sourceValue === 'simulated')
})
const clientAvailabilityHint = computed(() => {
  const value = Number(reportedAvailable.value)
  if (!Number.isFinite(value)) return 'Enter a number'
  if (value < 0) return 'Below zero — server will decide whether to reject'
  if (operatorZone.value.id && value > operatorZone.value.capacity) return 'Above capacity — server will decide whether to reject'
  return ''
})
const qrCells = Array.from({ length: 169 }, (_, index) => {
  const x = index % 13
  const y = Math.floor(index / 13)
  const inFinder = (left: number, top: number) => x >= left && x < left + 4 && y >= top && y < top + 4
  const finderDark = (left: number, top: number) => {
    if (!inFinder(left, top)) return null
    const dx = x - left
    const dy = y - top
    return dx === 0 || dy === 0 || dx === 3 || dy === 3 || (dx === 1 && dy === 1) || (dx === 2 && dy === 1) || (dx === 1 && dy === 2) || (dx === 2 && dy === 2)
  }
  const finder = finderDark(0, 0) ?? finderDark(9, 0) ?? finderDark(0, 9)
  return finder ?? ((x * 7 + y * 11 + x * y) % 4 !== 0)
})
const reservationScreensEnabled = import.meta.env.VITE_FEATURE_RESERVATION === 'true'
  && import.meta.env.VITE_USE_MOCK === 'true'
let pollTimer: number | undefined
let pollingDelay = 10_000
let clockTimer: number | undefined
let isUnmounted = false

function clearPoll(): void {
  if (pollTimer !== undefined) window.clearTimeout(pollTimer)
  pollTimer = undefined
}

function isDocumentHidden(): boolean {
  return document.visibilityState === 'hidden'
}

async function pollCurrentScreen(): Promise<void> {
  if (isDocumentHidden() || isUnmounted) return
  let succeeded = true
  if (isZones.value) succeeded = await store.loadZones()
  else if (isZoneDetail.value && typeof route.params.id === 'string') succeeded = await store.loadZone(route.params.id)
  else if (isOperatorLog.value) {
    const [zonesSucceeded, reportsSucceeded] = await Promise.all([
      store.loadZones(),
      store.loadReports(),
    ])
    succeeded = zonesSucceeded && reportsSucceeded
  }
  else if (isOperatorUpdate.value) succeeded = await store.loadZones()
  pollingDelay = succeeded ? 10_000 : Math.min(pollingDelay * 2, 60_000)
  clearPoll()
  if (!isUnmounted && !isDocumentHidden()) {
    pollTimer = window.setTimeout(() => { void pollCurrentScreen() }, pollingDelay)
  }
}

function handleVisibilityChange(): void {
  clearPoll()
  if (!isDocumentHidden()) {
    pollingDelay = 10_000
    void pollCurrentScreen()
  }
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

async function confirmSpot() {
  if (!store.selectedSpot || confirmingSpot.value) return
  confirmingSpot.value = true
  sessionStore.refreshFromStorage()
  if (!store.selectedZone || sessionStore.isOccupied(store.selectedZoneId, store.selectedSpot, selectedZone.value.available)) {
    store.selectedSpot = ''
    store.showToast('Spot no longer available')
    confirmingSpot.value = false
    return
  }
  if (!sessionStore.start(store.selectedZoneId, store.selectedSpot)) {
    store.showToast('You already have an active parking session')
    confirmingSpot.value = false
    await router.replace('/session')
    return
  }
  await router.replace('/session')
  confirmingSpot.value = false
}

async function stopSession() {
  if (!window.confirm('Stop this parking session and continue to payment?')) return
  sessionStore.stop()
  await router.replace('/payment')
}

async function newQr() {
  sessionStore.regeneratePayment()
  currentTime.value = Date.now()
  store.showToast('A new payment QR is ready')
}

async function paymentSuccess() {
  sessionStore.markPaid()
  await go('/success')
}

function backHome() {
  store.selectedSpot = ''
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
    await router.replace('/login')
  } catch (error: unknown) {
    store.showToast(apiErrorFrom(error).message)
    await router.replace('/login')
  }
}

async function operatorSubmit() {
  reportFieldErrors.value = {}
  const value = Number(reportedAvailable.value)
  if (!Number.isInteger(value) || !operatorZoneId.value || !observedAt.value) {
    store.showToast('Enter a whole-number availability and observation time')
    return
  }
  const observedDate = new Date(observedAt.value)
  if (Number.isNaN(observedDate.getTime())) {
    store.showToast('Enter a valid observation time')
    return
  }
  try {
    submittingReport.value = true
    const report: OperatorReport = await store.submitReport({
      zoneId: operatorZoneId.value,
      available: value,
      observedAt: observedDate.toISOString(),
      source: source.value,
    })
    store.showToast(formatOperatorVerdict(report))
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

function changeFloor(value: string) {
  floor.value = value
  store.selectedFloor = value
  store.selectedSpot = ''
}

function spotLabel(number: number) {
  return `${floor.value}-${String(number).padStart(2, '0')}`
}

function selectSpot(number: number) {
  sessionStore.refreshFromStorage()
  const spotId = spotLabel(number)
  if (store.selectedZone && !sessionStore.isOccupied(store.selectedZoneId, spotId, selectedZone.value.available)) store.selectedSpot = spotId
}

onMounted(() => {
  document.addEventListener('visibilitychange', handleVisibilityChange)
  if (reservationScreensEnabled) clockTimer = window.setInterval(() => { currentTime.value = Date.now() }, 1000)
})

watch(
  () => route.path,
  () => {
    clearPoll()
    if (isZones.value || isZoneDetail.value || isOperatorLog.value || isOperatorUpdate.value) {
      pollingDelay = 10_000
      void pollCurrentScreen()
    }
    if (!isProfile.value || !authStore.currentUser) return
    profileName.value = authStore.currentUser.name
    profileEmail.value = authStore.currentUser.email
    profilePlate.value = authStore.currentUser.licensePlate ?? ''
    profileCar.value = authStore.currentUser.carModel ?? ''
  },
  { immediate: true },
)

watch(
  () => store.zones,
  (zones) => {
    if (!operatorZoneId.value && zones.length > 0) {
      operatorZoneId.value = zones.find((zone) => zone.name.toLowerCase().includes('park 2'))?.id ?? zones[0]!.id
    }
  },
  { immediate: true },
)

watch(activeLogFilter, async (filter) => {
  store.reportsStatusFilter = filter === 'All' ? '' : filter.toLowerCase()
  store.reportsPage = 1
  await store.loadReports()
})
onBeforeUnmount(() => {
  isUnmounted = true
  clearPoll()
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  if (clockTimer !== undefined) window.clearInterval(clockTimer)
})
</script>

<template>
  <main class="screen">
    <header class="screen-header">
      <h1 v-if="zoneHeader" class="page-title">Choose your parking spot</h1>
      <div v-else>
        <div class="brand">MAHIDOL PARKING</div>
        <div class="brand-sub">PARKING, SIMPLIFIED</div>
      </div>
      <div class="header-right">
        <span v-if="showSimulationBadge" class="simulation">SIMULATION</span>
        <RouterLink v-if="isZones || isZoneDetail" to="/profile" class="icon-link" aria-label="Profile">◉</RouterLink>
        <RouterLink v-if="isOperatorUpdate || isOperatorLog" to="/operator/log" class="icon-link" aria-label="Operator log">▤</RouterLink>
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
      <div v-else-if="store.zonesError" class="ui-card text-center">
        <p class="text-sm text-red-600">{{ store.zonesError }}</p>
        <BaseButton variant="secondary" @click="store.loadZones()">Retry</BaseButton>
      </div>
      <div v-else-if="store.zonesLoaded && store.zones.length === 0" class="ui-card text-center text-sm text-slate-500">No parking zones are available.</div>
      <div v-if="!store.zonesLoading && !store.zonesError" class="zone-card-list">
        <article v-for="zone in store.zones.slice(0, 2)" :key="zone.id" class="zone-tile" :class="{ selected: selectedZone.id === zone.id }">
          <button class="zone-select-card" type="button" :aria-pressed="selectedZone.id === zone.id" @click="selectZone(zone.id)">
            <div class="flex items-start justify-between gap-2">
              <strong>{{ zone.name }}</strong>
              <StatusBadge :status="zone.status" />
            </div>
            <div class="zone-card-count">{{ zone.available }}<span> / {{ zone.capacity }}</span></div>
            <small v-if="zone.updatedMinutesAgo !== null">Updated {{ zone.updatedMinutesAgo }} min ago</small>
            <small v-else>Update time unknown</small>
          </button>
          <RouterLink class="zone-details-link" :to="`/zones/${zone.id}`">View details <span aria-hidden="true">→</span></RouterLink>
        </article>
      </div>
      <p v-if="['manual', 'simulated'].includes(selectedZone.source.toLowerCase())" class="disclaimer">Availability is based on {{ selectedZone.source }} reports and may not be current.</p>
      <div v-if="reservationScreensEnabled" class="bottom-action"><BaseButton @click="router.push('/spots')">Select Parking Spot</BaseButton></div>
    </section>

    <section v-else-if="isZoneDetail" class="screen-content">
      <div class="mb-3 flex items-start justify-between">
        <div><h1 class="page-title">Zone Detail</h1><p class="page-subtitle">{{ routeZone?.name }}</p></div>
        <button class="text-link text-xs" @click="router.push('/zones')">‹ Back</button>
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
          <strong>{{ zone.name }}</strong><small>{{ zone.status === 'Full' ? 'Full' : `${zone.available} available` }}</small>
        </button>
      </div>
      <div class="mt-3 flex justify-center"><StatusBadge :status="routeZone.status" /></div>
      <div class="detail-ring" :class="routeZone.status.toLowerCase()">
        <div><strong>{{ routeZone.available }}/{{ routeZone.capacity }}</strong><span>{{ routeZone.status }}</span></div>
      </div>
      <p class="freshness">{{ routeZone.updatedMinutesAgo === null ? 'Update time unknown' : `Updated ${routeZone.updatedMinutesAgo} min ago` }}<small v-if="routeZone.status === 'Stale'">This information may be outdated</small><small v-else-if="routeZone.status === 'Unknown'">Freshness cannot be determined</small></p>
      <div v-if="routeZone.status === 'Full' && store.zones.some((zone) => zone.id !== routeZone.id && zone.available > 0 && zone.status === 'Available')" class="suggestion">
        {{ routeZone.name }} is full.<br />Try {{ store.zones.find((zone) => zone.id !== routeZone.id && zone.available > 0 && zone.status === 'Available')?.name }} — {{ store.zones.find((zone) => zone.id !== routeZone.id && zone.available > 0 && zone.status === 'Available')?.available }} spots available.
      </div>
      <p v-if="['manual', 'simulated'].includes(routeZone.source.toLowerCase())" class="disclaimer">Availability is based on {{ routeZone.source }} reports and may not be current.</p>
      </template>
      <div class="bottom-action"><BaseButton variant="primary" @click="router.push('/zones')">Cancel</BaseButton></div>
    </section>

    <section v-else-if="isSpots" class="screen-content">
      <div class="mb-4 flex items-start justify-between"><div><h1 class="page-title">Select a Spot</h1><p class="page-subtitle">{{ selectedZone.name }}</p></div><button class="text-link text-lg" aria-label="Back to zones" @click="router.push('/zones')">‹</button></div>
      <UiTabs v-model="floor" :items="['P1', 'P2', 'P3']" @update:model-value="changeFloor" />
      <div class="floor-info"><span>{{ selectedZone.available }} spots available</span><span>{{ floor }} · Entrance ↑</span></div>
      <div class="legend"><span><i />Occupied</span><span><i class="legend-open" />Available</span><span><i class="legend-selected" />Selected</span></div>
      <div class="parking-map">
        <div class="spot-column">
          <button v-for="number in spotNumbers.filter((value) => value % 2 === 1)" :key="number" class="parking-spot" :class="{ occupied: sessionStore.isOccupied(store.selectedZoneId, spotLabel(number), selectedZone.available), selected: store.selectedSpot === spotLabel(number), available: !sessionStore.isOccupied(store.selectedZoneId, spotLabel(number), selectedZone.available) && store.selectedSpot !== spotLabel(number) }" :disabled="sessionStore.isOccupied(store.selectedZoneId, spotLabel(number), selectedZone.available)" @click="selectSpot(number)">
            {{ store.selectedSpot === spotLabel(number) ? spotLabel(number) : sessionStore.isOccupied(store.selectedZoneId, spotLabel(number), selectedZone.available) ? 'Occupied' : spotLabel(number) }}
          </button>
        </div>
        <div class="lane">↑</div>
        <div class="spot-column">
          <button v-for="number in spotNumbers.filter((value) => value % 2 === 0)" :key="number" class="parking-spot" :class="{ occupied: sessionStore.isOccupied(store.selectedZoneId, spotLabel(number), selectedZone.available), selected: store.selectedSpot === spotLabel(number), available: !sessionStore.isOccupied(store.selectedZoneId, spotLabel(number), selectedZone.available) && store.selectedSpot !== spotLabel(number) }" :disabled="sessionStore.isOccupied(store.selectedZoneId, spotLabel(number), selectedZone.available)" @click="selectSpot(number)">
            {{ store.selectedSpot === spotLabel(number) ? spotLabel(number) : sessionStore.isOccupied(store.selectedZoneId, spotLabel(number), selectedZone.available) ? 'Occupied' : spotLabel(number) }}
          </button>
        </div>
      </div>
      <div class="mt-2 flex justify-between text-[9px] text-slate-400"><span>Pillar 23</span><span>Entrance</span><span>Pillar 24</span></div>
      <div class="summary-strip">
        <div><strong>{{ store.selectedSpot || 'Choose a spot' }}</strong><small>Floor {{ floor }} · Pillar 23</small></div>
        <div class="text-right"><span class="font-semibold">{{ new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) }}</span><small>{{ new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) }}</small></div>
      </div>
      <div class="bottom-action"><BaseButton :disabled="!store.selectedSpot || confirmingSpot" @click="confirmSpot">{{ confirmingSpot ? 'Starting session…' : 'Confirm Parking Spot' }}</BaseButton></div>
    </section>

    <section v-else-if="isSession" class="screen-content">
      <div class="text-center"><h1 class="page-title">My Parking</h1><p class="page-subtitle">{{ sessionZone.name }}</p></div>
      <div class="zone-options mt-5">
        <div v-for="zone in store.zones.slice(0, 2)" :key="zone.id" class="zone-choice text-center" :class="{ active: zone.id === sessionZone.id }">
          <strong>{{ zone.name }}</strong><small>{{ zone.id === sessionZone.id ? 'In use' : zone.status }}</small>
        </div>
      </div>
      <div class="mx-auto mt-3 w-fit rounded-full bg-sky-50 px-3 py-1 text-[10px] font-semibold text-sky-600">✓ Currently parked</div>
      <div class="progress-track"><svg viewBox="0 0 100 100" fill="none" aria-hidden="true"><path d="M22 56c0-15 12-27 28-27s28 12 28 27" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M43 52h14v22H43zM40 56h20v11H40z" fill="currentColor" opacity=".8"/><circle cx="45" cy="75" r="3" fill="currentColor"/><circle cx="55" cy="75" r="3" fill="currentColor"/></svg></div>
      <div class="timer">{{ formattedSession }}</div>
      <div class="summary-strip mt-5">
        <div><strong>{{ sessionSpot }}</strong><small>Floor {{ sessionFloor }} · Pillar 23</small></div>
        <div class="text-right"><span class="font-semibold">STARTED</span><small>{{ sessionStore.session ? new Date(sessionStore.session.startedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '--:--' }}</small></div>
      </div>
      <div class="bottom-action"><BaseButton @click="stopSession">Stop</BaseButton></div>
    </section>

    <section v-else-if="isPayment" class="screen-content">
      <div class="text-center"><h1 class="page-title">Payment</h1><p class="page-subtitle">{{ sessionZone.name }}</p></div>
      <div class="payment-total mt-5"><div><strong>{{ sessionSpot }}</strong><small class="block text-[10px] text-slate-400">Floor {{ sessionFloor }} · Pillar 23</small></div><div class="text-right"><small class="block text-[10px] text-slate-400">Parking fee</small><strong>฿{{ paymentAmount }}</strong></div></div>
      <UiCard class="mt-4 !bg-slate-50 text-center">
        <p class="m-0 text-xs font-semibold">Scan to pay with any banking app</p>
        <div class="qr-wrap">
          <div class="payment-qr" role="img" aria-label="Mock payment QR code">
            <span v-for="(dark, index) in qrCells" :key="index" class="qr-cell" :class="{ dark }" />
          </div>
          <span class="qr-center">P</span>
        </div>
        <p class="m-0 text-xs font-semibold">Mahidol University</p>
      </UiCard>
      <p v-if="paymentSecondsLeft > 0" class="countdown">QR expires in <strong>{{ formattedCountdown }}</strong></p>
      <p v-else class="countdown font-semibold text-red-600">QR expired</p>
      <div class="text-center text-[10px] text-slate-400">SIMULATION · Payment is not real</div>
      <div class="bottom-action grid gap-2">
        <BaseButton variant="secondary" @click="store.showToast('QR saved to Photos (simulation)')">Save QR to Photos</BaseButton>
        <BaseButton v-if="paymentSecondsLeft > 0" @click="paymentSuccess">Simulate payment success</BaseButton>
        <BaseButton v-else @click="newQr">Generate new QR</BaseButton>
      </div>
    </section>

    <section v-else-if="isSuccess" class="screen-content">
      <div class="success-mark">✓</div>
      <h1 class="page-title text-center">Payment successful</h1>
      <p class="page-subtitle text-center">Your parking session is complete.</p>
      <UiCard class="mt-7">
        <div class="flex justify-between border-b border-slate-100 pb-3"><span class="text-slate-500">Parking spot</span><strong>{{ sessionSpot }}</strong></div>
        <div class="flex justify-between border-b border-slate-100 py-3"><span class="text-slate-500">Zone</span><strong>{{ sessionZone.name }}</strong></div>
        <div class="flex justify-between border-b border-slate-100 py-3"><span class="text-slate-500">Duration</span><strong>{{ formattedSession }}</strong></div>
        <div class="flex justify-between pt-3"><span class="text-slate-500">Total paid</span><strong class="text-parkly">฿{{ paymentAmount }}</strong></div>
      </UiCard>
      <p class="disclaimer">This receipt is for demonstration only. No payment was processed.</p>
      <div class="bottom-action"><BaseButton @click="backHome">Back to Home</BaseButton></div>
    </section>

    <section v-else-if="isProfile" class="screen-content">
      <div class="mb-4 flex justify-between"><div><h1 class="page-title">My profile</h1><p class="page-subtitle">Manage your personal and vehicle details.</p></div><button class="text-link" @click="router.push('/zones')">‹</button></div>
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
      <div v-else-if="store.zonesLoaded && store.zones.length === 0" class="ui-card text-center text-sm text-slate-500">No zones are available for reporting.</div>
      <template v-else-if="operatorZone.id">
        <label class="field-label" for="operator-zone">Parking zone</label>
        <select id="operator-zone" v-model="operatorZoneId" class="select-input">
          <option v-for="zone in store.zones" :key="zone.id" :value="zone.id">{{ zone.name }}</option>
        </select>
        <p v-if="reportFieldErrors.zoneId" class="text-right text-xs text-red-600">{{ reportFieldErrors.zoneId }}</p>
        <div class="mt-3 flex justify-between rounded-xl bg-violet-50 px-4 py-4"><strong class="text-parkly">{{ operatorZone.name }}</strong><span class="text-xs text-slate-500">Capacity <b>{{ operatorZone.capacity }}</b></span></div>
        <UiCard class="operator-panel mt-3">
          <div class="operator-row">
            <label class="field-label" for="reported-available">Reported available</label>
            <div class="stepper">
              <button type="button" aria-label="Decrease reported availability" @click="reportedAvailable -= 1">−</button>
              <input id="reported-available" v-model.number="reportedAvailable" type="number" step="1" :aria-label="`Reported available, capacity ${operatorZone.capacity}`" />
              <button type="button" aria-label="Increase reported availability" @click="reportedAvailable += 1">+</button>
            </div>
            <p v-if="reportFieldErrors.available" class="text-right text-xs text-red-600">{{ reportFieldErrors.available }}</p>
          </div>
          <p class="-mt-2 text-right text-[10px] text-slate-400">Capacity: {{ operatorZone.capacity }}</p>
          <p v-if="clientAvailabilityHint" class="text-right text-[10px] text-amber-700">{{ clientAvailabilityHint }}</p>
          <div class="operator-row"><label class="field-label" for="observed-time">Observation time</label><input id="observed-time" v-model="observedAt" class="field-input !w-[170px] !min-h-[38px] !bg-white !text-right" type="datetime-local" /></div>
          <p v-if="reportFieldErrors.observedAt" class="text-right text-xs text-red-600">{{ reportFieldErrors.observedAt }}</p>
          <div class="operator-row mb-0"><label class="field-label" for="source">Source</label><select id="source" v-model="source" class="select-input !w-[170px] !min-h-[38px] !bg-white"><option value="manual">Manual</option><option value="simulated">Simulated</option></select></div>
          <p v-if="reportFieldErrors.source" class="text-right text-xs text-red-600">{{ reportFieldErrors.source }}</p>
        </UiCard>
        <p v-if="['manual', 'simulated'].includes(source)" class="disclaimer">This report source is {{ source }}; it does not represent live sensor data.</p>
        <div class="operator-actions">
          <BaseButton :disabled="submittingReport || !observedAt" @click="operatorSubmit">{{ submittingReport ? 'Submitting…' : 'Submit report' }}</BaseButton>
          <RouterLink to="/operator/log" class="text-center text-xs text-slate-400 no-underline">View report log</RouterLink>
          <button class="text-link py-2 text-xs" @click="logout">Log out</button>
        </div>
      </template>
      <div class="mt-3 flex justify-center"><RouterLink to="/operator/log" class="helper-link text-[10px]">Report log →</RouterLink></div>
    </section>

    <section v-else-if="isOperatorLog" class="screen-content">
      <div class="mb-5 flex items-start justify-between"><div><h1 class="page-title">Report log</h1><p class="page-subtitle">Operator · Reports from the server</p></div><RouterLink to="/operator/update" class="icon-link" aria-label="Add availability update">＋</RouterLink></div>
      <UiTabs v-model="activeLogFilter" :items="['All', 'Accepted', 'Rejected']" />
      <label class="field-label" for="report-zone-filter">Zone filter</label>
      <select id="report-zone-filter" v-model="store.reportsZoneFilter" class="select-input" @change="store.reportsPage = 1; store.loadReports()">
        <option value="">All zones</option>
        <option v-for="zone in store.zones" :key="zone.id" :value="zone.id">{{ zone.name }}</option>
      </select>
      <div v-if="store.reportsLoading && store.entries.length === 0" class="mt-3 grid gap-2" aria-label="Loading operator reports">
        <div v-for="item in 4" :key="item" class="loading-skeleton !min-h-[72px]" />
      </div>
      <div v-else-if="store.reportsError" class="ui-card mt-3 text-center">
        <p class="text-sm text-red-600">{{ store.reportsError }}</p>
        <BaseButton variant="secondary" @click="store.loadReports()">Retry</BaseButton>
      </div>
      <div v-else-if="store.entries.length === 0" class="ui-card mt-3 text-center text-sm text-slate-500">No reports match these filters.</div>
      <div v-else class="mt-3">
        <div v-for="entry in visibleEntries" :key="entry.id" class="log-row">
          <div class="log-copy"><strong>{{ reportTime(entry.createdAt) }} · {{ entry.value }}</strong><small>{{ entry.reasonCode }} — {{ entry.reason }}<span v-if="store.zones.find((zone) => zone.id === entry.zoneId)"> · {{ store.zones.find((zone) => zone.id === entry.zoneId)?.name }}</span></small></div>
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
