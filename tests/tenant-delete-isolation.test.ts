/**
 * Deleting a tenant's records, against the REAL tenant extension.
 *
 * These routes remove a tenant's business data and take the record id from the request. They
 * are therefore tested on what would actually reach the database:
 *
 *   - inside a tenant, every delete is bound to that tenant, so an id naming another tenant's
 *     record can match nothing;
 *   - in the platform scope a delete would reach EVERY tenant's rows, so the routes refuse.
 *
 * No database: a recorder stacked inside the isolation layer records each query's final
 * arguments and resolves it.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { NextRequest } from 'next/server'
import type { SessionPayload } from '@/lib/auth-server'
import { runInSessionScope, type TenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'

interface Query { model: string; operation: string; args: { where?: unknown } }
const sent: Query[] = []

const prismaMock = {
  $transaction: jest.fn(),
  $extends: undefined as unknown,
}

jest.mock('@/lib/prisma', () => ({ prisma: prismaMock }))
// Sessions are supplied directly; the handler runs in the scope that belongs to the session,
// exactly as the real withSessionScope does.
jest.mock('@/lib/auth-server', () => {
  const getSession = jest.fn<Promise<SessionPayload | null>, []>()
  return {
    ...jest.requireActual('@/lib/auth-server'),
    getSession,
    withSessionScope: (fn: (session: SessionPayload | null) => Promise<unknown>) =>
      getSession().then((session: SessionPayload | null) => runInSessionScope(session, () => fn(session))),
  }
})
jest.mock('@/lib/god-mode', () => ({ setGodMode: jest.fn(), godModeUser: jest.fn() }))

import { getSession } from '@/lib/auth-server'
import { DELETE as deleteMatch } from '@/app/api/matches/[id]/route'
import { DELETE as deleteVenue } from '@/app/api/venues/[id]/route'
import { DELETE as deleteInventory } from '@/app/api/inventory/[id]/route'

const context = (id: string) => ({ params: Promise.resolve({ id }) })
const request = () => new NextRequest('http://localhost/api/x', { method: 'DELETE' })

const TENANT_A: SessionPayload = {
  userId: 'admin-a', email: 'a@alpha.test', fullName: 'Alpha Admin', roles: ['SUPER_ADMIN'],
  permissions: ['matches:delete'], tenantId: 'tenant-alpha', tenantBranding: null,
}
const PLATFORM: SessionPayload = { ...TENANT_A, userId: 'root', email: 'root@platform.test', tenantId: null }

/** A recording client: the isolation layer rewrites, the recorder captures and resolves. */
function recordingClient() {
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  const recorder = Prisma.defineExtension({
    name: 'recorder',
    query: {
      $allOperations({ model, operation, args }) {
        sent.push({ model: String(model), operation, args: args as Query['args'] })
        // A lookup finds a record (so the handler proceeds); a write reports one affected row.
        if (['findUnique', 'findFirst', 'findMany'].includes(operation)) {
          return Promise.resolve(operation === 'findMany' ? [{ id: 'x' }] : { id: 'x', title: 'T', name: 'V', _count: {} })
        }
        return Promise.resolve({ count: 1, id: 'x' })
      },
    },
  })
  return base.$extends(tenantIsolationExtension()).$extends(recorder)
}

/** Installs a recording client and runs a transaction on it, as the route's `$transaction` would. */
function useRecordingClient() {
  const client = recordingClient() as unknown as { [key: string]: unknown }
  prismaMock.$transaction.mockImplementation(async (work: (tx: unknown) => Promise<unknown>) => work(client))
  Object.assign(prismaMock, client)
}

const deletes = () => sent.filter((query) => ['delete', 'deleteMany', 'updateMany'].includes(query.operation))

beforeEach(() => { sent.length = 0; jest.mocked(getSession).mockReset(); useRecordingClient() })

describe('deleting a match as a tenant administrator', () => {
  it('binds every delete to the administrator\'s own tenant', async () => {
    jest.mocked(getSession).mockResolvedValue(TENANT_A)
    const response = await deleteMatch(request(), context('match-of-tenant-beta'))
    expect(response.status).toBe(200)
    const writes = deletes()
    expect(writes.length).toBeGreaterThan(0)
    // Every write is bound to the tenant: directly on tables that carry tenantId, or through
    // its user on the role-grant table, which has no tenant column of its own. A unique-where
    // write (delete or update by id) carries the tenant beside its selector, since a bare AND is
    // not a valid unique where; a bulk write carries it as the first AND term.
    const tenantFilter = (query: Query) => {
      const where = query.args.where as { AND?: unknown[]; tenantId?: string } | undefined
      if (where?.tenantId === 'tenant-alpha') return 'bound'
      if (!where || !Array.isArray(where.AND) || where.AND.length !== 2) return 'no tenant filter'
      const first = JSON.stringify(where.AND[0])
      return first === JSON.stringify({ tenantId: 'tenant-alpha' }) || first === JSON.stringify({ user: { tenantId: 'tenant-alpha' } })
        ? 'bound' : 'unexpected filter ' + first
    }
    expect(writes.map((query) => `${query.model}.${query.operation}: ${tenantFilter(query)}`)).toEqual(
      writes.map((query) => `${query.model}.${query.operation}: bound`),
    )
  })
})

describe('deleting a tenant\'s records as the platform administrator', () => {
  it.each([
    ['match', deleteMatch],
    ['venue', deleteVenue],
    ['inventory pool', deleteInventory],
  ] as const)('refuses to delete a %s and sends nothing to the database', async (_label, route) => {
    jest.mocked(getSession).mockResolvedValue(PLATFORM)
    const response = await route(request(), context('record-of-tenant-beta'))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ error: expect.stringContaining('belongs to a tenant') })
    expect(sent).toEqual([])
  })
})

describe('without a session', () => {
  it('refuses and sends nothing', async () => {
    jest.mocked(getSession).mockResolvedValue(null)
    expect((await deleteMatch(request(), context('m'))).status).toBe(401)
    expect(sent).toEqual([])
  })
})

describe('what the platform scope would have allowed', () => {
  it('is an unqualified delete - the reason the routes refuse it', async () => {
    // Documents the hazard the guard closes. Not a route call: the raw extension, in the
    // platform scope, with an id from another tenant.
    const client = recordingClient() as unknown as { match: { delete: (args: unknown) => Promise<unknown> } }
    await runInSessionScope(PLATFORM, async () => { await client.match.delete({ where: { id: 'match-of-tenant-beta' } }) })
    expect(sent[0].args).toEqual({ where: { id: 'match-of-tenant-beta' } })
  })

  it('a tenant session cannot reach: the same delete is bound to its tenant', async () => {
    const client = recordingClient() as unknown as { match: { delete: (args: unknown) => Promise<unknown> } }
    const scope: TenantScope = { kind: 'tenant', tenantId: 'tenant-alpha' }
    await runInSessionScope(null, () => undefined)
    const { runWithTenantScope } = jest.requireActual('@/lib/tenant-context') as typeof import('@/lib/tenant-context')
    await runWithTenantScope(scope, async () => { await client.match.delete({ where: { id: 'match-of-tenant-beta' } }) })
    // Bound to the tenant beside the unique selector (a bare AND is not a valid unique where), so
    // beta's id can match no row of alpha's scope.
    expect(sent[0].args).toEqual({ where: { id: 'match-of-tenant-beta', tenantId: 'tenant-alpha' } })
  })
})
