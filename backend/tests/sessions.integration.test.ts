import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// Runs against a REAL PostgreSQL database. It rebuilds the schema from database/01..04 each run, so it
// refuses any database whose name does not end in "_test". Enable it with TEST_DATABASE_URL, e.g.
//   docker exec muic-parking-db createdb -U parking_admin parking_test
//   TEST_DATABASE_URL=postgresql://parking_admin:change_me_locally@localhost:5434/parking_test npm run test:integration
const testDatabaseUrl = process.env.TEST_DATABASE_URL

const SQL_FILES = ['01_schema.sql', '02_rules.sql', '03_seed.sql', '04_spots_sessions.sql', '05_demo_fee_free_minutes.sql']

describe.skipIf(!testDatabaseUrl)('sessions against a real database', () => {
  let admin: pg.Pool
  let app: import('express').Express
  let issueToken: (userId: number) => string
  let closeAppPool: () => Promise<void>
  let zoneId: number
  let operatorId: number
  const driverIds: number[] = []

  const reportSpot = (slotCode: string, state: 'AVAILABLE' | 'OCCUPIED') =>
    admin.query(
      `INSERT INTO spot_report (slot_id, reported_by, reported_state, observed_at, source)
       SELECT slot_id, $1, $2, now(), 'TEST_FIXTURE' FROM parking_slot WHERE zone_id = $3 AND slot_code = $4`,
      [operatorId, state, zoneId, slotCode],
    )
  const reserve = (driverId: number, spotId: string) =>
    request(app).post('/api/sessions').set('Authorization', `Bearer ${issueToken(driverId)}`).send({ zoneId: String(zoneId), spotId })
  const openSessions = async (where: string, value: unknown) =>
    Number((await admin.query(`SELECT count(*) FROM parking_session WHERE status <> 'COMPLETED' AND ${where} = $1`, [value])).rows[0].count)

  beforeAll(async () => {
    const dbName = new URL(testDatabaseUrl!).pathname.slice(1)
    if (!dbName.endsWith('_test')) throw new Error(`Refusing to rebuild "${dbName}": TEST_DATABASE_URL must name a *_test database`)

    admin = new pg.Pool({ connectionString: testDatabaseUrl, max: 2 })
    for (const file of SQL_FILES) {
      const path = fileURLToPath(new URL(`../../database/${file}`, import.meta.url))
      await admin.query(readFileSync(path, 'utf8'))
    }
    // The schema sets search_path at database level; new connections pick it up.
    await admin.end()
    admin = new pg.Pool({ connectionString: testDatabaseUrl, max: 2 })

    zoneId = (await admin.query("SELECT zone_id FROM parking_zone WHERE zone_code = 'PHY'")).rows[0].zone_id
    operatorId = (await admin.query("SELECT user_id FROM app_user WHERE email = 'wanchai.tho@muic-parking.mock'")).rows[0].user_id
    for (const name of ['race-a', 'race-b']) {
      const inserted = await admin.query(
        `INSERT INTO app_user (full_name, email, role, affiliation) VALUES ($1, $2, 'DRIVER', 'STUDENT') RETURNING user_id`,
        [name, `${name}@integration.test`],
      )
      driverIds.push(inserted.rows[0].user_id)
    }

    process.env.DATABASE_URL = testDatabaseUrl
    ;({ issueToken } = await import('../src/routes/auth/auth.service.js'))
    const { createApp } = await import('../src/app.js')
    const { getPool } = await import('../src/db/pool.js')
    app = createApp()
    closeAppPool = () => getPool().end()
  }, 120_000)

  afterAll(async () => {
    await closeAppPool?.()
    await admin?.end()
  })

  it('two drivers reserving the same spot at the same time: exactly one wins', async () => {
    await reportSpot('B-10', 'AVAILABLE')
    const [a, b] = await Promise.all([reserve(driverIds[0]!, 'B-10'), reserve(driverIds[1]!, 'B-10')])

    expect([a.status, b.status].sort()).toEqual([201, 409])
    const loser = a.status === 409 ? a : b
    expect(loser.body.error.code).toBe('SPOT_TAKEN')
    const slotId = (await admin.query("SELECT slot_id FROM parking_slot WHERE zone_id = $1 AND slot_code = 'B-10'", [zoneId])).rows[0].slot_id
    expect(await openSessions('slot_id', slotId)).toBe(1)

    const spots = await request(app).get(`/api/zones/${zoneId}/spots`).set('Authorization', `Bearer ${issueToken(driverIds[0]!)}`)
    expect(spots.body.spots.find((spot: { id: string }) => spot.id === 'B-10').status).toBe('in_session')
  })

  it('one driver reserving two spots at the same time: exactly one session is created', async () => {
    const driver = driverIds[0]!
    const holder = await admin.query("SELECT 1 FROM parking_session WHERE driver_id = $1 AND status <> 'COMPLETED'", [driver])
    const racer = holder.rowCount ? driverIds[1]! : driver
    // The B-10 race winner already holds a session; use the other driver, who has none.
    await reportSpot('C-01', 'AVAILABLE')
    await reportSpot('C-02', 'AVAILABLE')
    const results = await Promise.all([reserve(racer, 'C-01'), reserve(racer, 'C-02')])

    expect(results.map((r) => r.status).sort()).toEqual([201, 409])
    expect(results.find((r) => r.status === 409)!.body.error.code).toBe('SESSION_EXISTS')
    expect(await openSessions('driver_id', racer)).toBe(1)
  })

  it('twenty drivers racing for one spot: exactly one session, nineteen SPOT_TAKEN', async () => {
    const racers: number[] = []
    for (let i = 0; i < 20; i += 1) {
      const inserted = await admin.query(
        `INSERT INTO app_user (full_name, email, role, affiliation) VALUES ($1, $2, 'DRIVER', 'STUDENT') RETURNING user_id`,
        [`crowd-${i}`, `crowd-${i}@integration.test`],
      )
      racers.push(inserted.rows[0].user_id)
    }
    await reportSpot('A-30', 'AVAILABLE')
    const results = await Promise.all(racers.map((driver) => reserve(driver, 'A-30')))

    expect(results.filter((r) => r.status === 201)).toHaveLength(1)
    expect(results.filter((r) => r.status === 409 && r.body.error.code === 'SPOT_TAKEN')).toHaveLength(19)
    const slotId = (await admin.query("SELECT slot_id FROM parking_slot WHERE zone_id = $1 AND slot_code = 'A-30'", [zoneId])).rows[0].slot_id
    expect(await openSessions('slot_id', slotId)).toBe(1)
  })

  it('a rejected spot report (unassigned operator) changes nothing a driver sees', async () => {
    const adtOperator = (await admin.query("SELECT user_id FROM app_user WHERE email = 'somchai.boo@muic-parking.mock'")).rows[0].user_id
    const res = await request(app).post('/api/operator/spot-reports').set('Authorization', `Bearer ${issueToken(adtOperator)}`)
      .send({ zoneId: String(zoneId), sectionId: 'A', spotNumber: 30, available: true })
    expect(res.status).toBe(201)
    expect(res.body.report).toMatchObject({ verdict: 'Rejected', reasonCode: 'REJECTED_UNAUTHORISED', releasedSessionId: null })
    const spots = await request(app).get(`/api/zones/${zoneId}/spots`).set('Authorization', `Bearer ${issueToken(driverIds[0]!)}`)
    expect(spots.body.spots.find((spot: { id: string }) => spot.id === 'A-30').status).toBe('in_session')
  })

  it('an operator Available report ends the session; the driver then has no current session', async () => {
    const driver = driverIds[1]!
    const current = await request(app).get('/api/sessions/current').set('Authorization', `Bearer ${issueToken(driver)}`)
    const spotId: string = current.body.session.spotId
    await reportSpot(spotId, 'AVAILABLE')

    const after = await request(app).get('/api/sessions/current').set('Authorization', `Bearer ${issueToken(driver)}`)
    expect(after.body.session).toBeNull()
    const closed = await admin.query(
      "SELECT completion, completed_by FROM parking_session WHERE driver_id = $1 ORDER BY session_id DESC LIMIT 1", [driver])
    expect(closed.rows[0]).toEqual({ completion: 'OPERATOR_RELEASED', completed_by: operatorId })
  })

  it('the report log keeps an operator rejected report under "All" after a simulated sensor heartbeat', async () => {
    const auth = `Bearer ${issueToken(operatorId)}`
    const rejected = await request(app).post('/api/operator/spot-reports').set('Authorization', auth)
      .send({ zoneId: String(zoneId), sectionId: 'C', spotNumber: 5, available: true,
              observedAt: new Date(Date.now() + 3_600_000).toISOString() })
    expect(rejected.body.report).toMatchObject({ verdict: 'Rejected', reasonCode: 'REJECTED_FUTURE_TIMESTAMP' })

    // The simulated feed (npm run seed:spots / seed:spots:watch) adds many accepted reports afterwards.
    const simulated = await admin.query('SELECT sum(accepted)::int AS n FROM simulate_spot_reports(now())')
    expect(simulated.rows[0].n).toBeGreaterThan(10)

    const all = await request(app).get('/api/operator/spot-reports?page=1&pageSize=10').set('Authorization', auth)
    expect(all.status).toBe(200)
    expect(all.body.reports[0].id).toBe(rejected.body.report.id)
    const manualVisible = Number((await admin.query(
      `SELECT count(*) FROM spot_report r JOIN parking_slot s USING (slot_id)
        WHERE r.source = 'OPERATOR_MANUAL'
          AND (r.reported_by = $1 OR s.zone_id IN (SELECT zone_id FROM operator_zone_assignment WHERE user_id = $1))`,
      [operatorId])).rows[0].count)
    expect(all.body.total).toBe(manualVisible)

    const onlyRejected = await request(app).get('/api/operator/spot-reports?page=1&pageSize=10&status=rejected').set('Authorization', auth)
    expect(onlyRejected.body.reports[0].id).toBe(rejected.body.report.id)
  })
})
