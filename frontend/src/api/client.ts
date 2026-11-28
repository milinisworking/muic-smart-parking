import axios, {
  AxiosError,
  type AxiosInstance,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from 'axios'
import type { ApiErrorPayload } from './types'
import { ref } from 'vue'

declare module 'axios' {
  interface AxiosRequestConfig {
    _retry?: boolean
  }
}

export class ApiError extends Error implements ApiErrorPayload {
  readonly code: string
  readonly status: number
  readonly fields?: Record<string, string>

  constructor(payload: ApiErrorPayload) {
    super(payload.message)
    this.name = 'ApiError'
    this.code = payload.code
    this.status = payload.status
    this.fields = payload.fields
  }
}

const TOKEN_KEY = 'parkly-api-token'
let unauthorizedHandler: (() => void) | undefined
let networkHandler: ((online: boolean) => void) | undefined
export const networkOnline = ref(true)

export function normalizeApiError(payload: unknown, status: number, fallbackMessage = 'Request failed'): ApiError {
  if (typeof payload === 'object' && payload !== null) {
    const data = payload as Record<string, unknown>
    const errorData = typeof data.error === 'object' && data.error !== null
      ? data.error as Record<string, unknown>
      : data
    const fields = typeof errorData.fields === 'object' && errorData.fields !== null
      ? Object.fromEntries(
          Object.entries(errorData.fields).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
        )
      : undefined
    return new ApiError({
      code: typeof errorData.code === 'string' ? errorData.code : `HTTP_${status || 'NETWORK'}`,
      message: typeof errorData.message === 'string' ? errorData.message : fallbackMessage,
      status,
      fields,
    })
  }
  return new ApiError({
    code: status ? `HTTP_${status}` : 'NETWORK_ERROR',
    message: status ? 'The request could not be completed.' : 'Network connection unavailable.',
    status,
  })
}

function normalizeError(error: AxiosError<unknown>): ApiError {
  return normalizeApiError(error.response?.data, error.response?.status ?? 0, error.message)
}

function tokenFromStorage(): string | null {
  return sessionStorage.getItem(TOKEN_KEY)
}

export function saveApiToken(token: string | null): void {
  if (token) sessionStorage.setItem(TOKEN_KEY, token)
  else sessionStorage.removeItem(TOKEN_KEY)
}

export function setUnauthorizedHandler(handler: () => void): void {
  unauthorizedHandler = handler
}

export function setNetworkHandler(handler: (online: boolean) => void): void {
  networkHandler = (online) => {
    networkOnline.value = online
    handler(online)
  }
}

export const apiClient: AxiosInstance = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  timeout: 10_000,
  withCredentials: true,
  headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
})

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = tokenFromStorage()
  if (token) config.headers.set('Authorization', `Bearer ${token}`)
  return config
})

apiClient.interceptors.response.use(
  (response) => {
    networkHandler?.(true)
    return response
  },
  async (unknownError: unknown) => {
    const error = axios.isAxiosError(unknownError) ? unknownError as AxiosError<unknown> : null
    if (!error) throw unknownError

    const config = error.config
    const isGet = config?.method?.toLowerCase() === 'get'
    if (!error.response && isGet && config && !config._retry) {
      config._retry = true
      await new Promise((resolve) => window.setTimeout(resolve, 350))
      try {
        const response = await apiClient.request(config)
        networkHandler?.(true)
        return response
      } catch (retryError: unknown) {
        const normalized = axios.isAxiosError(retryError) ? normalizeError(retryError) : retryError
        networkHandler?.(false)
        throw normalized
      }
    }

    const normalized = normalizeError(error)
    if (normalized.status === 401) {
      saveApiToken(null)
      unauthorizedHandler?.()
    }
    if (normalized.status === 0) networkHandler?.(false)
    throw normalized
  },
)

export function apiErrorFrom(error: unknown): ApiError {
  if (error instanceof ApiError) return error
  if (axios.isAxiosError(error)) return normalizeError(error as AxiosError<unknown>)
  return new ApiError({ code: 'UNEXPECTED_ERROR', message: 'Something went wrong. Please try again.', status: 0 })
}

export function apiRequest<T>(config: AxiosRequestConfig): Promise<T> {
  return apiClient.request<T>(config).then((response) => response.data)
}
