import { z } from 'zod'

export const startSessionSchema = z.object({
  zoneId: z.string().regex(/^\d{1,9}$/, 'Invalid zone id'),
  spotId: z.string().regex(/^[A-Z][A-Z0-9]{0,3}-\d{1,3}$/, 'Invalid spot code'),
})

export type StartSessionInput = z.infer<typeof startSessionSchema>
