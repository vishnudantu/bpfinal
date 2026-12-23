// Shared types and utilities between client and server
// Re-export from auth-core to maintain single source of truth

export {
  SESSION_COOKIE_NAME,
  SESSION_DURATION_SECONDS,
  SESSION_DURATION_MS,
  type SessionPayload,
  type SessionTokenClaims,
} from './auth-core'

export interface JWTPayload {
  userId: string
  email: string
  tenantId: string
  role: string
  iat: number
  exp: number
}

export const JWT_EXPIRES_IN = '7d'

export function hasPermission(permissions: string[], required: string | string[]): boolean {
  const requiredPermissions = Array.isArray(required) ? required : [required]
  return requiredPermissions.every((permission) => permissions.includes(permission))
}

export function hasRole(roles: string[], required: string | string[]): boolean {
  const requiredRoles = Array.isArray(required) ? required : [required]
  return requiredRoles.some((role) => roles.includes(role))
}
