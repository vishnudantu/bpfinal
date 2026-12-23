import { godModeUser, setGodMode } from '@/lib/god-mode'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { hasPermission, hasRole } from '@/lib/auth-server'
import { withApiHandler } from '@/lib/api-server'
import { requireMayManageUser } from '@/lib/user-administration'
import { requireGrantableRole } from '@/lib/role-assignment'
import { recordAudit } from '@/lib/audit'

interface Context { params: Promise<{ id: string }> }

/** What these handlers need to know about the account they are asked to manage. */
const targetSelect = { id: true, fullName: true, isActive: true, tenantId: true, email: true } as const

const userUpdateSchema = z.object({
  godMode: z.boolean().optional(),
  fullName: z.string().trim().min(2).max(150).optional(),
  designation: z.string().trim().max(150).nullish(),
  department: z.string().trim().max(150).nullish(),
  isActive: z.boolean().optional(),
  roleId: z.string().trim().min(1).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one change is required')

export const PATCH = withApiHandler<Context>(async (request, session, context) => {
  if (!context) return NextResponse.json({ error: 'User ID required' }, { status: 400 })
  if (!hasPermission(session.permissions, 'users:write')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const id = z.string().trim().min(1).max(200).parse((await context.params).id)
  const { roleId, godMode, ...data } = userUpdateSchema.parse(await request.json())
  if (godMode !== undefined && !hasPermission(session.permissions, 'users:assign_roles')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (roleId !== undefined && !hasPermission(session.permissions, 'users:assign_roles')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // The account's tenant is read from its row, never taken from the request, and decides
  // whether this session may change it at all.
  const current = await prisma.user.findUnique({ where: { id }, select: targetSelect })
  if (!current) return NextResponse.json({ error: 'User not found' }, { status: 404 })
  requireMayManageUser(current)
  if (id === session.userId && data.isActive === false) {
    return NextResponse.json({ error: 'You cannot deactivate your own account' }, { status: 400 })
  }

  // The role's identity comes from the database, and this refuses the one role that confers
  // access to every tenant when the caller is a tenant administrator. It runs before the
  // transaction so a refusal leaves nothing half-applied.
  if (roleId !== undefined) await requireGrantableRole(prisma, roleId)

  const user = await prisma.$transaction(async (tx) => {
    const priorMode = godMode === undefined ? undefined : await godModeUser(tx, current.tenantId) === id
    if (godMode !== undefined) await setGodMode(tx, id, godMode, current.tenantId)
    if (roleId) {
      await tx.roleAssignment.updateMany({ where: { userId: id, scope: 'GLOBAL', isActive: true }, data: { isActive: false } })
      await tx.roleAssignment.create({ data: { userId: id, roleId, assignedBy: session.userId, scope: 'GLOBAL' } })
    }
    const updated = await tx.user.update({ where: { id }, data })
    if (data.isActive === false) {
      await tx.sessionToken.deleteMany({ where: { userId: id } })
    }
    await recordAudit(tx, {
      userId: session.userId, entityType: 'USER', entityId: id, action: 'UPDATE',
      oldValues: JSON.stringify({ fullName: current.fullName, isActive: current.isActive, godMode: priorMode }),
      newValues: JSON.stringify({ fullName: updated.fullName, isActive: updated.isActive, godMode }),
      changedFields: [...Object.keys(data), ...(godMode !== undefined ? ['godMode'] : []), ...(roleId ? ['roleId'] : [])],
    })
    return updated
  })
  return NextResponse.json({ success: true, user: { id: user.id, fullName: user.fullName, isActive: user.isActive } })
})

export const DELETE = withApiHandler<Context>(async (_request, session, context) => {
  if (!context) return NextResponse.json({ error: 'User ID required' }, { status: 400 })
  if (!hasRole(session.roles, 'SUPER_ADMIN')) return NextResponse.json({ error: 'Only a super administrator can delete records' }, { status: 403 })
  const id = z.string().trim().min(1).max(200).parse((await context.params).id)
  if (id === session.userId) return NextResponse.json({ error: 'You cannot delete your own account' }, { status: 400 })
  const current = await prisma.user.findUnique({ where: { id }, select: { id: true, email: true, fullName: true, tenantId: true } })
  if (!current) return NextResponse.json({ error: 'User not found' }, { status: 404 })
  const [requests, approvals, allocations, issuances, audits] = await Promise.all([
    prisma.request.count({ where: { OR: [{ createdById: id }, { assignedToId: id }] } }),
    prisma.approvalDecision.count({ where: { decidedById: id } }),
    prisma.allocation.count({ where: { officerId: id } }),
    prisma.ticketIssuance.count({ where: { distributedById: id } }),
    prisma.auditEvent.count({ where: { userId: id } }),
  ])
  if (requests + approvals + allocations + issuances + audits > 0) {
    return NextResponse.json({ error: 'This account has operational history and cannot be deleted. Deactivate it instead to preserve the audit trail.' }, { status: 409 })
  }
  await prisma.$transaction(async (tx) => {
    await tx.sessionToken.deleteMany({ where: { userId: id } })
    // Revokes the designation in the account's own tenant.
    await setGodMode(tx, id, false, current.tenantId)
    await tx.user.delete({ where: { id } })
    await recordAudit(tx, {
      userId: session.userId, entityType: 'USER', entityId: id, action: 'DELETE',
      oldValues: JSON.stringify(current), changedFields: ['id', 'email', 'fullName'],
    })
  })
  return NextResponse.json({ success: true })
})
