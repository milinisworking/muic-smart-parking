import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { ApiUser, SignupInput } from '../api/types'
import { apiErrorFrom } from '../api/client'
import { updateProfile as saveProfile } from '../services/auth'
import * as authService from '../services/auth'

export const useAuthStore = defineStore('auth', () => {
  const currentUser = ref<ApiUser | null>(null)
  const initialized = ref(false)
  const loading = ref(false)
  const error = ref('')
  let initializing: Promise<void> | null = null

  const sessionEmail = computed(() => currentUser.value?.email ?? null)
  const sessionRole = computed(() => currentUser.value?.role ?? null)
  const isLoggedIn = computed(() => currentUser.value !== null)

  async function ensureInitialized(): Promise<void> {
    if (initialized.value) return
    if (initializing) return initializing
    initializing = (async () => {
      try {
        currentUser.value = await authService.getCurrentUser()
      } catch (unknownError: unknown) {
        const apiError = apiErrorFrom(unknownError)
        if (apiError.status !== 401) error.value = apiError.message
        currentUser.value = null
      } finally {
        initialized.value = true
        initializing = null
      }
    })()
    return initializing
  }

  async function retryCurrentUser(): Promise<void> {
    initialized.value = false
    error.value = ''
    await ensureInitialized()
  }

  async function login(email: string, password: string): Promise<void> {
    loading.value = true
    error.value = ''
    try {
      currentUser.value = await authService.login(email, password)
      initialized.value = true
    } catch (unknownError: unknown) {
      const apiError = apiErrorFrom(unknownError)
      error.value = apiError.status === 401
        ? 'Incorrect email or password'
        : apiError.status === 403
          ? 'No access'
          : apiError.status >= 500
            ? 'The service is temporarily unavailable. Please try again.'
            : apiError.message
      throw apiError
    } finally {
      loading.value = false
    }
  }

  async function signup(input: SignupInput): Promise<void> {
    loading.value = true
    error.value = ''
    try {
      currentUser.value = await authService.signup(input)
      initialized.value = true
    } catch (unknownError: unknown) {
      const apiError = apiErrorFrom(unknownError)
      error.value = apiError.status === 403
        ? 'No access'
        : apiError.status >= 500
          ? 'The service is temporarily unavailable. Please try again.'
          : apiError.message
      throw apiError
    } finally {
      loading.value = false
    }
  }

  async function logout(): Promise<void> {
    loading.value = true
    try {
      await authService.logout()
    } finally {
      clearSession()
      loading.value = false
    }
  }

  async function updateProfile(profile: { name: string; licensePlate?: string; carModel?: string }): Promise<void> {
    if (!currentUser.value) throw new Error('You must be logged in to edit your profile.')
    loading.value = true
    try {
      currentUser.value = await saveProfile(profile)
    } finally {
      loading.value = false
    }
  }

  function clearSession(): void {
    currentUser.value = null
    initialized.value = true
  }

  function updateUser(user: ApiUser): void {
    currentUser.value = user
  }

  return {
    currentUser,
    sessionEmail,
    sessionRole,
    isLoggedIn,
    initialized,
    loading,
    error,
    ensureInitialized,
    retryCurrentUser,
    login,
    signup,
    logout,
    updateProfile,
    clearSession,
    updateUser,
  }
})
