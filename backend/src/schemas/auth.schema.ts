import { z } from 'zod'

const email = z.string().trim().toLowerCase().email('Enter a valid email address').max(254)
const optionalText = (max: number) => z.string().trim().max(max).optional()

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Password is required').max(200),
})

export const signupSchema = z.object({
  email,
  password: z.string().min(8, 'Password must be at least 8 characters').max(200),
  name: z.string().trim().min(1, 'Name is required').max(120),
  licensePlate: optionalText(20),
  carModel: optionalText(60),
})

export const profileSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  licensePlate: optionalText(20),
  carModel: optionalText(60),
})

export type LoginInput = z.infer<typeof loginSchema>
export type SignupInput = z.infer<typeof signupSchema>
export type ProfileInput = z.infer<typeof profileSchema>
