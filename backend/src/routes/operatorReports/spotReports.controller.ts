import type { RequestHandler } from 'express'
import { createSpotReportSchema, listSpotReportsQuerySchema } from '../../schemas/spotReports.schema.js'
import * as service from './spotReports.service.js'

export const create: RequestHandler = async (req, res) => {
  const input = createSpotReportSchema.parse(req.body)
  const report = await service.submitSpotReport(req.user!.user_id, input)
  res.status(201).json({ report })
}

export const permissions: RequestHandler = async (req, res) => {
  const zoneIds = await service.listReportableZoneIds(req.user!.user_id, req.user!.role)
  res.json({ zoneIds })
}

export const list: RequestHandler = async (req, res) => {
  const query = listSpotReportsQuerySchema.parse(req.query)
  res.json(await service.listSpotReports({ userId: req.user!.user_id, role: req.user!.role }, query))
}
