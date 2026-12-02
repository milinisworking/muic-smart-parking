import argon2 from 'argon2'
import jwt from 'jsonwebtoken'
import { getEnv } from '../../config/env.js'
import { HttpError } from '../../middleware/errorHandler.js'
import * as repo from '../../repositories/auth.repository.js'
import type { LoginInput, ProfileInput, SignupInput } from '../../schemas/auth.schema.js'

export type ApiRole = 'driver' | 'operator'

export interface ApiUser {
  id: string
  email: string
  name: string
  role: ApiRole
  licensePlate?: string
  carModel?: string
}

export const SESSION_TTL_SECONDS = 8 * 60 * 60

export function toApiUser(row: repo.UserRow): ApiUser {
  return {
    id: String(row.user_id),
    email: row.email,
    name: row.full_name,
    role: row.role === 'DRIVER' ? 'driver' : 'operator',
    ...(row.plate_number ? { licensePlate: row.plate_number } : {}),
    ...(row.car_model ? { carModel: row.car_model } : {}),
  }
}

export function issueToken(userId: number): string {
  return jwt.sign({ sub: String(userId) }, getEnv().JWT_SECRET, { expiresIn: SESSION_TTL_SECONDS })
}

export function verifyToken(token: string): number | undefined {
  try {
    const payload = jwt.verify(token, getEnv().JWT_SECRET)
    const id = typeof payload === 'object' ? Number(payload.sub) : Number.NaN
    return Number.isInteger(id) ? id : undefined
  } catch {
    return undefined
  }
}

async function verifyPassword(hash: string | null, password: string): Promise<boolean> {
  if (!hash) return false
  try {
    return await argon2.verify(hash, password)
  } catch {
    return false // placeholder or malformed seed hashes never validate
  }
}

export async function signup(input: SignupInput): Promise<{ user: ApiUser; userId: number }> {
  if (await repo.findUserByEmail(input.email)) {
    throw new HttpError(409, 'EMAIL_TAKEN', 'An account with this email already exists', { email: 'Already registered' })
  }
  const passwordHash = await argon2.hash(input.password)
  let userId: number
  try {
    userId = await repo.createDriver({
      name: input.name,
      email: input.email,
      passwordHash,
      licensePlate: input.licensePlate,
      carModel: input.carModel,
    })
  } catch (error) {
    if (error instanceof repo.DuplicateError) {
      throw new HttpError(409, 'CONFLICT', 'Email or license plate is already registered')
    }
    throw error
  }
  const row = await repo.findUserById(userId)
  return { user: toApiUser(row!), userId }
}

export async function login(input: LoginInput): Promise<{ user: ApiUser; userId: number }> {
  const row = await repo.findUserByEmail(input.email)
  const valid = row ? await verifyPassword(row.password_hash, input.password) : false
  if (!row || !valid || !row.is_active) {
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password')
  }
  return { user: toApiUser(row), userId: row.user_id }
}

export async function updateProfile(userId: number, input: ProfileInput): Promise<ApiUser> {
  try {
    await repo.updateProfile(userId, input)
  } catch (error) {
    if (error instanceof repo.DuplicateError) {
      throw new HttpError(409, 'CONFLICT', 'License plate is already registered', { licensePlate: 'Already registered' })
    }
    throw error
  }
  const row = await repo.findUserById(userId)
  return toApiUser(row!)
}
