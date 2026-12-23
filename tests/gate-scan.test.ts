jest.mock('@/lib/prisma', () => ({
  prisma: {
    ticketSerial: { findFirst: jest.fn(), findUnique: jest.fn() },
    gateScan: { findFirst: jest.fn(), create: jest.fn(), count: jest.fn(), findMany: jest.fn() },
    auditEvent: { create: jest.fn() },
    match: { findUnique: jest.fn() },
  },
}))

import { prisma } from '@/lib/prisma'
import { verifyAndRecordScan, recordFailedScan, getScanStats, listScans } from '@/lib/gate-scan'
import { runWithTenantScope } from '@/lib/tenant-context'

/** The scope a gate steward's request always runs in (see api/gate-scan/route.ts). */
const TENANT = { kind: 'tenant', tenantId: 'tenant-1' } as const
/** Calls a scan function the way the route does: inside the session's tenant scope. */
const inTenant = <T>(fn: () => T): T => runWithTenantScope(TENANT, fn)

const mockedPrisma = prisma as unknown as {
  ticketSerial: { findFirst: jest.Mock; findUnique: jest.Mock }
  gateScan: { findFirst: jest.Mock; create: jest.Mock; count: jest.Mock; findMany: jest.Mock }
  auditEvent: { create: jest.Mock }
  match: { findUnique: jest.Mock }
}

const VALID_PAYLOAD = 'CRS1:S-12345:match-1:cat-2:iss-9'

beforeEach(() => {
  jest.clearAllMocks()
  mockedPrisma.ticketSerial.findFirst.mockResolvedValue({
    id: 'serial-1',
    serialNumber: 'S-12345',
    status: 'ISSUED',
    inventoryPool: { matchId: 'match-1', ticketCategoryId: 'cat-2' },
  })
  mockedPrisma.gateScan.findFirst.mockResolvedValue(null)
  mockedPrisma.gateScan.create.mockResolvedValue({})
  mockedPrisma.auditEvent.create.mockResolvedValue({})
})

describe('verifyAndRecordScan', () => {
  it('accepts a valid issued serial and records the scan', async () => {
    const result = await inTenant(() => verifyAndRecordScan(VALID_PAYLOAD, 'match-1', 'user-1', 'iPhone', 'Gate A'))

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.status).toBe('VALID')
      expect(result.serial).toEqual({
        id: 'serial-1',
        serialNumber: 'S-12345',
        status: 'ISSUED',
        matchId: 'match-1',
        categoryId: 'cat-2',
        issuanceId: 'iss-9',
      })
    }
    expect(mockedPrisma.gateScan.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          matchId: 'match-1',
          serialId: 'serial-1',
          scannedById: 'user-1',
          result: 'VALID',
          deviceInfo: 'iPhone',
          location: 'Gate A',
          rawPayload: VALID_PAYLOAD,
          // Ownership comes from the session's tenant scope, never from the payload.
          tenantId: 'tenant-1',
        }),
      }),
    )
    // SEC-02: audit event written for the valid scan
    expect(mockedPrisma.auditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          matchId: 'match-1',
          entityType: 'GATE_SCAN',
          entityId: 'serial-1',
          action: 'SCAN_VALID',
          severity: 'INFO',
          tenantId: 'tenant-1',
          newValues: expect.stringContaining('"serialNumber":"S-12345"'),
        }),
      }),
    )
  })

  it('records nothing when no tenant scope has been established', async () => {
    // No session means no tenant: the write is refused instead of creating an unowned row.
    await expect(verifyAndRecordScan(VALID_PAYLOAD, 'match-1', 'user-1')).rejects.toThrow(/requires a tenant scope/)
    expect(mockedPrisma.gateScan.create).not.toHaveBeenCalled()
    expect(mockedPrisma.auditEvent.create).not.toHaveBeenCalled()
  })

  it('rejects a malformed payload without touching the database', async () => {
    const result = await inTenant(() => verifyAndRecordScan('not-a-qr', 'match-1', 'user-1'))

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.status).toBe('MALFORMED')
      expect(result.reason).toBe('MALFORMED')
    }
    expect(mockedPrisma.ticketSerial.findFirst).not.toHaveBeenCalled()
    expect(mockedPrisma.gateScan.create).not.toHaveBeenCalled()
    expect(mockedPrisma.auditEvent.create).not.toHaveBeenCalled()
  })

  it('rejects a payload from a different match', async () => {
    const result = await inTenant(() => verifyAndRecordScan(VALID_PAYLOAD, 'match-2', 'user-1'))

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.status).toBe('WRONG_MATCH')
    expect(mockedPrisma.ticketSerial.findFirst).not.toHaveBeenCalled()
    expect(mockedPrisma.gateScan.create).not.toHaveBeenCalled()
  })

  it('rejects a serial that does not exist', async () => {
    mockedPrisma.ticketSerial.findFirst.mockResolvedValue(null)
    const result = await inTenant(() => verifyAndRecordScan(VALID_PAYLOAD, 'match-1', 'user-1'))

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.status).toBe('NOT_FOUND')
    expect(mockedPrisma.gateScan.create).not.toHaveBeenCalled()
    expect(mockedPrisma.auditEvent.create).not.toHaveBeenCalled()
  })

  it('rejects a serial with no inventory pool', async () => {
    mockedPrisma.ticketSerial.findFirst.mockResolvedValue({
      id: 'serial-1', serialNumber: 'S-12345', status: 'ISSUED', inventoryPool: null,
    })
    const result = await inTenant(() => verifyAndRecordScan(VALID_PAYLOAD, 'match-1', 'user-1'))

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.status).toBe('INVALID')
      expect(result.reason).toContain('no inventory pool')
    }
    expect(mockedPrisma.gateScan.create).not.toHaveBeenCalled()
  })

  it('rejects a serial whose pool belongs to a different match', async () => {
    mockedPrisma.ticketSerial.findFirst.mockResolvedValue({
      id: 'serial-1', serialNumber: 'S-12345', status: 'ISSUED',
      inventoryPool: { matchId: 'match-2', ticketCategoryId: 'cat-2' },
    })
    const result = await inTenant(() => verifyAndRecordScan(VALID_PAYLOAD, 'match-1', 'user-1'))

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.status).toBe('WRONG_MATCH')
      expect(result.reason).toContain('match-2')
    }
    expect(mockedPrisma.gateScan.create).not.toHaveBeenCalled()
  })

  it('rejects a QR whose category does not match the serial category', async () => {
    const result = await inTenant(() => verifyAndRecordScan('CRS1:S-12345:match-1:cat-99:iss-9', 'match-1', 'user-1'))

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.status).toBe('INVALID')
      expect(result.reason).toContain('cat-99')
    }
    expect(mockedPrisma.gateScan.create).not.toHaveBeenCalled()
  })

  it('rejects a serial that is not issued', async () => {
    mockedPrisma.ticketSerial.findFirst.mockResolvedValue({
      id: 'serial-1',
      serialNumber: 'S-12345',
      status: 'AVAILABLE',
      inventoryPool: { matchId: 'match-1', ticketCategoryId: 'cat-2' },
    })
    const result = await inTenant(() => verifyAndRecordScan(VALID_PAYLOAD, 'match-1', 'user-1'))

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.status).toBe('VOIDED')
    expect(mockedPrisma.gateScan.create).not.toHaveBeenCalled()
  })

  it('rejects a serial already scanned for the same match (idempotency)', async () => {
    const scannedAt = new Date('2026-01-01T10:00:00Z')
    mockedPrisma.gateScan.findFirst.mockResolvedValue({ id: 'scan-1', scannedAt })
    const result = await inTenant(() => verifyAndRecordScan(VALID_PAYLOAD, 'match-1', 'user-1'))

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.status).toBe('ALREADY_SCANNED')
      expect(result.reason).toContain(scannedAt.toISOString())
    }
    expect(mockedPrisma.gateScan.create).not.toHaveBeenCalled()
  })
})

describe('recordFailedScan', () => {
  it('records a failed scan with a resolved serial', async () => {
    await inTenant(() => recordFailedScan(VALID_PAYLOAD, 'match-1', 'user-1', 'WRONG_MATCH', 'wrong match', 'iPhone', 'Gate A'))

    expect(mockedPrisma.gateScan.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          matchId: 'match-1',
          serialId: 'serial-1',
          scannedById: 'user-1',
          result: 'WRONG_MATCH',
          notes: 'wrong match',
          deviceInfo: 'iPhone',
          location: 'Gate A',
          rawPayload: VALID_PAYLOAD,
        }),
      }),
    )
    const audit = mockedPrisma.auditEvent.create.mock.calls[0][0].data
    expect(audit).toMatchObject({
      userId: 'user-1', matchId: 'match-1', entityType: 'GATE_SCAN',
      entityId: 'serial-1', action: 'SCAN_WRONG_MATCH', severity: 'WARNING',
    })
    expect(JSON.parse(audit.newValues)).toMatchObject({ result: 'WRONG_MATCH', reason: 'wrong match' })
    expect(audit.newValues).toMatch(/SCN-\d{4}-[0-9A-F]{8}/)
  })

  it('records a failed scan with a null serial when the payload cannot be resolved', async () => {
    await inTenant(() => recordFailedScan('garbage', 'match-1', 'user-1', 'MALFORMED', 'bad payload'))

    expect(mockedPrisma.gateScan.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          serialId: null,
          result: 'MALFORMED',
          notes: 'bad payload',
        }),
      }),
    )
    expect(mockedPrisma.auditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          entityType: 'GATE_SCAN',
          entityId: 'unresolved',
          action: 'SCAN_MALFORMED',
          severity: 'WARNING',
        }),
      }),
    )
  })

  it('records an unresolved serial when a valid payload references an unknown serial', async () => {
    mockedPrisma.ticketSerial.findFirst.mockResolvedValue(null)
    await inTenant(() => recordFailedScan(VALID_PAYLOAD, 'match-1', 'user-1', 'NOT_FOUND', 'Serial not found'))

    expect(mockedPrisma.gateScan.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ serialId: null, result: 'NOT_FOUND' }) }),
    )
    expect(mockedPrisma.auditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ entityId: 'unresolved', action: 'SCAN_NOT_FOUND', severity: 'WARNING' }),
      }),
    )
  })

  it('truncates raw payloads longer than 500 characters', async () => {
    const longPayload = 'x'.repeat(600)
    await inTenant(() => recordFailedScan(longPayload, 'match-1', 'user-1', 'MALFORMED', 'bad payload'))

    expect(mockedPrisma.gateScan.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ rawPayload: 'x'.repeat(500) }) }),
    )
  })
})

describe('getScanStats', () => {
  it('aggregates counts by result with match scoping', async () => {
    mockedPrisma.gateScan.count
      .mockResolvedValueOnce(10) // total
      .mockResolvedValueOnce(7)  // valid
      .mockResolvedValueOnce(1)  // invalid
      .mockResolvedValueOnce(1)  // already scanned
      .mockResolvedValueOnce(1)  // voided
      .mockResolvedValueOnce(0)  // wrong match

    const stats = await getScanStats('match-1')
    expect(stats).toEqual({ total: 10, valid: 7, invalid: 1, alreadyScanned: 1, voided: 1, wrongMatch: 0 })
    expect(mockedPrisma.gateScan.count).toHaveBeenCalledTimes(6)
    expect(mockedPrisma.gateScan.count).toHaveBeenNthCalledWith(1, { where: { matchId: 'match-1' } })
    expect(mockedPrisma.gateScan.count).toHaveBeenNthCalledWith(2, { where: { matchId: 'match-1', result: 'VALID' } })
  })

  it('returns zero counts when no scans exist', async () => {
    mockedPrisma.gateScan.count.mockResolvedValue(0)
    expect(await getScanStats('match-1')).toEqual({
      total: 0, valid: 0, invalid: 0, alreadyScanned: 0, voided: 0, wrongMatch: 0,
    })
  })
})

describe('listScans', () => {
  it('returns scans and total, applying the result filter', async () => {
    mockedPrisma.gateScan.findMany.mockResolvedValue([{ id: 'scan-1' }])
    mockedPrisma.gateScan.count.mockResolvedValue(1)

    const result = await listScans('match-1', 50, 0, 'VALID')
    expect(result.total).toBe(1)
    expect(result.scans).toHaveLength(1)
    expect(mockedPrisma.gateScan.findMany).toHaveBeenCalledWith({
      where: { matchId: 'match-1', result: 'VALID' },
      include: {
        serial: { select: { serialNumber: true, status: true } },
        scannedBy: { select: { id: true, fullName: true } },
      },
      orderBy: { scannedAt: 'desc' },
      take: 50,
      skip: 0,
    })
  })

  it('lists all results with custom pagination when no filter is given', async () => {
    mockedPrisma.gateScan.findMany.mockResolvedValue([])
    mockedPrisma.gateScan.count.mockResolvedValue(0)

    const result = await listScans('match-1', 10, 20)
    expect(result).toEqual({ scans: [], total: 0 })
    expect(mockedPrisma.gateScan.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { matchId: 'match-1' },
      take: 10,
      skip: 20,
    }))
    expect(mockedPrisma.gateScan.count).toHaveBeenCalledWith({ where: { matchId: 'match-1' } })
  })
})
