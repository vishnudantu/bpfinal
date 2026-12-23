import type { SessionPayload } from '@/lib/auth-core'
import { runInSessionScope, tenantScopeForSession } from '@/lib/tenant-context'
jest.mock('@/lib/prisma', () => ({
  prisma: {
    $transaction: jest.fn(),
    request: { aggregate: jest.fn() }, match: { findMany: jest.fn() },
    inventoryPool: { findMany: jest.fn(), aggregate: jest.fn() }, quotaPool: { aggregate: jest.fn() },
    allocation: { aggregate: jest.fn() }, ticketIssuance: { aggregate: jest.fn() },
    ticketCategory: { findMany: jest.fn() }, systemSetting: { findUnique: jest.fn() },
    requestItem: { aggregate: jest.fn() },
  },
}))
jest.mock('@/lib/auth-server', () => {
  // One mock, referenced by both getSession and its scope runner, so the session the suite
  // configures through jest.mocked(getSession) is the one the handler is scoped to.
  const mockGetSession = jest.fn<Promise<SessionPayload | null>, []>()
  return {
    ...jest.requireActual('@/lib/auth-server'),
    getSession: mockGetSession,
    withSessionScope: (fn: (session: unknown) => Promise<unknown>) =>
      mockGetSession().then((session) => runInSessionScope(session, () => fn(session))),
    withSessionOr: (fallback: unknown, fn: (session: unknown) => Promise<unknown>) =>
      mockGetSession().then((session) => (session ? runInSessionScope(session, () => fn(session)) : fallback)),
  }
})
jest.mock('@/lib/integrations', () => ({
  getIntegrationConfig: jest.fn().mockResolvedValue({}),
  configValue: jest.fn().mockReturnValue('499'),
}))

import { NextRequest } from 'next/server'
import { GET as reports } from '@/app/api/reports/route'
import { GET as revenue } from '@/app/api/revenue/route'
import { getSession } from '@/lib/auth-server'
import { prisma } from '@/lib/prisma'

beforeEach(() => {
  jest.mocked(prisma.$transaction).mockImplementation(async (read: any) => read(prisma))
  // A report viewer is a user of one tenant. The set-off is read for that tenant, never another.
  jest.mocked(getSession).mockResolvedValue({
    userId: 'tester', email: 'tester@example.test', fullName: 'Tester', roles: [], permissions: ['reports:read'],
    tenantId: 'tenant-1', tenantBranding: null,
  })
  const aggregate = { _count: { _all: 0 }, _sum: {} }
  jest.mocked(prisma.request.aggregate).mockResolvedValue(aggregate as never)
  jest.mocked(prisma.inventoryPool.aggregate).mockResolvedValue(aggregate as never)
  jest.mocked(prisma.quotaPool.aggregate).mockResolvedValue(aggregate as never)
  jest.mocked(prisma.allocation.aggregate).mockResolvedValue(aggregate as never)
  jest.mocked(prisma.ticketIssuance.aggregate).mockResolvedValue(aggregate as never)
  jest.mocked(prisma.requestItem.aggregate).mockResolvedValue({ _sum: { approvedQuantity: 9, issuedQuantity: 6, allocatedQuantity: 8 } } as never)
  jest.mocked(prisma.ticketCategory.findMany).mockResolvedValue([])
  jest.mocked(prisma.systemSetting.findUnique).mockResolvedValue({ value: '499' } as never)
  const match = { id: 'match-1', title: 'Home match' }
  jest.mocked(prisma.match.findMany).mockResolvedValue([match] as never)
  const common = { match, ticketCategory: { displayName: 'Suite' } }
  jest.mocked(prisma.inventoryPool.findMany).mockResolvedValue([
    { ...common, ticketPurpose: 'COMPLIMENTARY', issuedQuantity: 1, faceValue: 1200 },
    { ...common, ticketPurpose: 'PURCHASE', issuedQuantity: 2, faceValue: 900 },
    { ...common, ticketPurpose: 'MIXED', issuedQuantity: 3, faceValue: 800 },
  ] as never)
})

it('reports each issued ticket once and excludes unclassified issuance from purpose values', async () => {
  const response = await reports(new NextRequest('http://localhost/api/reports?matchId=match-1'))
  expect(response.status).toBe(200)
  expect((await response.json()).summary.purposeBreakdown).toEqual({
    COMPLIMENTARY: { pools: 1, issued: 1, value: 499 },
    PURCHASE: { pools: 1, issued: 2, value: 1800 },
    MIXED: { pools: 1, issued: 3, value: null },
  })
})

it('returns match IDs and keeps mixed issuance out of revenue while preserving the total issued count', async () => {
  const response = await revenue(new NextRequest('http://localhost/api/revenue?matchId=match-1'))
  expect(response.status).toBe(200)
  expect(prisma.inventoryPool.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { matchId: 'match-1' } }))
  expect(await response.json()).toMatchObject({
    matches: [{ id: 'match-1', title: 'Home match' }],
    totals: { complimentaryIssued: 1, saleIssued: 2, unclassifiedIssued: 3, totalIssued: 6, totalRevenue: 2299, pendingAllocated: 2 },
  })
})

it.each([[0, 0], [1, null], [25, 550000]])('values a 25-ticket suite with %i issued consistently', async (issuedQuantity, expected) => {
  jest.mocked(prisma.inventoryPool.findMany).mockResolvedValue([{
    ticketPurpose: 'PURCHASE', pricingUnit: 'PER_SUITE', totalQuantity: 25, faceValue: 550000,
    issuedQuantity, match: { title: 'Home match' }, ticketCategory: { displayName: 'Suite-5' },
  }] as never)
  const report = await reports(new NextRequest('http://localhost/api/reports'))
  const sales = await revenue(new NextRequest('http://localhost/api/revenue'))
  expect((await report.json()).summary.purposeBreakdown.PURCHASE.value).toBe(expected)
  expect((await sales.json()).rows[0].saleRevenue).toBe(expected)
})

describe('reports and the tenant boundary', () => {
  it('reads the set-off for the session tenant only', async () => {
    jest.mocked(prisma.systemSetting.findUnique).mockClear()
    expect((await reports(new NextRequest('http://localhost/api/reports'))).status).toBe(200)
    expect(prisma.systemSetting.findUnique).toHaveBeenCalledTimes(1)
    expect(prisma.systemSetting.findUnique).toHaveBeenCalledWith({
      where: { tenantId_key: { tenantId: 'tenant-1', key: 'pricing.complimentary_setoff_per_ticket' } },
      select: { value: true },
    })
  })

  it('serves the platform administrator without looking up any tenant set-off', async () => {
    jest.mocked(getSession).mockResolvedValue({
      userId: 'platform-admin', email: 'admin@example.test', fullName: 'Platform Administrator',
      roles: ['SUPER_ADMIN'], permissions: ['reports:read'], tenantId: null, tenantBranding: null,
    })
    jest.mocked(prisma.systemSetting.findUnique).mockClear()
    const response = await reports(new NextRequest('http://localhost/api/reports'))
    expect(response.status).toBe(200)
    // No tenant of its own: there is no single tenant policy to read.
    expect(prisma.systemSetting.findUnique).not.toHaveBeenCalled()
  })

  it('gives a session that belongs to no tenant and holds no platform role no tenant scope', async () => {
    const orphan = {
      userId: 'orphan', email: 'orphan@example.test', fullName: 'Orphan',
      roles: [], permissions: ['reports:read'], tenantId: null, tenantBranding: null,
    }
    // Such a user gets no tenant scope: every tenant-owned read is refused in it (proved in
    // tests/tenant-extension-policy.test.ts). In production the session is refused before any
    // handler runs at all (lib/auth-server resolveSession -> 401), so no report is ever produced.
    expect(tenantScopeForSession(orphan)).toEqual({ kind: 'none' })
  })
})
