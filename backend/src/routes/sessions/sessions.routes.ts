import { Router } from 'express'
import { asyncHandler } from '../../middleware/asyncHandler.js'
import { authenticate } from '../../middleware/authenticate.js'
import { authorize } from '../../middleware/authorize.js'
import * as controller from './sessions.controller.js'

// Every route acts on the logged-in driver's own session; there is no session id in the URL to tamper with.
export const sessionsRouter = Router()

sessionsRouter.use(asyncHandler(authenticate), authorize('driver'))
sessionsRouter.get('/current', asyncHandler(controller.current))
sessionsRouter.post('/', asyncHandler(controller.start))
sessionsRouter.post('/current/stop', asyncHandler(controller.stop))
sessionsRouter.post('/current/confirm-payment', asyncHandler(controller.confirmPayment))
