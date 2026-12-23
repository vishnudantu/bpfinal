/**
 * Sign-in's own writes against the REAL tenant extension and the REAL createSession.
 *
 * After a correct password, sign-in writes two things before any session exists: the account's
 * last-login time and a session token. Both must reach the engine as the one account that was
 * just proven, and the session token must be written for exactly that account.
 *
 * No database. The client is stacked base -> answers -> isolation -> recorder. Reads are
 * answered with fixtures and never reach the isolation layer's output; writes pass through the
 * isolation layer, are recorded with their final arguments, and resolve so the flow completes.
 * Password hashing and JWT signing are the real ones.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { NextRequest } from 'next/server'
import bcrypt from 'bcryptjs'
import { createLoginHandler } from '@/app/api/auth/login/handler'

const PASSWORD = 'correct-password'
const PLATFORM_HOST = 'behindplay.com'
const TENANT_HOST = 'alpha.behindplay.com'
const unboundedLimiter = () => ({
  check: async () => ({ allowed: true, retryAfterSeconds: 0 }),
  fail: async () => undefined,
  succeed: async () => undefined,
})

interface Query { model: string; operation: string; args: Record<string, unknown> }
/** Writes as the isolation layer handed them on: what would have reached the database. */
const writes: Query[] = []

/** A tenant user, and the platform administrator: no tenant, platform role. */
const USER = {
  id: 'user-1', email: 'user@example.test', fullName: 'User', passwordHash: bcrypt.hashSync(PASSWORD, 4),
  isActive: true, mfaEnabled: false, tenantId: 'tenant-1',
}
const ROOT = {
  ...USER, id: 'root', email: 'root@example.test', tenantId: null,
  roleAssignments: [{ isActive: true, scope: 'GLOBAL', matchId: null, expiresAt: null, role: { isActive: true, name: 'SUPER_ADMIN', permissions: [] } }],
}
const ACCOUNTS: Record<string, object> = { [USER.email]: { ...USER, roleAssignments: [] }, [ROOT.email]: ROOT }

jest.mock('@/lib/prisma', () => {
  // jest.mock is hoisted above the imports, so the real module is loaded here.
  const { tenantIsolationExtension: isolation } = jest.requireActual('@/lib/tenant-prisma')
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  const answers = Prisma.defineExtension({
    name: 'answers',
    query: {
      $allOperations({ model, operation, query, args }) {
        const name = String(model)
        if (operation === 'findUnique' && name === 'User') {
          // The account is chosen by what the query asks for, as the database would.
          const where = (args as { where?: { email?: string; id?: string } }).where ?? {}
          const account = where.email !== undefined ? ACCOUNTS[where.email]
            : Object.values(ACCOUNTS).find((row) => (row as { id: string }).id === where.id)
          return Promise.resolve(account ?? null)
        }
        if (operation === 'findUnique' && name === 'Tenant') return Promise.resolve({ id: 'tenant-1', isActive: true })
        return query(args)
      },
    },
  })
  const recorder = Prisma.defineExtension({
    name: 'recorder',
    query: {
      $allOperations({ model, operation, args }) {
        writes.push({ model: String(model), operation, args: args as Record<string, unknown> })
        return Promise.resolve({})
      },
    },
  })
  return { prisma: base.$extends(answers).$extends(isolation()).$extends(recorder) }
})

jest.mock('next/headers', () => ({ cookies: jest.fn(async () => ({ set: jest.fn() })) }))
jest.mock('@/lib/mfa-challenge', () => ({ createMfaChallenge: jest.fn(), setMfaChallengeCookie: jest.fn() }))

function loginRequest(host: string, password = PASSWORD): NextRequest {
  return new NextRequest(`http://${host}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', host },
    body: JSON.stringify({ email: USER.email, password }),
  })
}

describe('sign-in writes run as the account that was just proven', () => {
  beforeEach(() => { writes.length = 0 })

  it('records the last login for that account and no other', async () => {
    const login = createLoginHandler({ limiter: unboundedLimiter(), trustedHosts: [PLATFORM_HOST] })
    const response = await login(loginRequest(TENANT_HOST))
    expect(response.status).toBe(200)

    const lastLogin = writes.find((write) => write.model === 'User')
    expect(lastLogin?.operation).toBe('update')
    // Bound to the account by the data layer, not merely by the id the handler passed: the proven
    // account's id is written as the unique selector, replacing any other.
    expect(lastLogin?.args.where).toEqual({ id: 'user-1' })
    expect(lastLogin?.args.data).toEqual({ lastLoginAt: expect.any(Date) })
  })

  it('creates exactly one session token, for that account, with no tenant column', async () => {
    const login = createLoginHandler({ limiter: unboundedLimiter(), trustedHosts: [PLATFORM_HOST] })
    const response = await login(loginRequest(TENANT_HOST))
    expect(response.status).toBe(200)

    const tokens = writes.filter((write) => write.model === 'SessionToken')
    expect(tokens).toHaveLength(1)
    expect(tokens[0].operation).toBe('create')
    // The token row names the account and carries only a hash of the token, never the token.
    expect(tokens[0].args.data).toMatchObject({ userId: 'user-1', tokenHash: expect.stringMatching(/^[0-9a-f]{64}$/) })
    expect(Object.keys(tokens[0].args.data as object).sort()).toEqual(['expiresAt', 'id', 'tokenHash', 'userId'])
  })

  it('writes nothing else: no tenant-owned row is touched during sign-in', async () => {
    const login = createLoginHandler({ limiter: unboundedLimiter(), trustedHosts: [PLATFORM_HOST] })
    await login(loginRequest(TENANT_HOST))
    expect([...new Set(writes.map((write) => write.model))].sort()).toEqual(['SessionToken', 'User'])
  })
})

describe('a failed sign-in writes nothing', () => {
  beforeEach(() => { writes.length = 0 })

  it('records no last login and no session token for a wrong password', async () => {
    const login = createLoginHandler({ limiter: unboundedLimiter(), trustedHosts: [PLATFORM_HOST] })
    const response = await login(loginRequest(TENANT_HOST, 'wrong-password'))
    expect(response.status).toBe(401)
    expect(writes).toEqual([])
  })
})

describe('a platform administrator signing in on the platform domain', () => {
  beforeEach(() => { writes.length = 0 })

  it('records the last login for that account and a session token naming it', async () => {
    const login = createLoginHandler({ limiter: unboundedLimiter(), trustedHosts: [PLATFORM_HOST] })
    const request = new NextRequest(`http://${PLATFORM_HOST}/api/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json', host: PLATFORM_HOST },
      body: JSON.stringify({ email: ROOT.email, password: PASSWORD }),
    })
    expect((await login(request)).status).toBe(200)

    const lastLogin = writes.find((write) => write.model === 'User')
    // Still only its own account: a platform administrator is not a tenant, and sign-in is not administration.
    expect(lastLogin?.args.where).toEqual({ id: 'root' })
    const token = writes.find((write) => write.model === 'SessionToken')
    expect(token?.args.data).toMatchObject({ userId: 'root' })
  })
})
