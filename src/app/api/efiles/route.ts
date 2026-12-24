import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler, withPermission } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { createEFile, listEFiles } from '@/lib/efile'

export const GET = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'org:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const status = searchParams.get('status') ?? undefined
  const category = searchParams.get('category') ?? undefined
  const custodianId = searchParams.get('custodianId') ?? undefined

  const efiles = await prisma.$transaction(async (tx) => {
    return listEFiles(tx, { status, category, custodianId })
  })

  return NextResponse.json({ success: true, efiles })
})

export const POST = withPermission('org:write', async (request: NextRequest, session) => {
  const body = await request.json()

  const efile = await prisma.$transaction(async (tx) => {
    const created = await createEFile(tx, session, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'EFILE',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ number: created.number, subject: created.subject, category: created.category }),
      changedFields: ['number', 'subject', 'category'],
    })
    return created
  })

  return NextResponse.json({ success: true, efile }, { status: 201 })
})
