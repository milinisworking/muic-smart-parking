import { getPool } from './pool.js'

// Development helper (never run against real data).
//   npm run seed:spots        one fresh SIMULATED report for every free spot (random states, ~60% occupied)
//   npm run seed:spots:watch  the same once, then a simulated sensor heartbeat every 60 s that re-confirms each
//                             spot's latest state (no state changes) so demo data stays fresh while it runs.
//                             Stop it (Ctrl+C) and the data turns Stale after 10 minutes, as the rules require.
// Spots held by a session are always skipped, so these scripts never release a session.
const share = Number(process.env.SPOT_OCCUPIED_SHARE ?? '0.6')
if (!Number.isFinite(share) || share < 0 || share > 1) {
  throw new Error('SPOT_OCCUPIED_SHARE must be a number between 0 and 1')
}
const watch = process.argv.includes('--watch')
const intervalSeconds = Number(process.env.SPOT_REFRESH_SECONDS ?? '60')

type Row = { zone_code: string; accepted: number; rejected: number }

function print(prefix: string, rows: Row[]): void {
  const summary = rows.map((row) => `${row.zone_code} ${row.accepted} accepted / ${row.rejected} rejected`).join(', ')
  console.log(`${new Date().toLocaleTimeString()} ${prefix}: ${summary || 'nothing to report'}`)
}

const seeded = await getPool().query<Row>('SELECT zone_code, accepted, rejected FROM simulate_spot_reports(now(), $1)', [share])
print('simulated spot reports', seeded.rows)
console.log(`About ${Math.round(share * 100)}% of spots reported occupied.`)

if (!watch) {
  console.log('Data is fresh for 10 minutes. Use npm run seed:spots:watch to keep it fresh.')
  await getPool().end()
} else {
  console.log(`Re-confirming every spot's latest state every ${intervalSeconds} s. Press Ctrl+C to stop.`)
  setInterval(() => {
    getPool()
      .query<Row>('SELECT zone_code, accepted, rejected FROM refresh_spot_reports(now())')
      .then((result) => print('sensor heartbeat', result.rows))
      .catch((error: unknown) => console.error('heartbeat failed:', error))
  }, intervalSeconds * 1000)
}
