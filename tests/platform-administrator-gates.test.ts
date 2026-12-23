/**
 * Platform administration routes: vendor integration credentials and role definitions.
 *
 * Both change things that belong to the platform itself and are shared by every tenant, so
 * they are for the platform administrator only: a session with no tenant that carries the
 * platform role. A permission such as `settings:write` is not enough on its own, because the
 * seed grants it to the TENANT role MATCH_ADMIN.
 *
 * The guards are tested against the REAL tenant extension (lib/tenant-prisma) and the REAL
 * request funnel (lib/api-server). A recorder stacked inside the isolation layer sees exactly
 * the arguments the isolation layer hands on and resolves them. So a refusal is either the
 * route's own guard (403, nothing sent) or the isolation layer's refusal (500), and the two
 * can be told apart: the guard must come first.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { NextRequest } from 'next/server'
import type { SessionPayload } from '@/lib/auth-server'
import { runInSessionScope, type TenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'

interface Query { model: string; operation: string; args: unknown }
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

import { getSession } from '@/lib/auth-server'
import { requirePlatformAdministrator } from '@/lib/tenant-context'
import { GET as getRoles, POST as createRole } from '@/app/api/admin/roles/route'
import { PATCH as patchRole, DELETE as deleteRole } from '@/app/api/admin/roles/[id]/route'
import { GET as getIntegrations, PATCH as saveIntegrations } from '@/app/api/admin/integrations/route'

const context = (id: string) => ({ params: Promise.resolve({ id }) })
const json = (method: string, path: string, body?: unknown) => new NextRequest(`http://localhost${path}`, {
  method, body: body === undefined ? undefined : JSON.stringify(body),
})

/** Every permission the seed grants to the TENANT role MATCH_ADMIN that these routes look at. */
const TENANT_ADMIN_PERMISSIONS = ['settings:read', 'settings:write', 'roles:read', 'roles:write']

/** A tenant administrator: inside a tenant, and holding the permissions the routes check. */
const TENANT_ADMIN: SessionPayload = {
  userId: 'match-admin', email: 'admin@alpha.test', fullName: 'Alpha Match Admin', roles: ['MATCH_ADMIN'],
  permissions: TENANT_ADMIN_PERMISSIONS, tenantId: 'tenant-alpha', tenantBranding: null,
}
/** The platform administrator: no tenant, platform role. */
const PLATFORM: SessionPayload = {
  ...TENANT_ADMIN, userId: 'root', email: 'root@platform.test', fullName: 'Platform Admin',
  roles: ['SUPER_ADMIN'], tenantId: null,
}
/** A tenant user that also carries the platform role: a misconfiguration, treated as the tenant. */
const BOTH: SessionPayload = { ...TENANT_ADMIN, roles: ['SUPER_ADMIN'] }
/** No tenant and no platform role: nobody in particular. */
const NEITHER: SessionPayload = { ...TENANT_ADMIN, roles: ['AUDITOR'], tenantId: null }

/** A recording client: the isolation layer rewrites, the recorder captures and resolves. */
function recordingClient() {
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  const recorder = Prisma.defineExtension({
    name: 'recorder',
    query: {
      $allOperations({ model, operation, args }) {
        sent.push({ model: String(model), operation, args })
        if (['findUnique', 'findFirst', 'findMany'].includes(operation)) {
          return Promise.resolve(operation === 'findMany' ? [] : { id: 'x', name: 'EVENT_COORDINATOR', isSystem: false, isActive: true })
        }
        // `count` resolves to a plain number; `deleteMany`/`createMany` to `{ count }`.
        if (operation === 'count') return Promise.resolve(1)
        return Promise.resolve({ count: 1, id: 'x' })
      },
    },
  })
  return base.$extends(tenantIsolationExtension()).$extends(recorder)
}

/** Installs a recording client and runs a transaction on it, as a route's `$transaction` would. */
function useRecordingClient() {
  const client = recordingClient() as unknown as { [key: string]: unknown }
  prismaMock.$transaction.mockImplementation(async (work: (tx: unknown) => Promise<unknown>) => work(client))
  Object.assign(prismaMock, client)
}

const platformWrites = () => sent.filter((query) => ['Role', 'Permission', 'RolePermission', 'PlatformSetting'].includes(query.model))

beforeEach(() => { sent.length = 0; jest.mocked(getSession).mockReset(); useRecordingClient() })

describe('requirePlatformAdministrator', () => {
  it('passes only for a session with no tenant that carries the platform role', () => {
    expect(() => requirePlatformAdministrator(PLATFORM)).not.toThrow()
  })

  it.each([
    ['a tenant administrator', TENANT_ADMIN],
    ['a tenant user also carrying the platform role', BOTH],
    ['a session with neither a tenant nor the platform role', NEITHER],
  ] as const)('refuses %s with 403', (_label, session) => {
    const attempt = () => requirePlatformAdministrator(session)
    expect(attempt).toThrow(expect.objectContaining({ status: 403 }))
    expect(() => attempt()).toThrow(/platform administrator/i)
  })
})

describe('GET /api/admin/integrations as a tenant administrator', () => {
  it('is refused by the route guard before anything is sent, despite holding settings:read', async () => {
    jest.mocked(getSession).mockResolvedValue(TENANT_ADMIN)
    const response = await getIntegrations(json('GET', '/api/admin/integrations'))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ success: false, error: expect.stringContaining('platform administrator') })
    expect(sent).toEqual([])
  })
})

describe('PATCH /api/admin/integrations as a tenant administrator', () => {
  it('is refused by the route guard and writes no vendor credential, despite holding settings:write', async () => {
    jest.mocked(getSession).mockResolvedValue(TENANT_ADMIN)
    const response = await saveIntegrations(json('PATCH', '/api/admin/integrations', {
      values: { 'integration.smtp.host': 'smtp.evil.test', 'integration.smtp.password': 'p' },
    }))
    expect(response.status).toBe(403)
    expect(platformWrites()).toEqual([])
    expect(sent).toEqual([])
  })
})

describe('PATCH /api/admin/integrations as the platform administrator', () => {
  it('still requires settings:write', async () => {
    jest.mocked(getSession).mockResolvedValue({ ...PLATFORM, permissions: ['settings:read'] })
    const response = await saveIntegrations(json('PATCH', '/api/admin/integrations', { values: { 'integration.smtp.host': 'smtp.ok.test' } }))
    expect(response.status).toBe(403)
    expect(sent).toEqual([])
  })

  it('saves vendor credentials when permitted', async () => {
    jest.mocked(getSession).mockResolvedValue(PLATFORM)
    const response = await saveIntegrations(json('PATCH', '/api/admin/integrations', { values: { 'integration.smtp.host': 'smtp.ok.test' } }))
    expect(response.status).toBe(200)
    expect(platformWrites().map((query) => `${query.model}.${query.operation}`)).toEqual(['PlatformSetting.upsert'])
  })
})

describe('GET /api/admin/roles as a tenant administrator', () => {
  it('is refused by the route guard, despite holding roles:read', async () => {
    jest.mocked(getSession).mockResolvedValue(TENANT_ADMIN)
    const response = await getRoles(json('GET', '/api/admin/roles'))
    expect(response.status).toBe(403)
    expect(sent).toEqual([])
  })
})

describe('GET /api/admin/roles as the platform administrator', () => {
  it('still requires roles:read', async () => {
    jest.mocked(getSession).mockResolvedValue({ ...PLATFORM, permissions: [] })
    expect((await getRoles(json('GET', '/api/admin/roles'))).status).toBe(403)
    expect(sent).toEqual([])
  })

  it('lists role definitions when permitted', async () => {
    jest.mocked(getSession).mockResolvedValue(PLATFORM)
    expect((await getRoles(json('GET', '/api/admin/roles'))).status).toBe(200)
    expect(sent.map((query) => `${query.model}.${query.operation}`).sort()).toEqual(['Permission.findMany', 'Role.findMany'])
  })
})

describe('POST /api/admin/roles as a tenant administrator', () => {
  it('is refused by the route guard and creates no role, despite holding roles:write', async () => {
    jest.mocked(getSession).mockResolvedValue(TENANT_ADMIN)
    const response = await createRole(json('POST', '/api/admin/roles', {
      name: 'TENANT_MADE', displayName: 'Tenant Made', permissionIds: ['perm-1'],
    }))
    expect(response.status).toBe(403)
    expect(platformWrites()).toEqual([])
    expect(sent).toEqual([])
  })
})

describe('POST /api/admin/roles as the platform administrator', () => {
  it('still requires roles:write', async () => {
    jest.mocked(getSession).mockResolvedValue({ ...PLATFORM, permissions: ['roles:read'] })
    const response = await createRole(json('POST', '/api/admin/roles', {
      name: 'TENANT_MADE', displayName: 'Tenant Made', permissionIds: ['perm-1'],
    }))
    expect(response.status).toBe(403)
    expect(sent).toEqual([])
  })

  it('creates the role when permitted', async () => {
    jest.mocked(getSession).mockResolvedValue(PLATFORM)
    const response = await createRole(json('POST', '/api/admin/roles', {
      name: 'PLATFORM_MADE', displayName: 'Platform Made', permissionIds: ['perm-1'],
    }))
    expect(response.status).toBe(201)
    expect(platformWrites().map((query) => `${query.model}.${query.operation}`)).toContain('Role.create')
  })
})

describe('PATCH /api/admin/roles/[id] as a tenant administrator', () => {
  it('is refused by the route guard and rewrites no permission set, despite holding roles:write', async () => {
    jest.mocked(getSession).mockResolvedValue(TENANT_ADMIN)
    const response = await patchRole(json('PATCH', '/api/admin/roles/role-9', { permissionIds: ['perm-1'] }), context('role-9'))
    expect(response.status).toBe(403)
    expect(platformWrites()).toEqual([])
    expect(sent).toEqual([])
  })
})

describe('PATCH /api/admin/roles/[id] as the platform administrator', () => {
  it('still requires roles:write', async () => {
    jest.mocked(getSession).mockResolvedValue({ ...PLATFORM, permissions: ['roles:read'] })
    const response = await patchRole(json('PATCH', '/api/admin/roles/role-9', { displayName: 'Renamed' }), context('role-9'))
    expect(response.status).toBe(403)
    expect(sent).toEqual([])
  })

  it('rewrites the permission set when permitted', async () => {
    jest.mocked(getSession).mockResolvedValue(PLATFORM)
    const response = await patchRole(json('PATCH', '/api/admin/roles/role-9', { permissionIds: ['perm-1'] }), context('role-9'))
    expect(response.status).toBe(200)
    expect(platformWrites().map((query) => `${query.model}.${query.operation}`)).toContain('Role.update')
  })
})

describe('DELETE /api/admin/roles/[id]', () => {
  it('still requires the SUPER_ADMIN role: a tenant administrator is refused before anything is sent', async () => {
    jest.mocked(getSession).mockResolvedValue(TENANT_ADMIN)
    const response = await deleteRole(json('DELETE', '/api/admin/roles/role-9'), context('role-9'))
    expect(response.status).toBe(403)
    expect(sent).toEqual([])
  })

  it('refuses a tenant user that carries SUPER_ADMIN: being inside a tenant is not the platform', async () => {
    // The role check alone would let this through; the platform check is what refuses it.
    jest.mocked(getSession).mockResolvedValue({ ...BOTH, permissions: ['roles:write', 'users:write'] })
    const response = await deleteRole(json('DELETE', '/api/admin/roles/role-9'), context('role-9'))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ success: false, error: expect.stringContaining('platform administrator') })
    expect(sent).toEqual([])
  })
})

describe('why the guard comes first: what the isolation layer would do without it', () => {
  it('refuses a tenant session a read of the role table with a server error, not a clean 403', async () => {
    // Documents the gap the route guard closes: a permission check alone let a tenant
    // administrator reach this point, and the refusal was the data layer's (an HTTP 500).
    const scope: TenantScope = { kind: 'tenant', tenantId: 'tenant-alpha' }
    const client = recordingClient() as unknown as { role: { findMany: () => Promise<unknown> } }
    await expect(runWithTenantScopeFor(scope, client)).rejects.toMatchObject({ name: 'PrismaClientKnownRequestError' })
    expect(sent).toEqual([])
  })
})

/** Runs a role read in `scope` on `client`; isolated so the probe above reads clearly. */
function runWithTenantScopeFor(scope: TenantScope, client: { role: { findMany: () => Promise<unknown> } }) {
  const { runWithTenantScope } = jest.requireActual('@/lib/tenant-context') as typeof import('@/lib/tenant-context')
  return runWithTenantScope(scope, async () => { await client.role.findMany() })
}
