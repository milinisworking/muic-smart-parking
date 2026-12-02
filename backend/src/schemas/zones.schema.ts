import { z } from 'zod'

export const zoneIdParamSchema = z.object({
  id: z.string().regex(/^\d+$/, 'Invalid zone id').max(9),
})
