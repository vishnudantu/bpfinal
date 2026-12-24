import { NextRequest, NextResponse } from 'next/server'
import { ZodError } from 'zod'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { hashPassword } from '@/lib/auth-server'
import { ApiError, errorResponse } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { runWithTenantScope } from '@/lib/tenant-context'
import { administratorRoleId, redeemInvitation, TENANT_ADMINISTRATOR_ROLE } from '@/lib/admin-invitation'
import { passwordSchemaFor } from '@/lib/password-policy'

const NO_STORE = { 'Cache-Control': 'no-store' } as const

const bodySchema = z.object({
  token: z.string().trim().min(1).max(512),
  password: z.string().min(1).max(1024),
  confirmPassword: z.string().min(1).max(1024),
}).strict()

/**
 * POST /api/invitations/accept — the administrator accepts an invitation and creates their own
 * password. The invited administrator has no account yet, so this is a PUBLIC, sessionless
 * route: authorisation is the single-use token, not a session. It runs the redemption in the
 * platform scope, because it writes a new administrator into a tenant (User + RoleAssignment)
 * and advances the tenant's provisioning — operations that belong to the platform, not to a
 * tenant session that does not exist yet.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const raw = await request.json().catch(() => null)
    const { token, password, confirmPassword } = bodySchema.parse(raw)

    if (password !== confirmPassword) {
      return NextResponse.json({ success: false, error: 'Passwords do not match' }, { status: 400, headers: NO_STORE })
    }
    // The new administrator is password-only at first (MFA is enrolled after sign-in), so the
    // password-only policy applies: 7-character minimum, no composition rules, 64 max.
    passwordSchemaFor(false).parse(password)

    const passwordHash = await hashPassword(password)

    const created = await runWithTenantScope({ kind: 'platform' }, async () => {
      return prisma.$transaction(async (tx) => {
        const invitation = await redeemInvitation(tx, token)

        // The administrator must not already exist (a second acceptance is refused).
        const existing = await tx.user.findUnique({ where: { email: invitation.email }, select: { id: true } })
        if (existing) throw new ApiError(409, 'An account already uses that email')

        const administrator = await tx.user.create({
          data: {
            email: invitation.email,
            fullName: invitation.fullName,
            passwordHash,
            isActive: true,
            mfaEnabled: false,
            tenantId: invitation.tenantId,
            roleAssignments: {
              create: {
                roleId: await administratorRoleId(tx),
                assignedBy: null,
                scope: 'GLOBAL',
                matchId: null,
                isActive: true,
              },
            },
          },
          select: { id: true, email: true, fullName: true, tenantId: true },
        })

        await tx.adminInvitation.update({
          where: { id: invitation.id },
          data: { status: 'ACCEPTED', acceptedAt: new Date() },
        })

        await tx.tenant.update({
          where: { id: invitation.tenantId },
          data: { provisioningStatus: 'ACTIVE' },
        })

        await recordAudit(tx, {
          userId: administrator.id,
          entityType: 'INVITATION',
          entityId: invitation.id,
          action: 'ACCEPT',
          newValues: JSON.stringify({ tenantId: invitation.tenantId, administratorId: administrator.id }),
          changedFields: ['status'],
          severity: 'INFO',
        }, invitation.tenantId)

        return administrator
      })
    })

    return NextResponse.json({
      success: true,
      administrator: { id: created.id, email: created.email, fullName: created.fullName, tenantId: created.tenantId },
      // The administrator signs in on their tenant's host from here; the role they were given.
      role: TENANT_ADMINISTRATOR_ROLE,
    }, { status: 201, headers: NO_STORE })
  } catch (error: unknown) {
    if (error instanceof ZodError) {
      return NextResponse.json({ success: false, error: 'Invalid invitation request' }, { status: 400, headers: NO_STORE })
    }
    return errorResponse(error, { error: (message, err) => { console.error(message, err) } })
  }
}
