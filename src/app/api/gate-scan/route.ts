import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { hasPermission } from '@/lib/auth-server'
import { withApiHandler, ApiError } from '@/lib/api-server'
import { verifyAndRecordScan, recordFailedScan, getScanStats, listScans } from '@/lib/gate-scan'

const scanSchema = z.object({
  payload: z.string().trim().min(1).max(500),
  matchId: z.string().trim().min(1).max(200),
  deviceInfo: z.string().trim().max(200).optional(),
  location: z.string().trim().max(200).optional(),
}).strict()

const listQuerySchema = z.object({
  matchId: z.string().trim().min(1).max(200),
  result: z.enum(['VALID', 'INVALID', 'ALREADY_SCANNED', 'VOIDED', 'WRONG_MATCH', 'MALFORMED', 'NOT_FOUND']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
}).strict()

// POST /api/gate-scan — verify a scanned QR payload and record the result
export const POST = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'distribution:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }

  const input = scanSchema.parse(await request.json())

  // Verify the match exists and is active
  const match = await prisma.match.findUnique({
    where: { id: input.matchId },
    select: { id: true, status: true, title: true },
  })
  if (!match) throw new ApiError(404, 'Match not found')
  if (match.status === 'CANCELLED') throw new ApiError(409, 'Match is cancelled')

  const result = await verifyAndRecordScan(
    input.payload,
    input.matchId,
    session.userId,
    input.deviceInfo,
    input.location,
  )

  if (!result.ok) {
    await recordFailedScan(
      input.payload,
      input.matchId,
      session.userId,
      result.status,
      result.reason,
      input.deviceInfo,
      input.location,
    )
  }

  return NextResponse.json({
    success: result.ok,
    result: result.ok ? result.status : result.status,
    ...(result.ok ? { serial: result.serial } : { reason: result.reason }),
    match: { id: match.id, title: match.title },
  }, { status: result.ok ? 200 : 422 })
})

// GET /api/gate-scan?matchId=...&result=...&limit=...&offset=... — list scans + stats
export const GET = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'distribution:read') && !hasPermission(session.permissions, 'audit:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }

  const query = listQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams))
  const [stats, { scans, total }] = await Promise.all([
    getScanStats(query.matchId),
    listScans(query.matchId, query.limit, query.offset, query.result),
  ])

  return NextResponse.json({ success: true, stats, scans, total })
})