// Server-only exports - contains node:crypto and next/headers
import 'server-only';
import { cookies, headers } from 'next/headers';
import bcrypt from 'bcryptjs';
import { SignJWT } from 'jose';
import { prisma } from './prisma';
import type { SessionPayload } from './auth-core';
import {
  SESSION_COOKIE_NAME,
  SESSION_DURATION_MS,
  SESSION_DURATION_SECONDS,
  parseTenantBranding,
  verifySessionToken,
  getJwtSecret,
  type SessionTokenClaims,
} from './auth-core';
import { hasPermission, hasRole } from './auth-common';
import { deriveTenantScope, runAsVerifiedUser, runWithTenantScope, type TenantScope } from './tenant-context';
import { sessionAllowedOnHost, type SessionHostConfig } from './session-host';
import { parseTrustedHosts, resolveTenantHost } from './tenant-host';

// Re-export types and constants that are needed by both client and server
export type { SessionPayload } from './auth-core';
export { SESSION_COOKIE_NAME, SESSION_DURATION_MS, SESSION_DURATION_SECONDS } from './auth-core';
export { hasPermission, hasRole } from './auth-common';

const getCrypto = () => eval('require("node:crypto")');

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12)
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash)
}

export async function hashSessionToken(token: string): Promise<string> {
  const crypto = getCrypto();
  return crypto.createHash('sha256').update(token).digest('hex')
}

/**
 * Creates a server-backed session for a user whose identity has just been proven.
 *
 * Only sign-in calls this: after a correct password, or after a correct second factor. No
 * session exists yet at that point, so the two writes it makes run as the one account it was
 * called for (`runAsVerifiedUser`), which reaches that account's own row and session tokens
 * and nothing else.
 *
 * The tenant is not an input the caller may choose freely: it must already be the user's own
 * tenant (the sign-in flow has verified membership before reaching this point), and the
 * authoritative value is read from the user record rather than taken from the argument.
 */
export async function createSession(
  identity: Pick<SessionTokenClaims, 'userId'> & Partial<Pick<SessionTokenClaims, 'sessionId'>>,
): Promise<string> {
  const crypto = getCrypto();
  const sessionId = identity.sessionId ?? crypto.randomUUID()
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS)

  const token = await runAsVerifiedUser(identity.userId, async () => {
    // The tenant travels in the signed token for the client's convenience only. Authoritative
    // membership is always re-read from the database in getSession.
    const user = await prisma.user.findUnique({ where: { id: identity.userId }, select: { tenantId: true } })
    const signed = await new SignJWT({ sid: sessionId, ...(user?.tenantId ? { tenantId: user.tenantId } : {}) })
      .setProtectedHeader({ alg: 'HS256' })
      .setJti(sessionId)
      .setSubject(identity.userId)
      .setIssuedAt()
      .setExpirationTime('24h')
      .sign(getJwtSecret())

    // SessionToken has no tenant column: the tenant travels inside the signed token only.
    await prisma.sessionToken.create({
      data: {
        id: sessionId,
        userId: identity.userId,
        tokenHash: crypto.createHash('sha256').update(signed).digest('hex'),
        expiresAt,
      },
    })
    return signed
  })

  const cookieStore = await cookies()
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: SESSION_DURATION_SECONDS,
    path: '/',
  })

  return token
}

interface ResolvedSession {
  readonly session: SessionPayload
  /** Scope decided once, from live database state, alongside the session. */
  readonly scope: Exclude<TenantScope, { kind: 'none' }>
}

/**
 * The host this request was sent to, as the server received it.
 *
 * Read from the request headers, never from a forwarded header: a client controls
 * `X-Forwarded-Host` in full, so believing it would let a client choose the tenant a session
 * is used on. A reverse proxy the operator controls rewrites `Host` to the name the public
 * requested, which is the value trusted here. Null when there is no request context.
 */
async function requestHost(): Promise<string | null> {
  const headerStore = await headers()
  return headerStore.get('host')
}

async function resolveSession(): Promise<ResolvedSession | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
  if (!token) return null

  const claims = await verifySessionToken(token)
  if (!claims) return null

  const storedSession = await prisma.sessionToken.findUnique({
    where: { tokenHash: await hashSessionToken(token) },
    select: { id: true, userId: true, expiresAt: true },
  })
  if (
    !storedSession ||
    storedSession.id !== claims.sessionId ||
    storedSession.userId !== claims.userId ||
    storedSession.expiresAt.getTime() <= Date.now()
  ) return null

  // Membership is read from the database on every request. A token's tenant claim is stale
  // the moment an administrator moves or removes a user, so it is never used for access.
  const user = await getUserWithPermissions(claims.userId)
  if (!user?.isActive) return null

  const tenant = user.tenantId ? await prisma.tenant.findUnique({
    where: { id: user.tenantId },
    select: { branding: true, isActive: true },
  }) : null
  // A user whose tenant is missing or deactivated has no valid tenant membership.
  if (user.tenantId && !tenant?.isActive) return null

  // Whether the tenant has completed first-run setup, and which modules it has enabled. The
  // platform administrator has no tenant, so this is only meaningful for a tenant session.
  const profile = user.tenantId
    ? await prisma.tenantProfile.findUnique({ where: { tenantId: user.tenantId }, select: { tenantId: true, enabledModules: true } })
    : null
  const setupComplete = user.tenantId ? profile !== null : true

  const scope = deriveTenantScope({
    tenantId: user.tenantId,
    tenantActive: tenant?.isActive ?? false,
    roles: user.roles,
  })
  // A user with neither a tenant nor the platform role has nowhere to operate. Refuse rather
  // than issue an unscoped session.
  if (scope.kind === 'none') return null

  const session: SessionPayload = {
    userId: user.id,
    email: user.email,
    fullName: user.fullName,
    tenantId: user.tenantId ?? null,
    tenantBranding: tenant ? parseTenantBranding(tenant.branding) : null,
    roles: user.roles,
    permissions: user.permissions,
    tenantSetupComplete: setupComplete,
    enabledModules: profile?.enabledModules ?? [],
  }

  // The session must be valid for the HOST this request was sent to, not only for the account:
  // a session issued on one tenant's host must not be usable on another tenant's, nor a
  // tenant session on the platform's. An untrusted host, or a missing Host header, ends the
  // session: there is no host on which an identity may be assumed.
  const host = await requestHost()
  const config = currentSessionHostConfig()
  // Only a tenant host names a tenant, so only then is one looked up.
  const resolved = resolveTenantHost(host, config)
  const hostTenantId = resolved.kind === 'tenant' ? await activeTenantIdFor(resolved.subdomain) : null
  if (!sessionAllowedOnHost(session, host, config, hostTenantId)) return null

  return { session, scope }
}

/** The id of the active tenant a host label names, or null when unknown or disabled. */
async function activeTenantIdFor(label: string): Promise<string | null> {
  const tenant = await prisma.tenant.findUnique({ where: { slug: label }, select: { id: true, isActive: true } })
  return tenant?.isActive ? tenant.id : null
}

/**
 * The hosts this deployment answers for, from the operator's configuration.
 *
 * TRUSTED_HOSTS lists the application domains. PLATFORM_ADMIN_HOST names the ONE host on which
 * the platform administrator may act (app.behindplay.com in production, staging.behindplay.com
 * in staging); the marketing site, `www` and `status` never carry an administrative session.
 */
function currentSessionHostConfig(): SessionHostConfig {
  return {
    hosts: parseTrustedHosts(process.env.TRUSTED_HOSTS),
    administrationHost: process.env.PLATFORM_ADMIN_HOST ?? null,
  }
}

/**
 * Resolves the current session and runs `fn` inside that session's tenant scope.
 *
 * All database work for a request must happen inside the callback: the Prisma tenant
 * extension restricts tenant-owned models to the scope active here, and blocks them entirely
 * when no session was established.
 */
export async function withSessionScope<T>(fn: (session: SessionPayload | null) => Promise<T>): Promise<T> {
  // The session lookup itself must run unscoped: it reads User, SessionToken and Tenant,
  // which are platform tables rather than tenant-owned rows.
  const resolved = await runWithTenantScope({ kind: 'platform' }, () => resolveSession())
  const scope: TenantScope = resolved ? resolved.scope : { kind: 'none' }
  return runWithTenantScope(scope, () => fn(resolved ? resolved.session : null))
}

/**
 * Runs `fn` with the current session, or returns `fallback` when there is none.
 *
 * For routes that check the session themselves before doing any work: `fn` executes inside
 * the session's tenant scope, and it is not called at all for an anonymous caller.
 */
export async function withSessionOr<T>(
  fallback: T,
  fn: (session: SessionPayload) => Promise<T>,
): Promise<T> {
  return withSessionScope((session) => (session ? fn(session) : Promise.resolve(fallback)))
}

/**
 * Backwards-compatible session read. It does not establish a tenant scope: callers that go on
 * to touch tenant-owned data must use `withSessionScope` instead.
 */
export async function getSession(): Promise<SessionPayload | null> {
  const resolved = await runWithTenantScope({ kind: 'platform' }, () => resolveSession())
  return resolved ? resolved.session : null
}

export async function destroySession(): Promise<void> {
  const cookieStore = await cookies()
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
  const claims = token ? await verifySessionToken(token) : null

  if (token && claims) {
    // The token belongs to the account it was issued to, whose identity the signed token
    // already proves, so this runs as that account and reaches only its own session tokens.
    // The where clause additionally pins the token by id, account and hash: only this exact
    // session is revoked, never another of the account's sessions.
    await runAsVerifiedUser(claims.userId, async () => {
      await prisma.sessionToken.deleteMany({
        where: { id: claims.sessionId, userId: claims.userId, tokenHash: await hashSessionToken(token) },
      })
    })
  }
  cookieStore.delete(SESSION_COOKIE_NAME)
}

export async function getUserWithPermissions(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      roleAssignments: {
        where: {
          isActive: true,
          scope: 'GLOBAL',
          matchId: null,
          role: { isActive: true },
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        include: {
          role: {
            include: {
              permissions: {
                include: { permission: true },
              },
            },
          },
        },
      },
    },
  })

  if (!user) return null

  const permissions = new Set<string>()
  const roles = new Set<string>()
  for (const assignment of user.roleAssignments) {
    roles.add(assignment.role.name)
    for (const rolePermission of assignment.role.permissions) {
      permissions.add(rolePermission.permission.key)
    }
  }

  return {
    ...user,
    roles: Array.from(roles),
    permissions: Array.from(permissions),
  }
}
