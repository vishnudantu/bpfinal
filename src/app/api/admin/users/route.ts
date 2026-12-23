import { godModeUser, setGodMode } from '@/lib/god-mode'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { hashPassword, hasPermission } from '@/lib/auth-server'
import { withApiHandler } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { listAssignableRoles, requireGrantableRole } from '@/lib/role-assignment'
import { ownedByTenant } from '@/lib/tenant-context'

const createUserSchema = z.object({
  godMode: z.boolean().default(false),
  email: z.string().trim().email().max(320).transform((value) => value.toLowerCase()),
  fullName: z.string().trim().min(2).max(150),
  password: z.string().min(8).max(128),
  roleId: z.string().min(1),
  designation: z.string().trim().max(150).optional(),
  department: z.string().trim().max(150).optional(),
}).strict()

export const GET = withApiHandler(async (_request: NextRequest, session) => {
  if (!hasPermission(session.permissions, 'users:read')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  // Role definitions are platform tables, closed to a tenant session (lib/tenant-prisma). The
  // roles offered here come from the one helper allowed to read them, which runs in the platform
  // scope for the duration of one confined lookup and never offers the platform role. It offers
  // nothing to the platform administrator, who creates no tenant users.
  const [users, roles, designatedUser] = await Promise.all([
    prisma.user.findMany({
      select: {
        id: true, email: true, fullName: true, designation: true, department: true,
        isActive: true, mfaEnabled: true, lastLoginAt: true, createdAt: true,
        roleAssignments: { where: { isActive: true, scope: 'GLOBAL' }, select: { role: { select: { id: true, name: true, displayName: true } } } },
      }, orderBy: { fullName: 'asc' }, take: 200,
    }),
    listAssignableRoles(prisma),
    godModeUser(prisma),
  ])
  return NextResponse.json({ success: true, users: users.map(user => ({ ...user, godMode: user.id === designatedUser })), roles })
})

export const POST = withApiHandler(async (request: NextRequest, session) => {
  if (!hasPermission(session.permissions, ['users:write', 'users:assign_roles'])) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const data = createUserSchema.parse(await request.json())
  if (data.godMode && (!hasPermission(session.permissions, 'users:assign_roles') || !hasPermission(session.permissions, 'users:write'))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  // The role's identity comes from the database, and this refuses the one role that confers
  // access to every tenant when the caller is a tenant administrator. It runs before the
  // transaction so a refusal leaves nothing half-applied.
  await requireGrantableRole(prisma, data.roleId)
  const passwordHash = await hashPassword(data.password)
  const user = await prisma.$transaction(async (tx) => {
    // The new account belongs to the caller's tenant, taken from the session and never from the
    // request. A platform administrator has no tenant, so this refuses it (HTTP 403) rather than
    // create a tenantless account.
    const created = await tx.user.create({ data: ownedByTenant({
      email: data.email, fullName: data.fullName, passwordHash,
      designation: data.designation, department: data.department,
      roleAssignments: { create: { roleId: data.roleId, assignedBy: session.userId, scope: 'GLOBAL' } },
    }), select: { id: true, email: true, fullName: true } })
    if (data.godMode) await setGodMode(tx, created.id, true)
    await recordAudit(tx, {
      userId: session.userId, entityType: 'USER', entityId: created.id, action: 'CREATE',
      newValues: JSON.stringify({ email: data.email, fullName: data.fullName, roleId: data.roleId, godMode: data.godMode }), changedFields: ['email', 'fullName', 'roleId', 'godMode'],
    })
    return created
  })
  return NextResponse.json({ success: true, user }, { status: 201 })
})
