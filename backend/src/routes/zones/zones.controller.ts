import type { RequestHandler } from 'express'
import { HttpError } from '../../middleware/errorHandler.js'
import { zoneIdParamSchema } from '../../schemas/zones.schema.js'
import * as service from './zones.service.js'

export const list: RequestHandler = async (_req, res) => {
  res.json(await service.listZones())
}

export const detail: RequestHandler = async (req, res) => {
  const parsed = zoneIdParamSchema.safeParse(req.params)
  const result = parsed.success ? await service.getZone(Number(parsed.data.id)) : undefined
  if (!result) throw new HttpError(404, 'ZONE_NOT_FOUND', 'Parking zone not found')
  res.json(result)
}

export const spots: RequestHandler = async (req, res) => {
  const parsed = zoneIdParamSchema.safeParse(req.params)
  const result = parsed.success ? await service.getZoneSpots(Number(parsed.data.id), req.user!.user_id) : undefined
  if (!result) throw new HttpError(404, 'ZONE_NOT_FOUND', 'Parking zone not found')
  res.json(result)
}
