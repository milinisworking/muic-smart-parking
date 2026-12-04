import { Router } from 'express'
import { asyncHandler } from '../../middleware/asyncHandler.js'
import { authenticate } from '../../middleware/authenticate.js'
import { authorize } from '../../middleware/authorize.js'
import * as controller from './spotReports.controller.js'

export const spotReportsRouter = Router()

spotReportsRouter.use(asyncHandler(authenticate), authorize('operator'))
spotReportsRouter.get('/permissions', asyncHandler(controller.permissions))
spotReportsRouter.post('/', asyncHandler(controller.create))
spotReportsRouter.get('/', asyncHandler(controller.list))
