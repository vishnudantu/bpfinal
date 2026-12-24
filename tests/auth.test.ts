import { NextRequest } from 'next/server'
import { SignJWT } from 'jose'
import { hashSync } from 'bcryptjs'

const prismaMock = {
  user: { findUnique: jest.fn(), update: jest.fn() },
  sessionToken: { create: jest.fn(), findUnique: jest.fn(), deleteMany: jest.fn() },
  tenant: { findUnique: jest.fn() },
  tenantProfile: { findUnique: jest.fn() },
  $transaction: jest.fn(),
}

const cookieStore = {
  get: jest.fn(),
  set: jest.fn(),
  delete: jest.fn(),
}

/**
 * The host each request in this suite is sent to. A session is valid only on its own tenant's
 * host, so every test that resolves one states the host, exactly as a real request does.
 * `X-Forwarded-Host` is included so that a test can prove it is never believed.
 */
type RequestHeader = 'host' | 'x-forwarded-host' | 'never'
const requestHeaders: { host: string | null; forwardedHost?: string } = { host: null }
function requestHeader(name: RequestHeader): string | null | undefined {
  if (name === 'host') return requestHeaders.host
  if (name === 'x-forwarded-host') return requestHeaders.forwardedHost
  return undefined
}
const headerStore = { get: jest.fn(requestHeader) }

jest.mock('../src/lib/prisma', () => ({ prisma: prismaMock }))
jest.mock('next/headers', () => ({ cookies: jest.fn(async () => cookieStore), headers: jest.fn(async () => headerStore) }))

import {
  createSession,
  destroySession,
  getSession,
  getUserWithPermissions,
} from '../src/lib/auth-server'
import { LoginRateLimiter, safeCallbackPath, verifySessionToken } from '../src/lib/auth-core'
import { POST as login } from '../src/app/api/auth/login/route'
import { createLoginHandler } from '../src/app/api/auth/login/handler'
import { GET as sessionRoute } from '../src/app/api/auth/session/route'
import { POST as logout } from '../src/app/api/auth/logout/route'
import { middleware } from '../src/middleware'

const TEST_SECRET = 'test-only-secret-with-at-least-32-characters'
const TEST_DATE = new Date('2026-11-24T12:00:00.000Z')

const activeUser = {
  id: 'user-1',
  email: 'operator@example.test',
  fullName: 'Test Operator',
  isActive: true,
  mfaEnabled: false,
  passwordHash: 'hashed-password',
  mfaSecret: 'must-not-leak',
  tenantId: 'tenant-1',
  roleAssignments: [{
    role: {
      name: 'OPERATOR',
      isActive: true,
      permissions: [{ permission: { key: 'matches:read' } }],
    },
  }],
}

function request(path: string, init?: ConstructorParameters<typeof NextRequest>[1]): NextRequest {
  return new NextRequest(`http://localhost${path}`, init)
}

async function signedToken(payload: object, secret = TEST_SECRET): Promise<string> {
  return new SignJWT({ sid: 'session-1', ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setJti('session-1')
    .setExpirationTime('24h')
    .sign(new TextEncoder().encode(secret))
}

const OWN_TENANT_HOST = 'alpha.behindplay.com'
const PLATFORM_HOST = 'behindplay.com'
/** The one host on which the platform administrator may act. */
const ADMIN_HOST = 'app.behindplay.com'

/**
 * The tenants that exist in this suite. The resolver reads a tenant two ways, as the database
 * does: by id for the user's membership, and by slug for the host the request was sent to.
 * Only the hosts `alpha` and `tenant-1` name tenant-1; any other label names no tenant.
 */
const TENANT_1 = { id: 'tenant-1', isActive: true, branding: null }
const TENANTS_BY_LABEL: Record<string, typeof TENANT_1> = { alpha: TENANT_1, 'tenant-1': TENANT_1 }
const TENANTS_BY_ID: Record<string, typeof TENANT_1> = { 'tenant-1': TENANT_1 }

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(TEST_DATE)
  process.env.JWT_SECRET = TEST_SECRET
  // Only the platform domain is trusted, and every request is sent to the user's own tenant.
  process.env.TRUSTED_HOSTS = PLATFORM_HOST
  process.env.PLATFORM_ADMIN_HOST = ADMIN_HOST
  requestHeaders.host = OWN_TENANT_HOST
  delete requestHeaders.forwardedHost
  Object.defineProperty(process.env, 'NODE_ENV', { value: 'test', writable: true, configurable: true })
  cookieStore.get.mockReturnValue(undefined)
  prismaMock.user.findUnique.mockResolvedValue(activeUser)
  prismaMock.tenant.findUnique.mockImplementation(async (args: { where: { id?: string; slug?: string } }) =>
    (args.where.id !== undefined ? TENANTS_BY_ID[args.where.id] : undefined)
    ?? (args.where.slug !== undefined ? TENANTS_BY_LABEL[args.where.slug] : undefined)
    ?? null)
  prismaMock.sessionToken.findUnique.mockResolvedValue({ id: 'session-1', userId: 'user-1', expiresAt: new Date(TEST_DATE.getTime() + 60_000) })
  prismaMock.sessionToken.create.mockResolvedValue({ id: 'session-1' })
  prismaMock.$transaction.mockImplementation(async (operations) => Promise.all(operations))
  // First-run setup is complete by default so existing session tests are unaffected.
  prismaMock.tenantProfile.findUnique.mockResolvedValue({ tenantId: 'tenant-1' })
})

afterEach(() => {
  jest.useRealTimers()
})

describe('revocable server-backed sessions', () => {
  it('issues a minimal JWT and stores only its SHA-256 hash with 24-hour expiry', async () => {
    const token = await createSession({ userId: 'user-1', sessionId: 'session-1' })
    const stored = prismaMock.sessionToken.create.mock.calls[0][0].data

    expect(stored).toMatchObject({ id: 'session-1', userId: 'user-1', expiresAt: new Date(TEST_DATE.getTime() + 86_400_000) })
    expect(stored.tokenHash).toMatch(/^[a-f0-9]{64}$/)
    expect(stored.tokenHash).not.toBe(token)
    expect(cookieStore.set).toHaveBeenCalledWith('aca-ticketops-session', token, expect.objectContaining({
      httpOnly: true, secure: false, sameSite: 'lax', maxAge: 86_400, path: '/',
    }))
    await expect(verifySessionToken(token)).resolves.toEqual({ userId: 'user-1', sessionId: 'session-1' })
  })

  it('scopes the session cookie to the host that set it, so tenants and environments never share one', async () => {
    cookieStore.set.mockClear()
    await createSession({ userId: 'user-1', sessionId: 'session-1' })
    const [name, , options] = cookieStore.set.mock.calls[0] as [string, string, Record<string, unknown>]
    expect(name).toBe('aca-ticketops-session')
    // No Domain attribute: the browser keeps the cookie on the exact host that issued it.
    // A cookie from alpha.behindplay.com is therefore never sent to beta.behindplay.com, to
    // staging.behindplay.com, or to app.behindplay.com. Setting a Domain would share it.
    expect(options).not.toHaveProperty('domain')
    expect(options).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' })
  })

  it('rejects a missing or short JWT secret without a development fallback outside development', async () => {
    delete process.env.JWT_SECRET
    await expect(createSession({ userId: 'user-1', sessionId: 'session-1' })).rejects.toThrow('JWT_SECRET')

    process.env.JWT_SECRET = 'too-short'
    await expect(createSession({ userId: 'user-1', sessionId: 'session-1' })).rejects.toThrow('32 characters')
  })

  it('supports an explicitly enabled process-local development secret', async () => {
    Object.defineProperty(process.env, 'NODE_ENV', { value: 'development', writable: true, configurable: true })
    process.env.ALLOW_EPHEMERAL_DEV_AUTH = 'true'
    delete process.env.JWT_SECRET

    const first = await createSession({ userId: 'user-1', sessionId: 'session-1' })
    await expect(verifySessionToken(first)).resolves.toEqual({ userId: 'user-1', sessionId: 'session-1' })
  })

  it('reloads current GLOBAL permissions and returns an allowlisted session', async () => {
    const token = await signedToken({ sub: 'user-1', sid: 'session-1' })
    cookieStore.get.mockReturnValue({ value: token })

    await expect(getSession()).resolves.toEqual({
      userId: 'user-1', email: 'operator@example.test', fullName: 'Test Operator',
      roles: ['OPERATOR'], permissions: ['matches:read'],
      tenantId: 'tenant-1', tenantBranding: null, tenantSetupComplete: true, enabledModules: [],
    })
    expect(prismaMock.sessionToken.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { tokenHash: expect.any(String) } }))
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'user-1' },
      include: expect.objectContaining({ roleAssignments: expect.objectContaining({
        where: expect.objectContaining({ isActive: true, scope: 'GLOBAL', matchId: null }),
      }) }),
    }))
  })

  it('rejects forged tokens without querying Prisma', async () => {
    cookieStore.get.mockReturnValue({ value: await signedToken({ sub: 'user-1', sid: 'session-1', permissions: ['users:write'] }, 'attacker-controlled-signing-key-32-characters') })
    await expect(getSession()).resolves.toBeNull()
    expect(prismaMock.sessionToken.findUnique).not.toHaveBeenCalled()
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled()
  })

  it.each([
    ['revoked', null],
    ['expired', { id: 'session-1', userId: 'user-1', expiresAt: new Date(TEST_DATE.getTime() - 1) }],
  ])('rejects a %s persisted session', async (_case, stored) => {
    cookieStore.get.mockReturnValue({ value: await signedToken({ sub: 'user-1', sid: 'session-1' }) })
    prismaMock.sessionToken.findUnique.mockResolvedValue(stored)
    await expect(getSession()).resolves.toBeNull()
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled()
  })

  it.each([
    ['deactivated user', { ...activeUser, isActive: false }],
    ['role revoked', { ...activeUser, roleAssignments: [] }],
    ['role deactivated', { ...activeUser, roleAssignments: [] }],
  ])('reloads and applies a %s on every request', async (_case, currentUser) => {
    cookieStore.get.mockReturnValue({ value: await signedToken({ sub: 'user-1', sid: 'session-1' }) })
    prismaMock.user.findUnique.mockResolvedValue(currentUser)
    const session = await getSession()
    if (_case === 'deactivated user') expect(session).toBeNull()
    else expect(session).toMatchObject({ roles: [], permissions: [] })
  })

  it('rejects mismatched token subjects and session owners', async () => {
    const token = await signedToken({ sub: 'attacker', sid: 'session-1' })
    cookieStore.get.mockReturnValue({ value: token })
    await expect(getSession()).resolves.toBeNull()
    await expect(verifySessionToken(await signedToken({ sub: 'user-1', sid: undefined }))).resolves.toBeNull()
  })

  it('revokes the stored token and deletes the cookie on logout', async () => {
    cookieStore.get.mockReturnValue({ value: await signedToken({ sub: 'user-1', sid: 'session-1' }) })
    await destroySession()
    expect(prismaMock.sessionToken.deleteMany).toHaveBeenCalledWith({ where: { id: 'session-1', userId: 'user-1', tokenHash: expect.any(String) } })
    expect(cookieStore.delete).toHaveBeenCalledWith('aca-ticketops-session')
  })
})

describe('GLOBAL role resolution', () => {
  it('uses assignedAt-compatible expiry filters and omits sensitive user fields from session responses', async () => {
    const user = await getUserWithPermissions('user-1')
    expect(user).toMatchObject({ roles: ['OPERATOR'], permissions: ['matches:read'] })
    const assignmentFilter = prismaMock.user.findUnique.mock.calls[0][0].include.roleAssignments.where
    expect(assignmentFilter.OR).toEqual([{ expiresAt: null }, { expiresAt: { gt: TEST_DATE } }])
    expect(assignmentFilter.role).toEqual({ isActive: true })
  })
})

describe('auth routes and safe redirects', () => {
  it('accepts only local absolute callback paths', () => {
    expect(safeCallbackPath('/requests?id=1')).toBe('/requests?id=1')
    for (const unsafe of ['https://evil.test', '//evil.test', '/\\evil.test', 'javascript:alert(1)', '/login', '', null]) {
      expect(safeCallbackPath(unsafe)).toBe('/dashboard')
    }
  })

  it('returns a generic credential error without creating a session or updating lastLoginAt', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null)
    const response = await login(request('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: 'operator@example.test', password: 'wrong' }) }))
    expect(response.status).toBe(401)
    await expect(response.json()).resolves.toEqual({ success: false, error: 'Invalid email or password' })
    expect(prismaMock.user.update).not.toHaveBeenCalled()
    expect(prismaMock.sessionToken.create).not.toHaveBeenCalled()
  })

  const PLATFORM = 'staging.behindplay.com'
  const TENANT_HOST = 'tenant-1.staging.behindplay.com'
  const unboundedLimiter = () => ({ check: jest.fn(() => ({ allowed: true, retryAfterSeconds: 0 })), fail: jest.fn(), succeed: jest.fn() })

  function loginRequest(host: string, body: Record<string, unknown>, headers: Record<string, string> = {}): NextRequest {
    return new NextRequest(`http://${host || 'localhost'}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(host ? { host } : {}), ...headers },
      body: JSON.stringify(body),
    })
  }

  const credentials = { email: ' Operator@Example.Test ', password: 'correct-password' }

  it('signs a tenant user in on their own tenant host and only then updates lastLoginAt', async () => {
    const limiter = unboundedLimiter()
    const loginWithLimiter = createLoginHandler({ limiter, trustedHosts: [PLATFORM] })
    prismaMock.user.findUnique.mockResolvedValue({ ...activeUser, passwordHash: hashSync('correct-password', 4) })

    const response = await loginWithLimiter(loginRequest(TENANT_HOST, credentials))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(prismaMock.tenant.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { slug: 'tenant-1' } }))
    expect(prismaMock.sessionToken.create).toHaveBeenCalledTimes(1)
    expect(prismaMock.user.update).toHaveBeenCalledWith({ where: { id: 'user-1' }, data: { lastLoginAt: TEST_DATE } })
    expect(limiter.succeed).toHaveBeenCalled()
    // The tenant in the response comes from the user record, not from the request.
    expect(body).toMatchObject({ success: true, user: { id: 'user-1', tenantId: 'tenant-1' } })
    expect(JSON.stringify(body)).not.toContain('passwordHash')
  })

  it('signs a platform administrator in on the platform domain', async () => {
    const administrator = {
      ...activeUser, tenantId: null, passwordHash: hashSync('correct-password', 4),
      roleAssignments: [{ role: { name: 'SUPER_ADMIN', isActive: true, permissions: [] } }],
    }
    prismaMock.user.findUnique.mockResolvedValue(administrator)

    const response = await createLoginHandler({ limiter: unboundedLimiter(), trustedHosts: [PLATFORM] })(loginRequest(PLATFORM, credentials))

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({ success: true, user: { tenantId: null } })
  })

  interface AttackCase {
    label: string
    host: string
    headers?: Record<string, string>
    user?: Record<string, unknown>
    /** What the database knows about the tenant the host names. `undefined` = an active tenant-1. */
    tenant?: { id: string; isActive: boolean; branding: null } | null
  }

  const attackCases: AttackCase[] = [
    { label: 'a host that is not a configured application domain', host: 'attacker.test' },
    { label: 'a look-alike of the platform domain', host: 'tenant-1.staging.behindplay.com.attacker.test' },
    { label: 'a reserved platform label used as a tenant', host: 'app.staging.behindplay.com' },
    { label: 'an unknown tenant subdomain', host: 'nobody.staging.behindplay.com', tenant: null },
    { label: 'a deactivated tenant', host: TENANT_HOST, tenant: { id: 'tenant-1', isActive: false, branding: null } },
    {
      label: "another tenant's subdomain with valid credentials",
      host: 'tenant-2.staging.behindplay.com',
      tenant: { id: 'tenant-2', isActive: true, branding: null },
    },
    { label: 'a tenant user on the platform apex', host: PLATFORM },
    {
      label: 'a platform administrator on a tenant subdomain',
      host: TENANT_HOST,
      user: { ...activeUser, tenantId: null, roleAssignments: [{ role: { name: 'SUPER_ADMIN', isActive: true, permissions: [] } }] },
    },
    {
      label: 'a user with neither a tenant nor the platform role',
      host: TENANT_HOST,
      user: { ...activeUser, tenantId: null, roleAssignments: [{ role: { name: 'OPERATOR', isActive: true, permissions: [] } }] },
    },
    {
      label: 'a spoofed X-Forwarded-Host pointing at another tenant',
      host: PLATFORM,
      headers: { 'x-forwarded-host': 'tenant-2.staging.behindplay.com', 'x-forwarded-for': '10.0.0.1' },
    },
    { label: 'no Host header at all', host: '' },
    // A platform administrator must be validated just as strictly: an untrusted host rejects
    // them too, so a spoofed Host never yields an administrator session.
    {
      label: 'a platform administrator on an untrusted host',
      host: 'attacker.test',
      user: { ...activeUser, tenantId: null, roleAssignments: [{ role: { name: 'SUPER_ADMIN', isActive: true, permissions: [] } }] },
    },
    {
      label: 'a platform administrator on a look-alike of the platform domain',
      host: 'staging.behindplay.com.attacker.test',
      user: { ...activeUser, tenantId: null, roleAssignments: [{ role: { name: 'SUPER_ADMIN', isActive: true, permissions: [] } }] },
    },
    {
      label: 'a platform administrator with no Host header',
      host: '',
      user: { ...activeUser, tenantId: null, roleAssignments: [{ role: { name: 'SUPER_ADMIN', isActive: true, permissions: [] } }] },
    },
    {
      label: 'a platform administrator via a production domain the deployment does not serve',
      host: 'app.behindplay.com',
      user: { ...activeUser, tenantId: null, roleAssignments: [{ role: { name: 'SUPER_ADMIN', isActive: true, permissions: [] } }] },
    },
  ]

  it.each(attackCases)('rejects $label and creates no session', async ({ host, headers, user, tenant }) => {
    const limiter = unboundedLimiter()
    prismaMock.user.findUnique.mockResolvedValue({ ...(user ?? activeUser), passwordHash: hashSync('correct-password', 4) })
    prismaMock.tenant.findUnique.mockResolvedValue(tenant === undefined ? { id: 'tenant-1', isActive: true, branding: null } : tenant)

    const response = await createLoginHandler({ limiter, trustedHosts: [PLATFORM] })(loginRequest(host, credentials, headers))

    expect(response.status).toBe(401)
    // Every failure reads identically, so the response does not reveal which check failed.
    await expect(response.json()).resolves.toEqual({ success: false, error: 'Invalid email or password' })
    expect(prismaMock.sessionToken.create).not.toHaveBeenCalled()
    expect(prismaMock.user.update).not.toHaveBeenCalled()
    expect(limiter.fail).toHaveBeenCalled()
    expect(limiter.succeed).not.toHaveBeenCalled()
  })

  it('refuses every sign-in when no hosts are configured, rather than falling back to a default tenant', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...activeUser, passwordHash: hashSync('correct-password', 4) })

    const response = await createLoginHandler({ limiter: unboundedLimiter(), trustedHosts: [] })(loginRequest(TENANT_HOST, credentials))

    expect(response.status).toBe(401)
    expect(prismaMock.sessionToken.create).not.toHaveBeenCalled()
  })

  it('does not silently bypass MFA', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...activeUser, mfaEnabled: true, passwordHash: hashSync('Admin@123', 4) })
    const response = await login(request('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: 'operator@example.test', password: 'Admin@123' }) }))
    expect(response.status).toBe(401)
    expect(prismaMock.sessionToken.create).not.toHaveBeenCalled()
    expect(prismaMock.user.update).not.toHaveBeenCalled()
  })

  it('returns a no-store, allowlisted current session', async () => {
    cookieStore.get.mockReturnValue({ value: await signedToken({ sub: 'user-1', sid: 'session-1' }) })
    const response = await sessionRoute()
    expect(response.headers.get('cache-control')).toBe('no-store')
    const body = await response.json()
    // The route wraps the session in an envelope; unauthenticated callers get { session: null }.
    expect(body).toEqual({
      session: {
        userId: 'user-1', email: 'operator@example.test', fullName: 'Test Operator',
        roles: ['OPERATOR'], permissions: ['matches:read'],
        tenantId: 'tenant-1', tenantBranding: null, tenantSetupComplete: true, enabledModules: [],
      },
    })
    expect(JSON.stringify(body)).not.toContain('passwordHash')
  })

  it('is valid only on the host of its own tenant: the session is bound to the host', async () => {
    cookieStore.get.mockReturnValue({ value: await signedToken({ sub: 'user-1', sid: 'session-1' }) })

    // On its own tenant's host the session resolves.
    requestHeaders.host = OWN_TENANT_HOST
    expect((await getSession())?.userId).toBe('user-1')

    // The same cookie on another tenant's host is no session at all, even though the database
    // would answer for that tenant: the session's tenant does not match the host's.
    requestHeaders.host = 'beta.behindplay.com'
    prismaMock.tenant.findUnique.mockResolvedValue({ id: 'tenant-2', isActive: true, branding: null })
    expect(await getSession()).toBeNull()

    // On the platform host a tenant session is no session.
    prismaMock.tenant.findUnique.mockResolvedValue({ id: 'tenant-1', isActive: true, branding: null })
    for (requestHeaders.host of ['behindplay.com', 'www.behindplay.com', 'app.behindplay.com', 'status.behindplay.com']) {
      expect(await getSession()).toBeNull()
    }
  })

  it('is no session on an unknown or untrusted host', async () => {
    cookieStore.get.mockReturnValue({ value: await signedToken({ sub: 'user-1', sid: 'session-1' }) })
    for (requestHeaders.host of ['alpha.evil.example', 'alpha.behindplay.com.attacker.example', 'localhost', null, '']) {
      expect(await getSession()).toBeNull()
    }
  })

  it('is no session when its tenant has been disabled', async () => {
    cookieStore.get.mockReturnValue({ value: await signedToken({ sub: 'user-1', sid: 'session-1' }) })
    requestHeaders.host = OWN_TENANT_HOST
    prismaMock.tenant.findUnique.mockResolvedValue({ id: 'tenant-1', isActive: false, branding: null })
    expect(await getSession()).toBeNull()
  })

  it('ignores X-Forwarded-Host: a forwarded header cannot move a session to another host', async () => {
    cookieStore.get.mockReturnValue({ value: await signedToken({ sub: 'user-1', sid: 'session-1' }) })
    // Sent to Beta, claiming to be for Alpha: the claim must change nothing.
    requestHeaders.host = 'beta.behindplay.com'
    requestHeaders.forwardedHost = OWN_TENANT_HOST
    expect(await getSession()).toBeNull()
    // And sent to Alpha while claiming Beta: still Alpha's own host, so still valid.
    requestHeaders.host = OWN_TENANT_HOST
    requestHeaders.forwardedHost = 'beta.behindplay.com'
    expect((await getSession())?.userId).toBe('user-1')
  })

  it('keeps the platform administrator on the administration host only: not marketing, www, status or tenant hosts', async () => {
    cookieStore.get.mockReturnValue({ value: await signedToken({ sub: 'user-1', sid: 'session-1' }) })
    prismaMock.user.findUnique.mockResolvedValue({
      ...activeUser, tenantId: null,
      roleAssignments: [{ role: { name: 'SUPER_ADMIN', isActive: true, permissions: [] } }],
    })
    // Only the configured administration host carries a platform session.
    requestHeaders.host = ADMIN_HOST
    expect((await getSession())?.tenantId).toBeNull()
    // The marketing, www and status hosts, and every tenant host, do not.
    for (requestHeaders.host of ['behindplay.com', 'www.behindplay.com', 'status.behindplay.com', 'alpha.behindplay.com', 'beta.behindplay.com']) {
      expect(await getSession()).toBeNull()
    }
  })

  it('is no session once it has been revoked', async () => {
    cookieStore.get.mockReturnValue({ value: await signedToken({ sub: 'user-1', sid: 'session-1' }) })
    requestHeaders.host = OWN_TENANT_HOST
    expect((await getSession())?.userId).toBe('user-1')
    prismaMock.sessionToken.findUnique.mockResolvedValue(null)
    expect(await getSession()).toBeNull()
  })

  it('returns an empty, no-store session envelope when no persisted session exists', async () => {
    const response = await sessionRoute()
    // The route answers 200 with `{ session: null }` for anonymous callers; `useSession`
    // treats that envelope as signed out. The identifying response must never be cached.
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    await expect(response.json()).resolves.toEqual({ session: null })
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled()
  })

  it('reports a revoked or mismatched session as signed out rather than raising an error', async () => {
    cookieStore.get.mockReturnValue({ value: await signedToken({ sub: 'attacker', sid: 'session-1' }) })
    const response = await sessionRoute()
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    await expect(response.json()).resolves.toEqual({ session: null })
  })

  it('logs out through the auth endpoint', async () => {
    cookieStore.get.mockReturnValue({ value: await signedToken({ sub: 'user-1', sid: 'session-1' }) })
    const response = await logout()
    expect(response.status).toBe(200)
    expect(prismaMock.sessionToken.deleteMany).toHaveBeenCalled()
    expect(cookieStore.delete).toHaveBeenCalled()
  })
})

describe('bounded injectable login throttling', () => {
  it('blocks only after the failure budget and clears on success', () => {
    let now = 0
    const limiter = new LoginRateLimiter({ maxAttempts: 2, windowMs: 1000, maxEntries: 10, now: () => now })
    expect(limiter.check('user').allowed).toBe(true)
    limiter.fail('user')
    limiter.fail('user')
    expect(limiter.check('user')).toMatchObject({ allowed: false, retryAfterSeconds: 1 })
    limiter.fail('user')
    limiter.succeed('user')
    expect(limiter.check('user').allowed).toBe(true)
    now = 1001
    limiter.fail('user')
    expect(limiter.check('user').allowed).toBe(true)
  })

  it('bounds retained identities and supports injected storage behavior', () => {
    const limiter = new LoginRateLimiter({ maxAttempts: 2, windowMs: 1000, maxEntries: 2 })
    limiter.fail('a')
    limiter.fail('b')
    limiter.fail('c')
    expect(limiter.size).toBeLessThanOrEqual(2)
  })
})

describe('page navigation middleware', () => {
  it('redirects unauthenticated protected pages to a safe local callback', async () => {
    const response = await middleware(request('/requests?status=PENDING'))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('http://localhost/login?callbackUrl=%2Frequests%3Fstatus%3DPENDING')
  })

  it('allows public pages and valid signed navigation without treating a forged token as authenticated', async () => {
    expect((await middleware(request('/login'))).status).toBe(200)
    const token = await signedToken({ sub: 'user-1', sid: 'session-1' })
    const valid = request('/dashboard', { headers: { cookie: `aca-ticketops-session=${token}` } })
    expect((await middleware(valid)).status).toBe(200)

    const forged = request('/admin/users', { headers: { cookie: `aca-ticketops-session=${await signedToken({ sub: 'admin', sid: 'fake' }, 'attacker-controlled-signing-key-32-characters')}` } })
    expect((await middleware(forged)).headers.get('location')).toContain('/login?')
  })
})
