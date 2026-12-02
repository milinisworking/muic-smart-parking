import type { Request, RequestHandler, Response } from 'express'
import { getEnv } from '../../config/env.js'
import { loginSchema, profileSchema, signupSchema } from '../../schemas/auth.schema.js'
import * as service from './auth.service.js'

export const SESSION_COOKIE = 'parkly_session'

function setSession(res: Response, userId: number): void {
  res.cookie(SESSION_COOKIE, service.issueToken(userId), {
    httpOnly: true,
    sameSite: 'lax',
    secure: getEnv().COOKIE_SECURE,
    maxAge: service.SESSION_TTL_SECONDS * 1000,
    path: '/',
  })
}

export const signup: RequestHandler = async (req, res) => {
  const input = signupSchema.parse(req.body)
  const { user, userId } = await service.signup(input)
  setSession(res, userId)
  res.status(201).json({ user })
}

export const login: RequestHandler = async (req, res) => {
  const input = loginSchema.parse(req.body)
  const { user, userId } = await service.login(input)
  setSession(res, userId)
  res.json({ user })
}

export const me: RequestHandler = (req: Request, res) => {
  res.json({ user: service.toApiUser(req.user!) })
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
