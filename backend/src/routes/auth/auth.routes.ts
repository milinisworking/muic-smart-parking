import { Router } from 'express'
import { asyncHandler } from '../../middleware/asyncHandler.js'
import { authenticate } from '../../middleware/authenticate.js'
import * as controller from './auth.controller.js'

export const authRouter = Router()

authRouter.post('/signup', asyncHandler(controller.signup))
authRouter.post('/login', asyncHandler(controller.login))
authRouter.post('/logout', controller.logout)
authRouter.get('/me', asyncHandler(authenticate), controller.me)
authRouter.patch('/me', asyncHandler(authenticate), asyncHandler(controller.updateMe))
