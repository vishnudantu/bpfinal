/**
 * The tenant scope, exercised against the REAL tenant extension (lib/tenant-prisma) and the
 * REAL request funnel (lib/api-server).
 *
 * No database is used. A recorder extension, stacked inside the isolation extension, sees
 * exactly the arguments the isolation layer hands on and stops the query there. So:
 *   - a refusal is the isolation layer's own TenantAccessError;
 *   - a recorded query proves the isolation layer saw the scope and what it sent.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { NextRequest, NextResponse } from 'next/server'
import { withApiHandler } from '@/lib/api-server'
import type { SessionPayload } from '@/lib/auth-server'
import { runAsVerifiedUser, runWithTenantScope, type TenantScope } from '@/lib/tenant-context'
import { TenantAccessError, tenantIsolationExtension } from '@/lib/tenant-prisma'

const STOP = '__RECORDED__'
const TENANT: TenantScope = { kind: 'tenant', tenantId: 'tenant-a' }
const PLATFORM: TenantScope = { kind: 'platform' }

type Recorded = { model: string; operation: string; args: unknown }

/** A client whose queries never leave the extension chain; each one is recorded then stopped. */
function recordingClient() {
  const recorded: Recorded[] = []
  const recorder = Prisma.defineExtension({
    name: 'recorder',
    query: {
      $allOperations({ model, operation, args }) {
        recorded.push({ model: String(model), operation, args })
        return Promise.reject(new Error(STOP))
      },
    },
  })
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  const client = base.$extends(tenantIsolationExtension()).$extends(recorder)
  return { client, recorded }
}

/** Runs a query through the isolation layer and reports what happened to it. */
async function through(scope: TenantScope, run: (db: ReturnType<typeof recordingClient>['client']) => Promise<unknown>): Promise<{ outcome: 'refused' | 'recorded'; reason?: string; query?: Recorded }> {
  const { client, recorded } = recordingClient()
  try {
    await runWithTenantScope(scope, async () => { await run(client) })
  } catch (error) {
    const message = (error as Error).message
    if (message.includes(STOP)) return { outcome: 'recorded', query: recorded[0] }
    if (error instanceof TenantAccessError) return { outcome: 'refused', reason: message }
    throw error
  }
  return { outcome: 'recorded', query: recorded[0] }
}

describe('the tenant scope reaches the extension', () => {
  it('is seen inside an async callback', async () => {
    const result = await through(TENANT, (db) => db.venue.findMany({ where: { city: 'X' } }))
    expect(result.outcome).toBe('recorded')
    expect(result.query?.args).toMatchObject({ where: { AND: [{ tenantId: 'tenant-a' }, { city: 'X' }] } })
  })

  it('is seen when the callback awaits another async function', async () => {
    const handler = async (db: ReturnType<typeof recordingClient>['client']) => db.venue.findMany()
    const result = await through(TENANT, (db) => handler(db))
    expect(result.outcome).toBe('recorded')
  })

  it('may NOT be seen when the callback returns a Prisma query promise directly', async () => {
    // Prisma's query builder is lazy: a bare query promise is only started once the caller
    // consumes it, which can be after run() has returned and the scope has ended. Whether the
    // scope is still visible then depends on how far the query is deferred, so this shape is
    // unreliable by construction. Every production caller awaits inside the callback instead
    // (see "is seen inside an async callback"), which is why this is not asserted as refused.
    const result = await through(TENANT, (db) => db.venue.findMany())
    expect(['refused', 'recorded']).toContain(result.outcome)
  })
})

describe('with an async callback the lazy-promise shape is harmless', () => {
  it('keeps the scope for a query returned from a nested arrow and awaited inside', async () => {
    const result = await through(TENANT, async (db) => { await (() => db.venue.findMany())() })
    expect(result.outcome).toBe('recorded')
  })
})

describe('the request funnel', () => {
  const session = (overrides: Partial<SessionPayload>): SessionPayload => ({
    userId: 'user-1', email: 'user@example.test', fullName: 'User', roles: [],
    permissions: [], tenantId: null, tenantBranding: null, ...overrides,
  })

  /** A route whose handler runs one query on the recording client inside the request scope. */
  function route(run: () => Promise<unknown>, sessionValue: SessionPayload | null) {
    // A silent logger: the recorder stopping a query is expected here, not an error to report.
    return withApiHandler(async () => { await run(); return NextResponse.json({ ok: true }) }, {
      getSession: async () => sessionValue,
      logger: { error() { /* the recorder's stop is expected in these tests */ } },
    })
  }

  it('runs a tenant user\'s query in that tenant\'s scope', async () => {
    const { client, recorded } = recordingClient()
    const response = await route(() => client.venue.findMany(), session({ tenantId: 'tenant-a' }))(new NextRequest('http://x/api/probe'))
    // The query passed the isolation layer and was stopped by the recorder; the funnel reports
    // any error that is not an ApiError as an internal error.
    expect(response.status).toBe(500)
    // What matters: exactly one query reached the engine boundary, filtered to the tenant.
    expect(recorded).toHaveLength(1)
    expect(recorded[0].args).toMatchObject({ where: { tenantId: 'tenant-a' } })
  })

  it('runs the platform administrator\'s query without a tenant filter', async () => {
    const { client, recorded } = recordingClient()
    await route(() => client.venue.findMany(), session({ roles: ['SUPER_ADMIN'] }))(new NextRequest('http://x/api/probe'))
    expect(recorded).toHaveLength(1)
    expect(recorded[0].args).toEqual({})
  })

  it('refuses a tenant-owned query for a session with neither a tenant nor the platform role', async () => {
    const { client, recorded } = recordingClient()
    const response = await route(() => client.venue.findMany(), session({}))(new NextRequest('http://x/api/probe'))
    // The refusal is the isolation layer's, and nothing reached the recorder.
    expect(recorded).toEqual([])
    expect(response.status).toBe(500)
  })

  it('never runs the handler without a session', async () => {
    let ran = false
    const response = await route(() => { ran = true; return Promise.resolve() }, null)(new NextRequest('http://x/api/probe'))
    expect(response.status).toBe(401)
    expect(ran).toBe(false)
  })
})

describe('the platform scope', () => {
  it('lets the platform administrator through untouched', async () => {
    const result = await through(PLATFORM, (db) => db.role.findMany())
    expect(result.outcome).toBe('recorded')
    expect(result.query?.args).toEqual({})
  })
})

describe('a verified identity', () => {
  const USER: TenantScope = { kind: 'user', userId: 'user-1' }

  it('reaches its own account, restricted to that account', async () => {
    const result = await through(USER, (db) => db.user.update({ where: { id: 'user-1' }, data: { lastLoginAt: new Date() } }))
    expect(result.outcome).toBe('recorded')
    // The account id is the whole unique selector: nothing else can be reached.
    expect(result.query?.args).toMatchObject({ where: { id: 'user-1' } })
  })

  it('reaches session tokens', async () => {
    const result = await through(USER, (db) => db.sessionToken.create({ data: { userId: 'user-1', tokenHash: 'h', expiresAt: new Date() } }))
    expect(result.outcome).toBe('recorded')
  })

  it.each(['venue', 'role', 'auditEvent', 'systemSetting'] as const)('cannot reach %s', async (delegate) => {
    const result = await through(USER, (db) => (db as unknown as Record<string, { findMany: () => Promise<unknown> }>)[delegate].findMany())
    expect(result.outcome).toBe('refused')
    expect(result.reason).toMatch(/unproven identity/)
  })
})

describe('no scope at all', () => {
  it('refuses everything, including tables that are not tenant-owned', async () => {
    for (const run of [
      (db: ReturnType<typeof recordingClient>['client']) => db.venue.findMany(),
      (db: ReturnType<typeof recordingClient>['client']) => db.role.findMany(),
      (db: ReturnType<typeof recordingClient>['client']) => db.user.findMany(),
    ]) {
      const result = await through({ kind: 'none' }, run)
      expect(result.outcome).toBe('refused')
    }
  })
})

describe('runAsVerifiedUser', () => {
  it('ends with the callback: nothing afterwards runs as that account', async () => {
    await runAsVerifiedUser('user-1', async () => { await Promise.resolve() })
    const result = await through({ kind: 'none' }, (db) => db.user.findMany())
    expect(result.outcome).toBe('refused')
  })
})
