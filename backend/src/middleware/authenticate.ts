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

// The per-tab Bearer token wins over the cookie: the cookie is shared by all tabs of a browser and holds
// whoever logged in last, so preferring it would let one tab's login take over another tab's account.
function extractToken(cookies: Record<string, string> | undefined, authorization: string | undefined): string | undefined {
  const bearer = /^Bearer (.+)$/i.exec(authorization ?? '')?.[1]
  if (bearer) return bearer
  return cookies?.[SESSION_COOKIE]
}

export const authenticate: RequestHandler = async (req, _res, next) => {
  const token = extractToken(req.cookies as Record<string, string> | undefined, req.headers.authorization)
  const userId = token ? verifyToken(token) : undefined
  const user = userId !== undefined ? await authRepo.findUserById(userId) : undefined
  if (!user || !user.is_active) throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication required')
  req.user = user
  next()
}
