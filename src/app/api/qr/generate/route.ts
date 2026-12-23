import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { hasPermission } from '@/lib/auth-server'
import { withApiHandler } from '@/lib/api-server'
import { buildQrPayload, qrToDataUrl } from '@/lib/qr'

const generateSchema = z.object({
  serialId: z.string().trim().min(1).max(200),
}).strict()

// POST /api/qr/generate — generate a QR code image for a ticket serial
export const POST = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'distribution:read') && !hasPermission(session.permissions, 'allocations:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }

  const { serialId } = generateSchema.parse(await request.json())

  const serial = await prisma.ticketSerial.findUnique({
    where: { id: serialId },
    select: {
      id: true,
      serialNumber: true,
      inventoryPool: {
        select: {
          matchId: true,
          ticketCategoryId: true,
        },
      },
    },
  })

  if (!serial) {
    return NextResponse.json({ success: false, error: 'Serial not found' }, { status: 404 })
  }
  if (!serial.inventoryPool) {
    return NextResponse.json({ success: false, error: 'Serial has no inventory pool' }, { status: 409 })
  }

  const payload = buildQrPayload({
    serial: serial.serialNumber,
    matchId: serial.inventoryPool.matchId,
    categoryId: serial.inventoryPool.ticketCategoryId,
  })

  const dataUrl = await qrToDataUrl(payload)

  return NextResponse.json({
    success: true,
    data: {
      serialId: serial.id,
      serialNumber: serial.serialNumber,
      payload,
      qrDataUrl: dataUrl,
    },
  })
})