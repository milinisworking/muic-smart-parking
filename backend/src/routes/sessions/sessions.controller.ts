import type { RequestHandler } from 'express'
import { startSessionSchema } from '../../schemas/sessions.schema.js'
import * as service from './sessions.service.js'

export const current: RequestHandler = async (req, res) => {
  res.json({ session: await service.currentSession(req.user!.user_id) })
}

export const start: RequestHandler = async (req, res) => {
  const input = startSessionSchema.parse(req.body)
  res.status(201).json({ session: await service.startSession(req.user!.user_id, input) })
}

export const stop: RequestHandler = async (req, res) => {
  res.json({ session: await service.stopSession(req.user!.user_id) })
}

export const confirmPayment: RequestHandler = async (req, res) => {
  res.json({ session: await service.confirmPayment(req.user!.user_id) })
}
