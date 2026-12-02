import argon2 from 'argon2'
import { getPool } from './pool.js'

// Development helper: gives every seeded mock user (except the SYSTEM gateway) a real password hash
// so the demo accounts can log in. Never run against a database with real users.
const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'demo-pass-123'

const hash = await argon2.hash(DEMO_PASSWORD)
const result = await getPool().query(
  `UPDATE app_user SET password_hash = $1
    WHERE email LIKE '%muic-parking.mock' AND role <> 'SYSTEM'`,
  [hash],
)
console.log(`Set demo password on ${result.rowCount} mock users (password: ${DEMO_PASSWORD}).`)
await getPool().end()
