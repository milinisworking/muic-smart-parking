import { saveApiToken } from '../api/client'
import type { ApiUser, SignupInput } from '../api/types'
import { apiAdapter } from './apiAdapter'

export async function login(email: string, password: string): Promise<ApiUser> {
  const result = await apiAdapter.login(email, password)
  saveApiToken(result.token ?? null)
  return result.user
}

export async function signup(input: SignupInput): Promise<ApiUser> {
  const result = await apiAdapter.signup(input)
  saveApiToken(result.token ?? null)
  return result.user
}

export const getCurrentUser = () => apiAdapter.me()

export const updateProfile = (input: { name: string; licensePlate?: string; carModel?: string }) =>
  apiAdapter.updateProfile(input)

export async function logout(): Promise<void> {
  try {
    await apiAdapter.logout()
  } finally {
    saveApiToken(null)
  }
}
