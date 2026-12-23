import { runInSessionScope } from '../src/lib/tenant-context'
import { NextRequest } from 'next/server'
import type { SessionPayload } from '../src/lib/auth-core'

const prismaMock = {
  quotaTemplate: { findMany: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn(), findUnique: jest.fn() },
  quotaPool: { count: jest.fn() },
  auditEvent: { create: jest.fn() },
  $transaction: jest.fn(),
}

jest.mock('../src/lib/prisma', () => ({ prisma: prismaMock }))

const getSessionMock = jest.fn<Promise<SessionPayload | null>, []>()
jest.mock('../src/lib/auth-server', () => ({
  ...jest.requireActual('../src/lib/auth-server'),
  getSession: getSessionMock, withSessionScope: (fn: (session: unknown) => Promise<unknown>) => getSessionMock().then((session) => runInSessionScope(session, () => fn(session))), withSessionOr: (fallback: unknown, fn: (session: unknown) => Promise<unknown>) => getSessionMock().then((session) => (session ? runInSessionScope(session, () => fn(session)) : fallback)),
}))

import { GET as listTemplates, POST as createTemplate } from '../src/app/api/quota-templates/route'
import { PATCH as patchTemplate, DELETE as deleteTemplate } from '../src/app/api/quota-templates/[id]/route'

const admin: SessionPayload = {
  userId: 'admin-1', email: 'admin@example.test', fullName: 'Admin',
  roles: ['MATCH_ADMIN'], permissions: ['quotas:read', 'quotas:write'], tenantId: 'tenant-1', tenantBranding: null
}
const viewer: SessionPayload = {
  userId: 'user-2', email: 'viewer@example.test', fullName: 'Viewer',
  roles: ['AUDITOR'], permissions: ['quotas:read'], tenantId: 'tenant-1', tenantBranding: null
}

function request(path: string, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST', body: body === undefined ? undefined : JSON.stringify(body),
  })
}
function context(id: string) {
  return { params: Promise.resolve({ id }) }
}

beforeEach(() => {
  getSessionMock.mockResolvedValue(admin)
  prismaMock.$transaction.mockImplementation(async (callback: (tx: unknown) => unknown) => callback(prismaMock))
  prismaMock.auditEvent.create.mockResolvedValue({ id: 'audit-1' })
  prismaMock.quotaTemplate.create.mockResolvedValue({ id: 'tpl-1', name: 'APEX_ALLOCATION', displayName: 'Apex Allocation' })
  prismaMock.quotaTemplate.findUnique.mockResolvedValue({ id: 'tpl-1', name: 'APEX_ALLOCATION', displayName: 'Apex Allocation', isActive: true })
  prismaMock.quotaTemplate.update.mockResolvedValue({ id: 'tpl-1', displayName: 'Renamed' })
})

describe('quota template management', () => {
  it('lists active templates', async () => {
    prismaMock.quotaTemplate.findMany.mockResolvedValue([{ id: 'tpl-1', name: 'APEX_ALLOCATION' }])
    expect((await listTemplates(new NextRequest('http://localhost/api/quota-templates'), admin as never)).status).toBe(200)
  })

  it('normalises the name and creates a template with an audit event', async () => {
    const response = await createTemplate(request('/api/quota-templates', { name: 'district collector', displayName: 'District Collector Allocation' }))
    expect(response.status).toBe(201)
    // The template is owned by the administrator's tenant, taken from the session.
    expect(prismaMock.quotaTemplate.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ name: 'DISTRICT_COLLECTOR', tenantId: 'tenant-1' }) }))
    expect(prismaMock.auditEvent.create).toHaveBeenCalled()
  })

  it('refuses a platform administrator: a template belongs to a tenant and the platform has none', async () => {
    // Platform administration and tenant administration are separate. There is no default
    // tenant a platform administrator's record could be filed under, so nothing is written.
    getSessionMock.mockResolvedValue({ ...admin, userId: 'root', roles: ['SUPER_ADMIN'], tenantId: null })
    const response = await createTemplate(request('/api/quota-templates', { name: 'district collector', displayName: 'District Collector Allocation' }))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ error: expect.stringContaining('platform administrator cannot create tenant records') })
    expect(prismaMock.quotaTemplate.create).not.toHaveBeenCalled()
    expect(prismaMock.auditEvent.create).not.toHaveBeenCalled()
  })

  it('rejects a request that tries to name a tenant: the body cannot carry one at all', async () => {
    prismaMock.quotaTemplate.create.mockClear()
    const response = await createTemplate(request('/api/quota-templates', { name: 'district collector', displayName: 'D', tenantId: 'tenant-other' }))
    // The request schema is strict, so an unknown field is refused before anything is written.
    expect(response.status).toBe(400)
    expect(prismaMock.quotaTemplate.create).not.toHaveBeenCalled()
  })

  it('requires quotas:write to create or edit', async () => {
    getSessionMock.mockResolvedValue(viewer)
    expect((await createTemplate(request('/api/quota-templates', { name: 'X', displayName: 'X Allocation' }))).status).toBe(403)
    expect((await patchTemplate(request('/api/quota-templates/tpl-1', { displayName: 'Renamed' }), context('tpl-1'))).status).toBe(403)
  })

  // A quota template belongs to a tenant, so template deletion is done by a super administrator
  // of that tenant. (The platform administrator has no tenant and is refused, as for creation.)
  const tenantSuperAdmin: SessionPayload = { ...admin, roles: ['SUPER_ADMIN'] }

  it('blocks deleting a template that match quotas reference', async () => {
    getSessionMock.mockResolvedValue(tenantSuperAdmin)
    prismaMock.quotaPool.count.mockResolvedValue(3)
    expect((await deleteTemplate(request('/api/quota-templates/tpl-1'), context('tpl-1'))).status).toBe(409)
    prismaMock.quotaPool.count.mockResolvedValue(0)
    expect((await deleteTemplate(request('/api/quota-templates/tpl-1'), context('tpl-1'))).status).toBe(200)
    expect(prismaMock.quotaTemplate.delete).toHaveBeenCalledWith({ where: { id: 'tpl-1' } })
  })

  it('restricts deletion to super administrators', async () => {
    getSessionMock.mockResolvedValue({ ...admin, roles: ['QUOTA_CONTROLLER'], permissions: ['quotas:read', 'quotas:write'] })
    expect((await deleteTemplate(request('/api/quota-templates/tpl-1'), context('tpl-1'))).status).toBe(403)
  })
})
