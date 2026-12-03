import cookieParser from 'cookie-parser'
import cors from 'cors'
import express, { type Express } from 'express'
import { getEnv } from './config/env.js'
import { errorHandler, notFound } from './middleware/errorHandler.js'
import { authRouter } from './routes/auth/auth.routes.js'
import { reportsRouter } from './routes/operatorReports/reports.routes.js'
import { spotReportsRouter } from './routes/operatorReports/spotReports.routes.js'
import { sessionsRouter } from './routes/sessions/sessions.routes.js'
import { zonesRouter } from './routes/zones/zones.routes.js'

export function createApp(): Express {
  const app = express()
  app.disable('x-powered-by')
  app.use(cors({ origin: getEnv().CORS_ORIGIN, credentials: true, exposedHeaders: ['Date'] }))
  app.use(express.json({ limit: '100kb' }))
  app.use(cookieParser())

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' })
  })
  app.use('/api/auth', authRouter)
  app.use('/api/zones', zonesRouter)
  app.use('/api/operator/reports', reportsRouter)
  app.use('/api/operator/spot-reports', spotReportsRouter)
  app.use('/api/sessions', sessionsRouter)

  app.use(notFound)
  app.use(errorHandler)
  return app
}
