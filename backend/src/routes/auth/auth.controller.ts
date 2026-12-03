import type { Request, RequestHandler, Response } from 'express'
import { getEnv } from '../../config/env.js'
import { loginSchema, profileSchema, signupSchema } from '../../schemas/auth.schema.js'
import * as service from './auth.service.js'

export const SESSION_COOKIE = 'parkly_session'

// The token is set as a cookie AND returned in the body. The frontend keeps the body token per browser tab
// (sessionStorage) and sends it as a Bearer header, which authenticate() prefers over the cookie. Cookies are
// shared by every tab, so without this a second login in another tab would take over the first tab's account.
function setSession(res: Response, userId: number): string {
  const token = service.issueToken(userId)
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: getEnv().COOKIE_SECURE,
    maxAge: service.SESSION_TTL_SECONDS * 1000,
    path: '/',
  })
  return token
}

export const signup: RequestHandler = async (req, res) => {
  const input = signupSchema.parse(req.body)
  const { user, userId } = await service.signup(input)
  const token = setSession(res, userId)
  res.status(201).json({ user, token })
}

export const login: RequestHandler = async (req, res) => {
  const input = loginSchema.parse(req.body)
  const { user, userId } = await service.login(input)
  const token = setSession(res, userId)
  res.json({ user, token })
}

// Also returns a token: a tab opened after login has no token of its own and is identified by the shared
// cookie (whoever logged in last). Keeping this token pins the tab to that user, so a later login in another
// tab cannot silently switch it to a different account.
export const me: RequestHandler = (req: Request, res) => {
  res.json({ user: service.toApiUser(req.user!), token: service.issueToken(req.user!.user_id) })
}

export const updateMe: RequestHandler = async (req, res) => {
  const input = profileSchema.parse(req.body)
  const user = await service.updateProfile(req.user!.user_id, input)
  res.json({ user })
}

export const logout: RequestHandler = (_req, res) => {
  res.clearCookie(SESSION_COOKIE, { path: '/' })
  res.status(204).end()
}
