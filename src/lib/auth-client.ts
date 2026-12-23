// Client-safe authentication utilities
// This file can be safely imported in client components

export {
  SESSION_COOKIE_NAME,
  JWT_EXPIRES_IN,
  hasPermission,
  hasRole,
  type SessionPayload,
  type JWTPayload,
} from './auth-common'

export { safeCallbackPath } from './auth-core'
