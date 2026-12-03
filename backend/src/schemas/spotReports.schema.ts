import { z } from 'zod'

const zoneId = z.string().regex(/^\d{1,9}$/, 'Invalid zone id')

// Shape checks only. Authorisation, future time and out-of-order are decided by the database trigger.
export const createSpotReportSchema = z.object({
  zoneId,
  sectionId: z.string().regex(/^[A-Z][A-Z0-9]{0,3}$/, 'Invalid section'),
  spotNumber: z.number().int('Must be a whole number').min(1, 'Invalid spot number').max(999, 'Invalid spot number'),
  available: z.boolean({ required_error: 'Choose Available or Occupied', invalid_type_error: 'Choose Available or Occupied' }),
  observedAt: z.string().datetime({ offset: true, message: 'Must be an ISO-8601 timestamp' }).optional(),
})

export const listSpotReportsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
  zoneId: zoneId.optional(),
  status: z.enum(['accepted', 'rejected']).optional(),
})

export type CreateSpotReportInput = z.infer<typeof createSpotReportSchema>
export type ListSpotReportsQuery = z.infer<typeof listSpotReportsQuerySchema>
