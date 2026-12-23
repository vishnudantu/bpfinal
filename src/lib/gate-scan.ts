import { prisma } from '@/lib/prisma'
import { ownedByTenant } from '@/lib/tenant-context'
import { recordAudit } from '@/lib/audit'
import { parseQrPayload, type TicketQrPayload } from '@/lib/qr'

export type ScanResult =
  | { ok: true; status: 'VALID'; serial: { id: string; serialNumber: string; status: string; matchId: string; categoryId: string; issuanceId?: string } }
  | { ok: false; status: 'INVALID' | 'ALREADY_SCANNED' | 'VOIDED' | 'WRONG_MATCH' | 'MALFORMED' | 'NOT_FOUND'; reason: string }

/**
 * Verifies a scanned QR payload against the database and records the scan.
 *
 * Rules:
 * - Payload must parse as CRS1 format.
 * - Serial must exist and belong to the match being scanned.
 * - Serial status must be ISSUED (not AVAILABLE, VOIDED, etc.).
 * - Serial must not have been previously scanned for this match (idempotent check).
 * - Records a GateScan row with the result.
 */
export async function verifyAndRecordScan(
  rawPayload: string,
  matchId: string,
  scannedById: string,
  deviceInfo?: string,
  location?: string,
): Promise<ScanResult> {
  const parsed = parseQrPayload(rawPayload)
  if (!parsed.ok) {
    return { ok: false, status: 'MALFORMED', reason: parsed.reason }
  }

  const { serial, matchId: payloadMatchId, categoryId, issuanceId } = parsed.payload

  // Match must match
  if (payloadMatchId !== matchId) {
    return { ok: false, status: 'WRONG_MATCH', reason: `QR belongs to match ${payloadMatchId}, not ${matchId}` }
  }

  // Find serial with its pool (which carries matchId + categoryId)
  const serialRecord = await prisma.ticketSerial.findFirst({
    where: { serialNumber: serial },
    select: {
      id: true,
      serialNumber: true,
      status: true,
      inventoryPool: { select: { matchId: true, ticketCategoryId: true } },
    },
  })

  if (!serialRecord) {
    return { ok: false, status: 'NOT_FOUND', reason: `Serial ${serial} not found` }
  }

  // A serial without an inventory pool has no match/category to validate against.
  if (!serialRecord.inventoryPool) {
    return { ok: false, status: 'INVALID', reason: `Serial ${serial} has no inventory pool` }
  }

  // The pool's match must match the match being scanned
  if (serialRecord.inventoryPool.matchId !== matchId) {
    return {
      ok: false,
      status: 'WRONG_MATCH',
      reason: `Serial belongs to match ${serialRecord.inventoryPool.matchId}, not ${matchId}`,
    }
  }

  // The QR's category must match the serial's assigned category
  if (serialRecord.inventoryPool.ticketCategoryId !== categoryId) {
    return {
      ok: false,
      status: 'INVALID',
      reason: `QR category ${categoryId} does not match serial category ${serialRecord.inventoryPool.ticketCategoryId}`,
    }
  }

  // Must be issued
  if (serialRecord.status !== 'ISSUED') {
    return { ok: false, status: 'VOIDED', reason: `Serial status is ${serialRecord.status}, expected ISSUED` }
  }

  // Idempotency: check if already scanned for this match
  const existingScan = await prisma.gateScan.findFirst({
    where: { serialId: serialRecord.id, matchId, result: 'VALID' },
    select: { id: true, scannedAt: true },
  })
  if (existingScan) {
    return { ok: false, status: 'ALREADY_SCANNED', reason: `Already scanned at ${existingScan.scannedAt.toISOString()}` }
  }

  // Record successful scan
  const scanNumber = `SCN-${new Date().getUTCFullYear()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
  await prisma.gateScan.create({
    data: ownedByTenant({
      scanNumber,
      matchId,
      serialId: serialRecord.id,
      scannedById,
      result: 'VALID',
      deviceInfo,
      location,
      rawPayload: rawPayload.slice(0, 500),
    }),
  })

  // Audit event (SEC-02: every security-relevant action logged with user context)
  await recordAudit(prisma, {
    userId: scannedById,
    matchId,
    entityType: 'GATE_SCAN',
    entityId: serialRecord.id,
    action: 'SCAN_VALID',
    severity: 'INFO',
    newValues: JSON.stringify({
      scanNumber,
      serialNumber: serialRecord.serialNumber,
      location,
      deviceInfo,
    }),
    changedFields: [],
  })

  return {
    ok: true,
    status: 'VALID',
    serial: {
      id: serialRecord.id,
      serialNumber: serialRecord.serialNumber,
      status: serialRecord.status,
      matchId: serialRecord.inventoryPool.matchId,
      categoryId: serialRecord.inventoryPool.ticketCategoryId,
      ...(issuanceId ? { issuanceId } : {}),
    },
  }
}

/**
 * Records a failed scan attempt (for audit trail).
 */
export async function recordFailedScan(
  rawPayload: string,
  matchId: string,
  scannedById: string,
  status: Exclude<ScanResult['status'], 'VALID'>,
  reason: string,
  deviceInfo?: string,
  location?: string,
): Promise<void> {
  const scanNumber = `SCN-${new Date().getUTCFullYear()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
  let serialId: string | null = null

  const parsed = parseQrPayload(rawPayload)
  if (parsed.ok) {
    const serialRecord = await prisma.ticketSerial.findFirst({
      where: { serialNumber: parsed.payload.serial },
      select: { id: true },
    })
    if (serialRecord) serialId = serialRecord.id
  }

  if (!serialId) {
    // Serial could not be resolved (malformed or unknown payload). Record the
    // attempt with a null serialId so the audit trail still captures it.
    await prisma.gateScan.create({
      data: ownedByTenant({
        scanNumber,
        matchId,
        serialId: null,
        scannedById,
        result: status,
        deviceInfo,
        location,
        notes: reason,
        rawPayload: rawPayload.slice(0, 500),
      }),
    })
    await recordAudit(prisma, {
      userId: scannedById,
      matchId,
      entityType: 'GATE_SCAN',
      entityId: 'unresolved',
      action: `SCAN_${status}`,
      severity: 'WARNING',
      newValues: JSON.stringify({ scanNumber, result: status, reason, location, deviceInfo }),
      changedFields: [],
    })
    return
  }

  await prisma.gateScan.create({
    data: ownedByTenant({
      scanNumber,
      matchId,
      serialId,
      scannedById,
      result: status,
      deviceInfo,
      location,
      notes: reason,
      rawPayload: rawPayload.slice(0, 500),
    }),
  })
  await recordAudit(prisma, {
    userId: scannedById,
    matchId,
    entityType: 'GATE_SCAN',
    entityId: serialId,
    action: `SCAN_${status}`,
    severity: 'WARNING',
    newValues: JSON.stringify({ scanNumber, result: status, reason, location, deviceInfo }),
    changedFields: [],
  })
}

/**
 * Gets scan statistics for a match (for dashboard).
 */
export async function getScanStats(matchId: string) {
  const [total, valid, invalid, alreadyScanned, voided, wrongMatch] = await Promise.all([
    prisma.gateScan.count({ where: { matchId } }),
    prisma.gateScan.count({ where: { matchId, result: 'VALID' } }),
    prisma.gateScan.count({ where: { matchId, result: 'INVALID' } }),
    prisma.gateScan.count({ where: { matchId, result: 'ALREADY_SCANNED' } }),
    prisma.gateScan.count({ where: { matchId, result: 'VOIDED' } }),
    prisma.gateScan.count({ where: { matchId, result: 'WRONG_MATCH' } }),
  ])

  return { total, valid, invalid, alreadyScanned, voided, wrongMatch }
}

/**
 * Lists recent scans for a match (paginated).
 */
export async function listScans(
  matchId: string,
  limit = 50,
  offset = 0,
  result?: string,
) {
  const where: Record<string, unknown> = { matchId }
  if (result) where.result = result

  const [scans, total] = await Promise.all([
    prisma.gateScan.findMany({
      where,
      include: {
        serial: { select: { serialNumber: true, status: true } },
        scannedBy: { select: { id: true, fullName: true } },
      },
      orderBy: { scannedAt: 'desc' },
      take: limit,
      skip: offset,
    }),
    prisma.gateScan.count({ where }),
  ])

  return { scans, total }
}