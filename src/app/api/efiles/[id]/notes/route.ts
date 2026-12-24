import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withPermission } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { addEFileNote } from '@/lib/efile'

export const POST = withPermission('org:write', async (
  request: NextRequest,
  session,
  context?: { params: Promise<{ id: string }> }
) => {
  const { id } = await context!.params
  const body = await request.json()

  const note = await prisma.$transaction(async (tx) => {
    const created = await addEFileNote(tx, session, { ...body, efileId: id })
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'EFILE_NOTE',
      entityId: created.id,
      action: 'CREATE',
      newValues: JSON.stringify({ efileId: id, number: created.number, noteType: created.noteType }),
      changedFields: ['efileId', 'number', 'noteType'],
    })
    return created
  })

  return NextResponse.json({ success: true, note }, { status: 201 })
})
