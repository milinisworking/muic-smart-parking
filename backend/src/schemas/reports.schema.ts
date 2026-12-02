import { z } from 'zod'

const zoneId = z.string().regex(/^\d{1,9}$/, 'Invalid zone id')

// The accepted/rejected decision (range, future time, ordering, authorisation) is made by the database trigger.
export const createReportSchema = z.object({
  zoneId,
  available: z.number().int('Must be a whole number').min(-2147483648).max(2147483647),
  observedAt: z.string().datetime({ offset: true, message: 'Must be an ISO-8601 timestamp' }).optional(),
  source: z.string().optional(),
})

export const listReportsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
  zoneId: zoneId.optional(),
  status: z.enum(['accepted', 'rejected']).optional(),
})

export type CreateReportInput = z.infer<typeof createReportSchema>
export type ListReportsQuery = z.infer<typeof listReportsQuerySchema>
