import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { ZodError } from 'zod'
import { prisma } from '@/lib/prisma'
import { hashPassword } from '@/lib/auth-server'
import { errorResponse } from '@/lib/api-server'
import { recordAudit } from '@/lib/audit'
import { runWithTenantScope } from '@/lib/tenant-context'
import { redeemResetToken } from '@/lib/password-reset'
import { passwordSchemaFor } from '@/lib/password-policy'

const requestSchema = z.object({
  token: z.string().trim().min(1).max(512),
  password: z.string().min(1).max(1024),
  confirmPassword: z.string().min(1).max(1024),
}).strict()

const NO_STORE = { 'Cache-Control': 'no-store' } as const

/**
 * POST /api/auth/reset-password — complete a password reset (the "use the link" step).
 *
 * Public, pre-authentication route: the token is the proof of authorisation, so no session is
 * required or accepted. The token is single-use and expiring; redemption is the only path that
 * writes the new hash. All of the account's existing sessions are revoked in the same
 * transaction, so a reset always ends other sign-ins for the account.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const raw = await request.json().catch(() => null)
    const { token, password, confirmPassword } = requestSchema.parse(raw)
    if (password !== confirmPassword) {
      return NextResponse.json({ success: false, error: 'Passwords do not match' }, { status: 400, headers: NO_STORE })
    }

    // Passwords are validated by the central policy: password-only (7-char minimum) at reset
    // time, because MFA is enrolled after sign-in.
    passwordSchemaFor(false).parse(password)

    const newPasswordHash = await hashPassword(password)

    // The whole redemption runs in one platform scope. Scoping only `redeemResetToken`, as this
    // route used to, left the password write, the session revocation and the audit entry under no
    // scope at all — and this is a pre-authentication route, so nothing else establishes one.
    await runWithTenantScope({ kind: 'platform' }, async () => {
      await prisma.$transaction(async (tx) => {
        const userId = await redeemResetToken(tx, token)
        await tx.user.update({ where: { id: userId }, data: { passwordHash: newPasswordHash } })
        // Revoking every session for the account is what makes a reset safe: a stolen session
        // cannot outlive the reset.
        await tx.sessionToken.deleteMany({ where: { userId } })
        await recordAudit(tx, {
          userId, entityType: 'USER', entityId: userId, action: 'PASSWORD_RESET',
          changedFields: ['password'], severity: 'WARNING',
        })
      })
    })

    return NextResponse.json({ success: true }, { headers: NO_STORE })
  } catch (error: unknown) {
    if (error instanceof ZodError) {
      return NextResponse.json({ success: false, error: 'Invalid reset request' }, { status: 400, headers: NO_STORE })
    }
    return errorResponse(error, { error: (message, err) => { console.error(message, err) } })
  }
}
