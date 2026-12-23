import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { createSession, getUserWithPermissions, verifyPassword } from '@/lib/auth-server'
import { loginAttemptKey, loginRateLimiter, type AuthRateLimiter } from '@/lib/auth-security'
import { ApiError, errorResponse, parseJsonBody } from '@/lib/api-server'
import { createMfaChallenge, setMfaChallengeCookie } from '@/lib/mfa-challenge'
import { PLATFORM_ADMIN_ROLE, runAsVerifiedUser, runWithTenantScope } from '@/lib/tenant-context'
import { parseTrustedHosts, resolveTenantHost, type TenantHostResolution, type TrustedHostConfig } from '@/lib/tenant-host'

type HostResolution = TenantHostResolution

const loginSchema = z.object({
  email: z.string().trim().email().max(320).transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(1024),
}).strict()

export interface LoginDependencies {
  limiter?: AuthRateLimiter
  /** Overrides the configured application domains. Tests use this to avoid env coupling. */
  trustedHosts?: readonly string[]
}

const GENERIC_CREDENTIAL_ERROR = 'Invalid email or password'

function currentTrustedHostConfig(): TrustedHostConfig {
  return { hosts: parseTrustedHosts(process.env.TRUSTED_HOSTS) }
}

/** The same status and message for every failed sign-in, so responses reveal nothing. */
function rejected(headers: Record<string, string> = {}): NextResponse {
  return NextResponse.json({ success: false, error: GENERIC_CREDENTIAL_ERROR }, { status: 401, headers: { 'Cache-Control': 'no-store', ...headers } })
}

export function createLoginHandler({ limiter = loginRateLimiter, trustedHosts }: LoginDependencies = {}) {
  return async function login(request: NextRequest): Promise<NextResponse> {
    try {
      const input = loginSchema.parse(await parseJsonBody(request))
      const attemptKey = loginAttemptKey(request, input.email)
      const rateLimit = await limiter.check(attemptKey)
      if (!rateLimit.allowed) {
        return NextResponse.json(
          { success: false, error: 'Too many login attempts. Try again later.' },
          { status: 429, headers: { 'Retry-After': String(rateLimit.retryAfterSeconds), 'Cache-Control': 'no-store' } },
        )
      }

      // Which tenant, if any, this request is for. Derived from the validated Host only, never
      // from the request body, and resolved against the database below.
      const host = resolveTenantHost(request.headers.get('host'), { hosts: trustedHosts ?? currentTrustedHostConfig().hosts })

      // Everything read before a session exists is a platform table (User, Role, Tenant), so
      // all of it is read in the platform scope. The callback is async and awaits each query:
      // a Prisma promise handed straight back out would only start once the scope had ended,
      // and would then be refused as unscoped.
      const { user, tenantId } = await runWithTenantScope({ kind: 'platform' }, async () => ({
        // Only the email selects the row; the host never does. Roles are loaded here because
        // platform-administrator status is decided by role.
        user: await getUserWithPermissionsByEmail(input.email),
        tenantId: host.kind === 'tenant' ? await activeTenantId(host.subdomain) : null,
      }))

      // Resolve the password first, with the same work done whether or not the user exists,
      // so timing does not reveal which emails are registered.
      const validPassword = await verifyPassword(input.password, user?.passwordHash ?? DUMMY_PASSWORD_HASH)
      // Evaluated on its own line: it is async, and an un-awaited result would be truthy.
      const authorised = user ? isAuthorisedForHost(user, host, tenantId) : false

      if (!user || !user.isActive || !validPassword || !authorised) {
        await limiter.fail(attemptKey)
        return rejected()
      }

      // The password was right and the host authorises this user. If MFA is on, no session is
      // issued yet: instead a short-lived, single-use challenge is issued, and the session is
      // only created once the second factor is verified at /api/auth/mfa. The response never
      // identifies the account.
      if (user.mfaEnabled) {
        await limiter.succeed(attemptKey)
        const challengeId = createMfaChallenge(user.id)
        await setMfaChallengeCookie(challengeId)
        return NextResponse.json(
          { success: false, error: 'Verification code required', mfaRequired: true },
          { status: 401, headers: { 'Cache-Control': 'no-store' } },
        )
      }

      // The password has been verified, so this runs as that one account. It reaches the
      // account's own row and nothing else; createSession establishes the same scope itself.
      await runAsVerifiedUser(user.id, async () => {
        await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } })
      })
      await createSession({ userId: user.id })
      await limiter.succeed(attemptKey)
      return NextResponse.json({
        success: true,
        // The tenant is reported from the user record, never echoed back from the request.
        user: { id: user.id, email: user.email, fullName: user.fullName, tenantId: user.tenantId },
      }, { headers: { 'Cache-Control': 'no-store' } })
    } catch (error: unknown) {
      return errorResponse(error instanceof ApiError || error instanceof z.ZodError ? error : new Error('Login failed'))
    }
  }
}

/*
 * Loads a user together with the roles that are active right now. Platform-administrator
 * status is decided by role, so the login flow needs roles and not just the user row.
 */
async function getUserWithPermissionsByEmail(email: string) {
  const found = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  if (!found) return null
  return getUserWithPermissions(found.id)
}

/*
 * The id of the active tenant named by a host label, or null when the label is unknown or the
 * tenant has been deactivated. Must be called inside the platform scope: Tenant is a platform
 * table and is refused from any other scope.
 */
async function activeTenantId(slug: string): Promise<string | null> {
  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true, isActive: true } })
  return tenant?.isActive ? tenant.id : null
}

/*
 * Decides whether `user` may sign in on the host this request was sent to.
 *
 *  - A platform administrator (platform role, no tenant) may sign in on a platform domain.
 *  - A tenant user may sign in only on the subdomain of an active tenant they belong to.
 *  - Every other combination is refused: unknown host, someone else's tenant, a tenant
 *    user on the platform apex, or a tenant that has been deactivated.
 *
 * Tenancy is taken from the user record and from the Tenant table, never from the request.
 * `activeTenantId` is the tenant the host resolved to, read in the platform scope by the caller.
 */
function isAuthorisedForHost(
  user: { tenantId: string | null; roles: readonly string[] },
  host: HostResolution,
  activeTenantId: string | null,
): boolean {
  const isPlatformAdmin = user.roles.includes(PLATFORM_ADMIN_ROLE)

  if (host.kind === 'platform') return user.tenantId === null && isPlatformAdmin
  if (host.kind !== 'tenant') return false

  // The host named a tenant label: an unknown or disabled label authorises nobody.
  return activeTenantId !== null && user.tenantId !== null && user.tenantId === activeTenantId
}

/**
 * A hash of a random, never-registered password. Compared when the email is unknown so that
 * a failed sign-in for a missing account costs the same bcrypt work as a wrong password.
 */
const DUMMY_PASSWORD_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKcEeO7ZBpUuUPYtRXbGJEcUq0BEyZAm9JzOm'
