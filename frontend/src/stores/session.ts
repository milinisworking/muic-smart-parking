import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { ParkingSession } from '../api/types'
import * as sessions from '../services/sessions'

/**
 * The driver's parking session. The backend is the only source of truth: nothing is kept in browser
 * storage, so a reload, another tab or an operator closing the session is always reflected on the next load.
 */
export const useSessionStore = defineStore('session', () => {
  const session = ref<ParkingSession | null>(null)
  /** The completed session shown on the receipt screen after the driver confirms payment. */
  const receipt = ref<ParkingSession | null>(null)
  const loaded = ref(false)
  /** Set when a session disappeared without the driver finishing it (an operator released the spot). */
  const endedElsewhere = ref(false)

  async function load(): Promise<void> {
    const previous = session.value
    session.value = await sessions.getCurrentSession()
    loaded.value = true
    if (previous && !session.value && receipt.value?.id !== previous.id) endedElsewhere.value = true
  }

  async function start(zoneId: string, spotId: string): Promise<ParkingSession> {
    session.value = await sessions.startSession(zoneId, spotId)
    receipt.value = null
    endedElsewhere.value = false
    return session.value
  }

  async function stop(): Promise<ParkingSession> {
    session.value = await sessions.stopSession()
    return session.value
  }

  async function confirmPayment(): Promise<ParkingSession> {
    const completed = await sessions.confirmPayment()
    receipt.value = completed
    session.value = null
    return completed
  }

  function acknowledgeEnded(): void {
    endedElsewhere.value = false
  }

  function clear(): void {
    session.value = null
    receipt.value = null
    loaded.value = false
    endedElsewhere.value = false
  }

  return { session, receipt, loaded, endedElsewhere, load, start, stop, confirmPayment, acknowledgeEnded, clear }
})
