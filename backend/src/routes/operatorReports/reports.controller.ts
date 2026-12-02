import type { RequestHandler } from 'express'
import { createReportSchema, listReportsQuerySchema } from '../../schemas/reports.schema.js'
import * as service from './reports.service.js'

export const create: RequestHandler = async (req, res) => {
  const input = createReportSchema.parse(req.body)
  const report = await service.submitReport(req.user!.user_id, input)
  res.status(201).json({ report })
}

export const list: RequestHandler = async (req, res) => {
  const query = listReportsQuerySchema.parse(req.query)
  res.json(await service.listReports({ userId: req.user!.user_id, role: req.user!.role }, query))
}
