import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { hasPermission } from '@/lib/auth-server'
import { recordAudit } from '@/lib/audit'
import { saveTenantProfile, TENANT_MODULES } from '@/lib/tenant-profile'

const NO_STORE = { 'Cache-Control': 'no-store' } as const

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'settings:read')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const profile = await prisma.tenantProfile.findUnique({ where: { tenantId: session.tenantId! } })
  return NextResponse.json({ success: true, profile, modules: TENANT_MODULES }, { headers: NO_STORE })
})

export const POST = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'settings:write')) {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 })
  }
  const body = await request.json()
  const profile = await prisma.$transaction(async (tx) => {
    const saved = await saveTenantProfile(tx, body)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'TENANT_PROFILE',
      entityId: saved.tenantId,
      action: 'SAVE',
      newValues: JSON.stringify({ enabledModules: saved.enabledModules, seasonCategories: saved.seasonCategories }),
      changedFields: ['enabledModules', 'seasonCategories'],
    })
    return saved
  })
  return NextResponse.json({ success: true, profile }, { headers: NO_STORE })
})
