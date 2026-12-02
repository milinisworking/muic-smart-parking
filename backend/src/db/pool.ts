import pg from 'pg'
import { getEnv } from '../config/env.js'

let pool: pg.Pool | undefined

// Created lazily so importing modules (e.g. in tests) never opens a connection.
export function getPool(): pg.Pool {
  pool ??= new pg.Pool({ connectionString: getEnv().DATABASE_URL })
  return pool
}

export async function query<T extends pg.QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  const result = await getPool().query<T>(text, params)
  return result.rows
}

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export function isPgError(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === code
}
