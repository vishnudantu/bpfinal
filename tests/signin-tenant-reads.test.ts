/**
 * Tenant sign-in's READS against the REAL tenant extension, with nothing answering them early.
 *
 * Before a session exists, sign-in reads three platform tables: the account, its roles, and the
 * tenant the host resolved to. Every one of those reads must happen INSIDE the platform scope.
 * The existing sign-in suites stack a fixture layer OUTSIDE the isolation layer, which answers
 * reads before the isolation layer can judge their scope, so they cannot see a read made with
 * no scope at all. This suite can: here the isolation layer is the OUTERMOST layer, so a read
 * issued outside its scope is refused exactly as it would be against a real database.
 *
 * That is not hypothetical. A tenant sign-in on a valid host returned HTTP 500 from the real
 * image because the tenant lookup ran after the platform scope had ended.
 *
 * No database: every read is recorded and answered with a fixture AFTER the isolation layer.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { NextRequest } from 'next/server'
import bcrypt from 'bcryptjs'
import { createLoginHandler } from '@/app/api/auth/login/handler'

const PASSWORD = 'correct-password'
const PLATFORM_DOMAIN = 'behindplay.com'
const unboundedLimiter = () => ({
  check: async () => ({ allowed: true, retryAfterSeconds: 0 }),
  fail: async () => undefined,
  succeed: async () => undefined,
})

interface Read { model: string; operation: string; inScope: boolean }
/** Every read that got past the isolation layer, and whether a scope was active when it ran. */
const reads: Read[] = []

const TENANT_USER = {
  id: 'user-1', email: 'user@example.test', fullName: 'User', passwordHash: bcrypt.hashSync(PASSWORD, 4),
  isActive: true, mfaEnabled: false, tenantId: 'tenant-1',
}
const PLATFORM_ADMIN = {
  ...TENANT_USER, id: 'root', email: 'root@example.test', tenantId: null,
  roleAssignments: [{ isActive: true, scope: 'GLOBAL', matchId: null, expiresAt: null, role: { isActive: true, name: 'SUPER_ADMIN', permissions: [] } }],
}
/** The accounts that exist: a tenant user, and the platform administrator. */
const ACCOUNTS = [
  { ...TENANT_USER, roleAssignments: [] },
  PLATFORM_ADMIN,
]

jest.mock('@/lib/prisma', () => {
  // jest.mock is hoisted above the imports, so the real module is loaded here.
  const { tenantIsolationExtension: isolation } = jest.requireActual('@/lib/tenant-prisma')
  const { currentTenantScope } = jest.requireActual('@/lib/tenant-context')
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  // INSIDE the isolation layer: it only sees a read the isolation layer has let through.
  const answers = Prisma.defineExtension({
    name: 'answers',
    query: {
      $allOperations({ model, operation, query, args }) {
        const name = String(model)
        const scope = currentTenantScope()
        reads.push({ model: name, operation, inScope: scope.kind !== 'none' })
        if (operation === 'findUnique' && name === 'User') {
          // The same account is returned by email and by id, as one database row would be.
          const where = (args as { where?: { email?: string; id?: string } }).where ?? {}
          const account = Object.values(ACCOUNTS).find((row) => row.email === where.email || row.id === where.id)
          return Promise.resolve(account ?? null)
        }
        // A tenant lookup is answered only for the tenant that exists; anything else is unknown.
        if (operation === 'findUnique' && name === 'Tenant') {
          const where = (args as { where?: { slug?: string } }).where ?? {}
          return Promise.resolve(where.slug === 'alpha' ? { id: 'tenant-1', isActive: true } : null)
        }
        return query(args)
      },
    },
  })
  // Outermost: nothing is written, and a write records nothing here (it is covered elsewhere).
  const sink = Prisma.defineExtension({
    name: 'sink',
    query: { $allOperations() { return Promise.resolve({}) } },
  })
  return { prisma: base.$extends(isolation()).$extends(answers).$extends(sink) }
})

jest.mock('next/headers', () => ({ cookies: jest.fn(async () => ({ set: jest.fn() })) }))

const request = (host: string, email: string, password = PASSWORD) => new NextRequest('http://' + host + '/api/auth/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json', host },
  body: JSON.stringify({ email, password }),
})

describe('tenant sign-in reads every platform table inside the platform scope', () => {
  beforeEach(() => { reads.length = 0 })

  it('signs a tenant user in on their own tenant host', async () => {
    const response = await createLoginHandler({ limiter: unboundedLimiter(), trustedHosts: [PLATFORM_DOMAIN] })(
      request('alpha.behindplay.com', TENANT_USER.email))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ success: true, user: { tenantId: 'tenant-1' } })
  })

  it('reads the tenant the host resolved to, and only inside a scope', async () => {
    await createLoginHandler({ limiter: unboundedLimiter(), trustedHosts: [PLATFORM_DOMAIN] })(
      request('alpha.behindplay.com', TENANT_USER.email))
    expect(reads.some((read) => read.model === 'Tenant')).toBe(true)
    // A read made with no scope is refused by the extension, so none may ever get through one.
    expect(reads.filter((read) => !read.inScope)).toEqual([])
  })

  it('refuses a tenant label that does not exist, without changing the response', async () => {
    const response = await createLoginHandler({ limiter: unboundedLimiter(), trustedHosts: [PLATFORM_DOMAIN] })(
      request('nobody.behindplay.com', TENANT_USER.email))
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ success: false, error: 'Invalid email or password' })
  })

  it('refuses a tenant user who names another tenant in the host', async () => {
    const response = await createLoginHandler({ limiter: unboundedLimiter(), trustedHosts: [PLATFORM_DOMAIN] })(
      request('beta.behindplay.com', TENANT_USER.email))
    expect(response.status).toBe(401)
  })

  it('signs the platform administrator in on the platform host, and nowhere else', async () => {
    const login = createLoginHandler({ limiter: unboundedLimiter(), trustedHosts: [PLATFORM_DOMAIN] })
    expect((await login(request('behindplay.com', PLATFORM_ADMIN.email))).status).toBe(200)
    reads.length = 0
    expect((await login(request('alpha.behindplay.com', PLATFORM_ADMIN.email))).status).toBe(401)
    expect((await login(request('behindplay.com', TENANT_USER.email))).status).toBe(401)
    expect(reads.some((read) => read.model === 'Tenant' && !read.inScope)).toBe(false)
  })

  it('never reads anything on an untrusted host', async () => {
    const response = await createLoginHandler({ limiter: unboundedLimiter(), trustedHosts: [PLATFORM_DOMAIN] })(
      request('alpha.evil.example', TENANT_USER.email))
    expect(response.status).toBe(401)
    expect(reads.filter((read) => read.model === 'Tenant')).toEqual([])
  })
})
