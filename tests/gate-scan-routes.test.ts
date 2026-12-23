import { runInSessionScope } from '../src/lib/tenant-context'
import { NextRequest } from 'next/server'
import type { SessionPayload } from '../src/lib/auth-server'

const getSessionMock = jest.fn<Promise<SessionPayload | null>, []>()
const prismaMock = {
  match: { findUnique: jest.fn() },
  ticketSerial: { findUnique: jest.fn(), findFirst: jest.fn() },
  gateScan: { findFirst: jest.fn(), create: jest.fn(), count: jest.fn(), findMany: jest.fn() },
  auditEvent: { create: jest.fn() },
}

jest.mock('../src/lib/auth-server', () => ({
  getSession: getSessionMock,
  withSessionScope: (fn: (session: unknown) => Promise<unknown>) => getSessionMock().then((session) => runInSessionScope(session, () => fn(session))),
  withSessionOr: (fallback: unknown, fn: (session: unknown) => Promise<unknown>) => getSessionMock().then((session) => (session ? runInSessionScope(session, () => fn(session)) : fallback)),
  hasPermission: (permissions: string[], required: string | string[]) =>
    (Array.isArray(required) ? required : [required]).every((permission) => permissions.includes(permission)),
}))
jest.mock('../src/lib/prisma', () => ({ prisma: prismaMock }))
jest.mock('qrcode', () => ({
  __esModule: true,
  default: {
    toDataURL: jest.fn().mockResolvedValue('data:image/png;base64,TEST'),
    toString: jest.fn().mockResolvedValue('<svg></svg>'),
  },
}))

import { POST as gateScanPost, GET as gateScanGet } from '../src/app/api/gate-scan/route'
import { POST as qrGeneratePost } from '../src/app/api/qr/generate/route'

// A gate steward is a user of one tenant; the tenant is carried by the session, never the request.
const session: SessionPayload = {
  userId: 'user-1', email: 'gate@example.test', fullName: 'Gate Operator',
  roles: ['OPERATOR'], permissions: ['distribution:read', 'allocations:read'], tenantId: 'tenant-1', tenantBranding: null
}

const VALID_PAYLOAD = 'CRS1:S-12345:match-1:cat-2:iss-9'

function post(body: object): NextRequest {
  return new NextRequest('http://localhost/api/gate-scan', { method: 'POST', body: JSON.stringify(body) })
}

beforeEach(() => {
  jest.clearAllMocks()
  getSessionMock.mockResolvedValue(session)
  prismaMock.match.findUnique.mockResolvedValue({ id: 'match-1', status: 'ACTIVE', title: 'Test Match' })
  prismaMock.ticketSerial.findFirst.mockResolvedValue({
    id: 'serial-1', serialNumber: 'S-12345', status: 'ISSUED',
    inventoryPool: { matchId: 'match-1', ticketCategoryId: 'cat-2' },
  })
  prismaMock.ticketSerial.findUnique.mockResolvedValue({
    id: 'serial-1', serialNumber: 'S-12345',
    inventoryPool: { matchId: 'match-1', ticketCategoryId: 'cat-2' },
  })
  prismaMock.gateScan.findFirst.mockResolvedValue(null)
  prismaMock.gateScan.create.mockResolvedValue({})
  prismaMock.auditEvent.create.mockResolvedValue({})
  prismaMock.gateScan.count.mockResolvedValue(0)
  prismaMock.gateScan.findMany.mockResolvedValue([])
})

describe('gate-scan POST route', () => {
  it('requires authentication', async () => {
    getSessionMock.mockResolvedValue(null)
    const response = await gateScanPost(post({ payload: VALID_PAYLOAD, matchId: 'match-1' }))
    expect(response.status).toBe(401)
    expect(prismaMock.match.findUnique).not.toHaveBeenCalled()
  })

  it('requires distribution:read permission', async () => {
    getSessionMock.mockResolvedValue({ ...session, permissions: [] })
    const response = await gateScanPost(post({ payload: VALID_PAYLOAD, matchId: 'match-1' }))
    expect(response.status).toBe(403)
    expect(prismaMock.match.findUnique).not.toHaveBeenCalled()
  })

  it('rejects invalid request bodies', async () => {
    expect((await gateScanPost(post({ payload: '', matchId: 'match-1' }))).status).toBe(400)
    expect((await gateScanPost(post({ payload: VALID_PAYLOAD }))).status).toBe(400)
    expect((await gateScanPost(post({ payload: VALID_PAYLOAD, matchId: 'match-1', extra: 1 }))).status).toBe(400)
  })

  it('returns 404 for an unknown match', async () => {
    prismaMock.match.findUnique.mockResolvedValue(null)
    const response = await gateScanPost(post({ payload: VALID_PAYLOAD, matchId: 'match-1' }))
    expect(response.status).toBe(404)
    expect(prismaMock.gateScan.create).not.toHaveBeenCalled()
  })

  it('returns 409 for a cancelled match', async () => {
    prismaMock.match.findUnique.mockResolvedValue({ id: 'match-1', status: 'CANCELLED', title: 'Test Match' })
    const response = await gateScanPost(post({ payload: VALID_PAYLOAD, matchId: 'match-1' }))
    expect(response.status).toBe(409)
    expect(prismaMock.gateScan.create).not.toHaveBeenCalled()
  })

  it('accepts a valid scan and returns serial details', async () => {
    const response = await gateScanPost(post({
      payload: VALID_PAYLOAD, matchId: 'match-1', deviceInfo: 'iPhone', location: 'Gate A',
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      success: true, result: 'VALID', serial: { serialNumber: 'S-12345' },
      match: { id: 'match-1', title: 'Test Match' },
    })
    expect(prismaMock.gateScan.create).toHaveBeenCalled()
  })

  it('returns 422 and records a failed scan for a rejected payload', async () => {
    const response = await gateScanPost(post({ payload: 'garbage', matchId: 'match-1' }))
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({ success: false, result: 'MALFORMED', reason: 'MALFORMED' })
    expect(prismaMock.gateScan.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ result: 'MALFORMED', serialId: null }) }),
    )
  })
})

describe('gate-scan GET route', () => {
  it('requires distribution:read or audit:read permission', async () => {
    getSessionMock.mockResolvedValue({ ...session, permissions: [] })
    expect((await gateScanGet(new NextRequest('http://localhost/api/gate-scan?matchId=match-1'))).status).toBe(403)
    getSessionMock.mockResolvedValue({ ...session, permissions: ['audit:read'] })
    expect((await gateScanGet(new NextRequest('http://localhost/api/gate-scan?matchId=match-1'))).status).toBe(200)
  })

  it('validates query parameters', async () => {
    expect((await gateScanGet(new NextRequest('http://localhost/api/gate-scan'))).status).toBe(400)
    expect((await gateScanGet(new NextRequest('http://localhost/api/gate-scan?matchId=match-1&result=BOGUS'))).status).toBe(400)
    expect((await gateScanGet(new NextRequest('http://localhost/api/gate-scan?matchId=match-1&limit=999'))).status).toBe(400)
  })

  it('returns stats and scans', async () => {
    prismaMock.gateScan.count.mockResolvedValue(3)
    prismaMock.gateScan.findMany.mockResolvedValue([{ id: 'scan-1' }])
    const response = await gateScanGet(new NextRequest('http://localhost/api/gate-scan?matchId=match-1&result=VALID&limit=10&offset=5'))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ success: true, total: 3, scans: [{ id: 'scan-1' }] })
    expect(prismaMock.gateScan.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { matchId: 'match-1', result: 'VALID' }, take: 10, skip: 5,
    }))
  })
})

describe('QR generation POST route', () => {
  it('requires authentication and a read permission', async () => {
    getSessionMock.mockResolvedValue(null)
    expect((await qrGeneratePost(post({ serialId: 'serial-1' }))).status).toBe(401)
    getSessionMock.mockResolvedValue({ ...session, permissions: [] })
    expect((await qrGeneratePost(post({ serialId: 'serial-1' }))).status).toBe(403)
  })

  it('returns 404 for an unknown serial', async () => {
    prismaMock.ticketSerial.findUnique.mockResolvedValue(null)
    const response = await qrGeneratePost(post({ serialId: 'serial-1' }))
    expect(response.status).toBe(404)
  })

  it('returns 409 for a serial with no inventory pool', async () => {
    prismaMock.ticketSerial.findUnique.mockResolvedValue({
      id: 'serial-1', serialNumber: 'S-12345', inventoryPool: null,
    })
    const response = await qrGeneratePost(post({ serialId: 'serial-1' }))
    expect(response.status).toBe(409)
  })

  it('generates a QR payload and data URL', async () => {
    const response = await qrGeneratePost(post({ serialId: 'serial-1' }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      success: true,
      data: {
        serialId: 'serial-1', serialNumber: 'S-12345',
        payload: VALID_PAYLOAD.replace(':iss-9', ''),
        qrDataUrl: 'data:image/png;base64,TEST',
      },
    })
  })

  it('rejects invalid request bodies', async () => {
    expect((await qrGeneratePost(post({ serialId: '' }))).status).toBe(400)
    expect((await qrGeneratePost(post({}))).status).toBe(400)
  })
})
