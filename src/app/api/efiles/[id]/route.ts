import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'

export const GET = withApiHandler(async (
  request: NextRequest,
  session,
  context?: { params: Promise<{ id: string }> }
) => {
  if (!hasPermission(session.permissions, 'org:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }

  const { id } = (await context!.params)

  const efile = await prisma.eFile.findFirst({
    where: { id },
    include: {
      custodian: { select: { id: true, fullName: true } },
      notes: {
        orderBy: { createdAt: 'desc' },
        include: {
          author: { select: { id: true, fullName: true } },
        },
      },
      movements: {
        orderBy: { movedOn: 'desc' },
        include: {
          mover: { select: { id: true, fullName: true } },
        },
      },
    },
  })

  if (!efile) {
    return NextResponse.json({ success: false, error: 'eFile not found' }, { status: 404 })
  }

  return NextResponse.json({ success: true, efile })
})
