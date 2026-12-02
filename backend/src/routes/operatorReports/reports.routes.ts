import { Router } from 'express'
import { asyncHandler } from '../../middleware/asyncHandler.js'
import { authenticate } from '../../middleware/authenticate.js'
import { authorize } from '../../middleware/authorize.js'
import * as controller from './reports.controller.js'

export const reportsRouter = Router()

reportsRouter.use(asyncHandler(authenticate), authorize('operator'))
reportsRouter.post('/', asyncHandler(controller.create))
reportsRouter.get('/', asyncHandler(controller.list))
