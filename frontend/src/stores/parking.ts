import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { ApiSpot, ApiZone, OperatorSpotReport, OperatorSpotReportInput } from '../api/types'
import { apiAdapter } from '../services/apiAdapter'
import { apiErrorFrom } from '../api/client'
import { getOperatorSpotReports, submitOperatorSpotReport } from '../services/operator'
import { getZone, getZones } from '../services/zones'

const LOCAL_SPOT_REPORT_NOTES_KEY = 'parkly-operator-report-notes'

function messageFor(error: unknown): string {
  const apiError = apiErrorFrom(error)
  if (apiError.status === 403) return 'No access'
  if (apiError.status >= 500) return 'Server is temporarily unavailable. Please try again.'
  return apiError.message
}

function getLocalSpotReportNotes(): Record<string, string> {
  const stored = localStorage.getItem(LOCAL_SPOT_REPORT_NOTES_KEY)
  if (!stored) return {}

  try {
    const parsed: unknown = JSON.parse(stored)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    )
  } catch {
    return {}
  }
}

export const useParkingStore = defineStore('parking', () => {
  const zones = ref<ApiZone[]>([])
  const spots = ref<ApiSpot[]>([])
  const spotsZoneId = ref('')
  const spotsLoading = ref(false)
  const spotsError = ref('')
  const spotEntries = ref<OperatorSpotReport[]>([])
  const selectedZoneId = ref('')
  const selectedFloor = ref('L1')
  const selectedSpot = ref('')
  const zonesLoading = ref(false)
  const zonesError = ref('')
  const zonesLoaded = ref(false)
  const zoneDetailLoading = ref(false)
  const zoneDetailError = ref('')
  const reportsLoading = ref(false)
  const reportsError = ref('')
  const reportsPage = ref(1)
  const reportsPageSize = ref(10)
  const reportsTotal = ref(0)
  const reportsStatusFilter = ref('')
  const reportsZoneFilter = ref('')
  const toast = ref('')
  const toastVersion = ref(0)

  const selectedZone = computed(() => zones.value.find((zone) => zone.id === selectedZoneId.value) ?? null)
  const reportsPageCount = computed(() => Math.max(1, Math.ceil(reportsTotal.value / reportsPageSize.value)))

  function chooseZone(id: string): void {
    selectedZoneId.value = id
  }

  async function loadZones(): Promise<boolean> {
    const showInitialLoading = !zonesLoaded.value && zones.value.length === 0
    if (showInitialLoading) zonesLoading.value = true
    zonesError.value = ''
    try {
      const result = await getZones()
      zones.value = result.zones
      zonesLoaded.value = true
      if (!selectedZoneId.value || !zones.value.some((zone) => zone.id === selectedZoneId.value)) {
        selectedZoneId.value = zones.value[0]?.id ?? ''
      }
      return true
    } catch (error: unknown) {
      zonesError.value = messageFor(error)
      return false
    } finally {
      if (showInitialLoading) zonesLoading.value = false
    }
  }

  async function loadZone(id: string): Promise<boolean> {
    zoneDetailLoading.value = true
    zoneDetailError.value = ''
    try {
      const result = await getZone(id)
      const existing = zones.value.findIndex((zone) => zone.id === id)
      if (existing < 0) zones.value = [...zones.value, result.zone]
      else zones.value[existing] = result.zone
      selectedZoneId.value = id
      return true
    } catch (error: unknown) {
      zoneDetailError.value = messageFor(error)
      return false
    } finally {
      zoneDetailLoading.value = false
    }
  }

  /** Latest per-spot status with session occupancy already applied by the backend. */
  async function loadSpots(zoneId: string): Promise<boolean> {
    if (!zoneId) return false
    spotsLoading.value = true
    spotsError.value = ''
    try {
      const result = await apiAdapter.zoneSpots(zoneId)
      spots.value = result.spots
      spotsZoneId.value = result.zoneId
      if (selectedSpot.value && !spots.value.some((spot) => spot.id === selectedSpot.value && spot.status === 'available')) {
        selectedSpot.value = ''
      }
      return true
    } catch (error: unknown) {
      spotsError.value = messageFor(error)
      return false
    } finally {
      spotsLoading.value = false
    }
  }

  function spotFor(spotId: string): ApiSpot | undefined {
    return spotsZoneId.value === selectedZoneId.value ? spots.value.find((spot) => spot.id === spotId) : undefined
  }

  async function loadReports(): Promise<boolean> {
    reportsLoading.value = true
    reportsError.value = ''
    try {
      const result = await getOperatorSpotReports({
        page: reportsPage.value,
        pageSize: reportsPageSize.value,
        ...(reportsZoneFilter.value ? { zoneId: reportsZoneFilter.value } : {}),
        ...(reportsStatusFilter.value ? { status: reportsStatusFilter.value } : {}),
      })
      const localNotes = getLocalSpotReportNotes()
      spotEntries.value = result.reports.map((report) => ({
        ...report,
        note: report.note ?? localNotes[report.id] ?? null,
      }))
      reportsPage.value = result.page
      reportsPageSize.value = result.pageSize
      reportsTotal.value = result.total
      return true
    } catch (error: unknown) {
      reportsError.value = messageFor(error)
      return false
    } finally {
      reportsLoading.value = false
    }
  }

  async function submitSpotReport(input: OperatorSpotReportInput): Promise<OperatorSpotReport> {
    const note = input.note?.trim() || null
    const report = await submitOperatorSpotReport(input)
    if (note) {
      const notes = getLocalSpotReportNotes()
      notes[report.id] = note
      try {
        localStorage.setItem(LOCAL_SPOT_REPORT_NOTES_KEY, JSON.stringify(notes))
      } catch {
        showToast('Report saved, but its note could not be saved in this browser.')
      }
    }
    const reportWithLocalNote = { ...report, note }
    if (reportsPage.value === 1) spotEntries.value = [reportWithLocalNote, ...spotEntries.value].slice(0, reportsPageSize.value)
    reportsTotal.value += 1
    return reportWithLocalNote
  }

  function showToast(message: string): void {
    toast.value = message
    toastVersion.value += 1
    const version = toastVersion.value
    window.setTimeout(() => {
      if (toastVersion.value === version) toast.value = ''
    }, 2400)
  }

  return {
    zones,
    spots,
    spotsZoneId,
    spotsLoading,
    spotsError,
    spotEntries,
    selectedZoneId,
    selectedFloor,
    selectedSpot,
    zonesLoading,
    zonesError,
    zonesLoaded,
    zoneDetailLoading,
    zoneDetailError,
    reportsLoading,
    reportsError,
    reportsPage,
    reportsPageSize,
    reportsTotal,
    reportsStatusFilter,
    reportsZoneFilter,
    reportsPageCount,
    selectedZone,
    toast,
    toastVersion,
    chooseZone,
    loadZones,
    loadZone,
    loadSpots,
    spotFor,
    loadReports,
    submitSpotReport,
    showToast,
  }
})
