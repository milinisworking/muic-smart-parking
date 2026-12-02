import type { RequestHandler } from 'express'
import * as authRepo from '../repositories/auth.repository.js'
import { verifyToken } from '../routes/auth/auth.service.js'
import { HttpError } from './errorHandler.js'

declare module 'express-serve-static-core' {
  interface Request {
    user?: authRepo.UserRow
  }
}

const SESSION_COOKIE = 'parkly_session'

function extractToken(cookies: Record<string, string> | undefined, authorization: string | undefined): string | undefined {
  const cookie = cookies?.[SESSION_COOKIE]
  if (cookie) return cookie
  const match = /^Bearer (.+)$/i.exec(authorization ?? '')
  return match?.[1]
}

export const authenticate: RequestHandler = async (req, _res, next) => {
  const token = extractToken(req.cookies as Record<string, string> | undefined, req.headers.authorization)
  const userId = token ? verifyToken(token) : undefined
  const user = userId !== undefined ? await authRepo.findUserById(userId) : undefined
  if (!user || !user.is_active) throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication required')
  req.user = user
  next()
}
