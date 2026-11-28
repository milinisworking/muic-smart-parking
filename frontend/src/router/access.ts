import type { UserRole } from '../api/types'

export function routeAccess(
  path: string,
  role: UserRole | null,
): true | string {
  const isPublic = path === '/login' || path === '/signup'
  const isOperator = path.startsWith('/operator/')
  if (!role) return isPublic ? true : '/login'
  if (isPublic) return role === 'operator' ? '/operator/update' : '/zones'
  if (role === 'operator' && !isOperator) return '/operator/update'
  if (role === 'driver' && isOperator) return '/zones'
  return true
}
