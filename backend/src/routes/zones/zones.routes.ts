import { Router } from 'express'
import { asyncHandler } from '../../middleware/asyncHandler.js'
import { authenticate } from '../../middleware/authenticate.js'
import * as controller from './zones.controller.js'

export const zonesRouter = Router()

zonesRouter.use(asyncHandler(authenticate))
zonesRouter.get('/', asyncHandler(controller.list))
zonesRouter.get('/:id', asyncHandler(controller.detail))
zonesRouter.get('/:id/spots', asyncHandler(controller.spots))
