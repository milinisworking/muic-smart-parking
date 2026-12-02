import { isPgError, query, withTransaction } from '../db/pool.js'

export type DbRole = 'DRIVER' | 'OPERATOR' | 'ADMIN' | 'SYSTEM'

export interface UserRow {
  user_id: number
  full_name: string
  email: string
  role: DbRole
  password_hash: string | null
  is_active: boolean
  plate_number: string | null
  car_model: string | null
}

const USER_SELECT = `
  SELECT u.user_id, u.full_name, u.email, u.role, u.password_hash, u.is_active,
         v.plate_number, v.model AS car_model
    FROM app_user u
    LEFT JOIN LATERAL (
      SELECT plate_number, model FROM vehicle
       WHERE owner_id = u.user_id ORDER BY vehicle_id LIMIT 1
    ) v ON TRUE`

export class DuplicateError extends Error {}

export async function findUserByEmail(email: string): Promise<UserRow | undefined> {
  const rows = await query<UserRow>(`${USER_SELECT} WHERE lower(u.email) = lower($1)`, [email])
  return rows[0]
}

export async function findUserById(id: number): Promise<UserRow | undefined> {
  const rows = await query<UserRow>(`${USER_SELECT} WHERE u.user_id = $1`, [id])
  return rows[0]
}

export interface NewDriver {
  name: string
  email: string
  passwordHash: string
  licensePlate?: string | undefined
  carModel?: string | undefined
}

// Vehicle columns without a value in the API are filled with 'Unknown' to satisfy the NOT NULL schema.
async function insertVehicle(
  client: { query: (text: string, params: unknown[]) => Promise<unknown> },
  ownerId: number,
  plate: string,
  model: string | undefined,
): Promise<void> {
  await client.query(
    `INSERT INTO vehicle (owner_id, plate_number, plate_province, make, model, color)
     VALUES ($1, $2, 'Unknown', 'Unknown', $3, 'Unknown')`,
    [ownerId, plate, model || 'Unknown'],
  )
}

export async function createDriver(input: NewDriver): Promise<number> {
  try {
    return await withTransaction(async (client) => {
      const result = await client.query<{ user_id: number }>(
        `INSERT INTO app_user (full_name, email, role, affiliation, password_hash)
         VALUES ($1, $2, 'DRIVER', 'STUDENT', $3) RETURNING user_id`,
        [input.name, input.email, input.passwordHash],
      )
      const userId = result.rows[0]!.user_id
      if (input.licensePlate) await insertVehicle(client, userId, input.licensePlate, input.carModel)
      return userId
    })
  } catch (error) {
    if (isPgError(error, '23505')) throw new DuplicateError()
    throw error
  }
}

export interface ProfileUpdate {
  name: string
  licensePlate?: string | undefined
  carModel?: string | undefined
}

export async function updateProfile(userId: number, input: ProfileUpdate): Promise<void> {
  try {
    await withTransaction(async (client) => {
      await client.query('UPDATE app_user SET full_name = $2 WHERE user_id = $1', [userId, input.name])
      const existing = await client.query<{ vehicle_id: number }>(
        'SELECT vehicle_id FROM vehicle WHERE owner_id = $1 ORDER BY vehicle_id LIMIT 1',
        [userId],
      )
      const vehicleId = existing.rows[0]?.vehicle_id
      if (vehicleId !== undefined) {
        await client.query(
          `UPDATE vehicle SET plate_number = COALESCE($2, plate_number), model = COALESCE($3, model)
            WHERE vehicle_id = $1`,
          [vehicleId, input.licensePlate || null, input.carModel || null],
        )
      } else if (input.licensePlate) {
        await insertVehicle(client, userId, input.licensePlate, input.carModel)
      }
    })
  } catch (error) {
    if (isPgError(error, '23505')) throw new DuplicateError()
    throw error
  }
}
