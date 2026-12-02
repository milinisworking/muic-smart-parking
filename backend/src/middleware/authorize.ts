import type { RequestHandler } from 'express'
import { toApiUser, type ApiRole } from '../routes/auth/auth.service.js'
import { HttpError } from './errorHandler.js'

export function authorize(...roles: ApiRole[]): RequestHandler {
  return (req, _res, next) => {
    const user = req.user
    if (!user) throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication required')
    if (!roles.includes(toApiUser(user).role)) throw new HttpError(403, 'FORBIDDEN', 'You do not have access to this resource')
    next()
  }
}
