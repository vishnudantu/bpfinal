/**
 * MfaService against the REAL tenant extension. No database: a recorder inside the isolation
 * layer shows whether each query was allowed, as which account, and with what filter.
 *
 * MfaService is reached in two situations:
 *   - at sign-in, with no session (the account was just proven by a password);
 *   - by a signed-in user managing its own factor, or an administrator managing another's.
 * The service must work in the first and enforce the tenant boundary in the second.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { MfaService } from '@/lib/mfa'
import { currentTenantScope, runWithTenantScope, type TenantScope } from '@/lib/tenant-context'
import { TenantAccessError, tenantIsolationExtension } from '@/lib/tenant-prisma'

const STOP = '__RECORDED__'
const TENANT_A: TenantScope = { kind: 'tenant', tenantId: 'tenant-a' }
const PLATFORM: TenantScope = { kind: 'platform' }

type Query = { model: string; operation: string; args: { where?: unknown; data?: unknown } }
/** Every query the isolation layer lets through, in order. */
const recorded: Query[] = []

jest.mock('@/lib/prisma', () => {
  const recorder = Prisma.defineExtension({
    name: 'recorder',
    query: {
      $allOperations({ model, operation, args }) {
        recorded.push({ model: String(model), operation, args: args as { where?: unknown; data?: unknown } })
        return Promise.reject(new Error(STOP))
      },
    },
  })
  // jest.mock is hoisted above the imports, so the real module is loaded here, not from the import above.
  const { tenantIsolationExtension: isolation } = jest.requireActual('@/lib/tenant-prisma')
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  return { prisma: base.$extends(isolation()).$extends(recorder) }
})

/** Runs one service call and reports what the isolation layer did with its queries. */
async function attempt(scope: TenantScope | null, run: (service: MfaService) => Promise<unknown>): Promise<{ outcome: 'allowed' | 'refused'; reason?: string; queries: Query[] }> {
  recorded.length = 0
  try {
    if (scope) await runWithTenantScope(scope, async () => { await run(new MfaService()) })
    else await run(new MfaService())
  } catch (error) {
    const message = (error as Error).message
    if (message.includes(STOP)) return { outcome: 'allowed', queries: recorded.slice() }
    if (error instanceof TenantAccessError) return { outcome: 'refused', reason: message, queries: recorded.slice() }
    throw error
  }
  return { outcome: 'allowed', queries: recorded.slice() }
}

describe('MfaService with no session (sign-in)', () => {
  it.each([
    ['verify', (s: MfaService) => s.verify('user-1', '123456')],
    ['isEnabled', (s: MfaService) => s.isEnabled('user-1')],
  ] as const)('%s reaches only the verified account', async (_label, run) => {
    const result = await attempt(null, run)
    expect(result.outcome).toBe('allowed')
    expect(result.queries).toHaveLength(1)
    // Restricted to that one account by the data layer, whatever id was passed in. The account id
    // is the unique selector itself (a bare AND is not a valid unique where), so no other account
    // can match.
    expect(result.queries[0].operation).toMatch(/^(findUnique|update)$/)
    expect(result.queries[0].args.where).toEqual({ id: 'user-1' })
  })
})

describe('MfaService for a signed-in user managing its own factor', () => {
  it.each([
    ['enroll', (s: MfaService) => s.enroll('user-a1')],
    ['enable', (s: MfaService) => s.enable('user-a1')],
    ['disable', (s: MfaService) => s.disable('user-a1')],
  ] as const)('%s on its own account is allowed in its tenant', async (_label, run) => {
    const result = await attempt(TENANT_A, run)
    expect(result.outcome).toBe('allowed')
    // Scoped to the session tenant, never widened to the account id alone: the tenant is bound
    // beside the unique selector.
    expect(result.queries[0].args.where).toMatchObject({ tenantId: 'tenant-a', id: 'user-a1' })
  })
})

describe('MfaService across the tenant boundary', () => {
  // A tenant session never gets an unqualified query through: every one is bound to its tenant,
  // so an account id from another tenant can match no row. This is isolation by scope, not an
  // early refusal, so what is asserted is that no query reaches the engine without that binding.
  it.each([
    ['enroll', (s: MfaService) => s.enroll('user-b1')],
    ['verify', (s: MfaService) => s.verify('user-b1', '123456')],
    ['enable', (s: MfaService) => s.enable('user-b1')],
    ['disable', (s: MfaService) => s.disable('user-b1')],
    ['isEnabled', (s: MfaService) => s.isEnabled('user-b1')],
  ] as const)('%s on an account of ANOTHER tenant is bound to the session tenant', async (_label, run) => {
    const result = await attempt(TENANT_A, run)
    expect(result.outcome).toBe('allowed')
    expect(result.queries.length).toBeGreaterThan(0)
    // Every query that reached the engine carries the session tenant, so none can touch tenant B.
    // Each is a unique-where read or update: the tenant sits beside the selector, which a bare
    // AND could not.
    for (const query of result.queries) {
      expect(query.operation).toMatch(/^(findUnique|update)$/)
      expect(query.args.where).toMatchObject({ tenantId: 'tenant-a', id: 'user-b1' })
    }
  })

  it('lets the platform administrator manage any account', async () => {
    const result = await attempt(PLATFORM, (s) => s.disable('user-b1'))
    expect(result.outcome).toBe('allowed')
    expect(result.queries[0].args.where).toEqual({ id: 'user-b1' })
  })
})
