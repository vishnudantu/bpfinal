import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { ApiError } from '@/lib/api-core'
import { recordAudit } from '@/lib/audit'
import { requirePlatformAdministrator } from '@/lib/tenant-context'
import { generateInvitationToken, INVITATION_TTL_MS, revokeInvitation } from '@/lib/admin-invitation'
import { deliverInvitation } from '@/lib/invitation-delivery'

const NO_STORE = { 'Cache-Control': 'no-store' } as const

interface Context { params: Promise<{ id: string }> }

/**
 * Resend / revoke the administrator invitation for a tenant (platform administrator only).
 *   POST   — invalidate any open invitation and issue a fresh token (resend).
 *   DELETE — revoke the open invitation (no token returned).
 */
export const POST = withApiHandler<Context>(async (request: NextRequest, session, context) => {
  requirePlatformAdministrator(session)
  const tenantId = (await (context as Context).params).id

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } })
  if (!tenant) throw new ApiError(404, 'Tenant not found')

  const open = await prisma.adminInvitation.findFirst({
    where: { tenantId, status: { in: ['PENDING', 'SENT'] } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, email: true, fullName: true, mobileNumber: true },
  })
  if (!open) throw new ApiError(404, 'No open invitation for this tenant')

  const { token, tokenHash } = generateInvitationToken()
  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS)

  const created = await prisma.$transaction(async (tx) => {
    await tx.adminInvitation.updateMany({
      where: { tenantId, status: { in: ['PENDING', 'SENT'] } },
      data: { status: 'REVOKED', revokedAt: new Date() },
    })
    const invitation = await tx.adminInvitation.create({
      data: {
        tenantId,
        tokenHash,
        email: open.email,
        fullName: open.fullName,
        mobileNumber: open.mobileNumber,
        status: 'PENDING',
        expiresAt,
      },
    })
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'INVITATION',
      entityId: invitation.id,
      action: 'RESEND',
      newValues: JSON.stringify({ tenantId, email: open.email }),
      changedFields: ['status'],
      severity: 'WARNING',
    }, tenantId)
    return invitation
  })

  // Delivery is attempted after the commit; without a configured provider the invitation stays
  // PENDING and is reported as not-yet-delivered, never as sent.
  const delivery = await deliverInvitation(created.id, token, `${process.env.APP_URL ?? ''}`.replace(/\/$/, '') || 'https://app.behindplay.com')

  return NextResponse.json({
    success: true,
    invitation: { token, expiresAt: expiresAt.toISOString(), deliveryStatus: delivery.deliveryStatus },
  }, { headers: NO_STORE })
})

export const DELETE = withApiHandler<Context>(async (_request: NextRequest, session, context) => {
  requirePlatformAdministrator(session)
  const tenantId = (await (context as Context).params).id
  const open = await prisma.adminInvitation.findFirst({
    where: { tenantId, status: { in: ['PENDING', 'SENT'] } },
    select: { id: true },
  })
  if (!open) return NextResponse.json({ success: true, revoked: false }, { headers: NO_STORE })
  const revoked = await prisma.$transaction(async (tx) => {
    const done = await revokeInvitation(tx, open.id)
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'INVITATION',
      entityId: open.id,
      action: 'REVOKE',
      newValues: JSON.stringify({ tenantId }),
      changedFields: ['status'],
      severity: 'WARNING',
    }, tenantId)
    return done
  })
  return NextResponse.json({ success: true, revoked }, { headers: NO_STORE })
})
