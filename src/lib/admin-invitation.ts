import { createHash, randomBytes } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ApiError } from './api-core'

/**
 * Administrator invitations (Module 1). A platform administrator creates a tenant and issues a
 * single-use invitation instead of setting a password. The token is cryptographically random, only
 * its SHA-256 is stored, and it expires after 24 hours. Resending invalidates the previous token.
 */

export const INVITATION_TTL_MS = 24 * 60 * 60 * 1000
export const INVITATION_STATUS = ['PENDING', 'SENT', 'ACCEPTED', 'REVOKED', 'EXPIRED'] as const

export class InvitationError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'InvitationError'
  }
}

export const invitationRequestSchema = z.object({
  tenantId: z.string().min(1),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  fullName: z.string().trim().min(2).max(150),
  mobileNumber: z.string().trim().max(30).optional(),
})

export type InvitationTx = Pick<Prisma.TransactionClient, 'adminInvitation' | 'tenant' | 'user'>

type Actor = { userId: string }

/** SHA-256 hex of the raw token; the raw token is never stored. */
export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/**
 * The id of the role a tenant's first administrator is given, and the id of the role to grant.
 * Shared by the invitation accept route and the platform onboarding route.
 */
export const TENANT_ADMINISTRATOR_ROLE = 'MATCH_ADMIN'

/** Resolves the tenant-administrator role id from a transaction client. */
export async function administratorRoleId(tx: Pick<Prisma.TransactionClient, 'role'>): Promise<string> {
  const role = await tx.role.findFirst({
    where: { name: TENANT_ADMINISTRATOR_ROLE, isActive: true },
    select: { id: true },
  })
  if (!role) throw new Error(`The tenant administrator role "${TENANT_ADMINISTRATOR_ROLE}" is missing or inactive`)
  return role.id
}

/** Generates a raw token (returned to the operator once) and its stored hash. */
export function generateInvitationToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url')
  return { token, tokenHash: hashInvitationToken(token) }
}

/** True when the invitation can still be redeemed. */
export function invitationIsRedeemable(status: string, expiresAt: Date, now = Date.now()): boolean {
  if (status !== 'PENDING' && status !== 'SENT') return false
  return expiresAt.getTime() > now
}

/**
 * Issues an invitation: invalidates any prior open invitation for the same email+tenant, then
 * creates a new single-use, 24-hour token. Returns the raw token exactly once — it is the caller's
 * job to hand it to the operator/email; nothing here persists it.
 */
export async function issueInvitation(
  tx: InvitationTx,
  _session: Actor,
  input: unknown,
): Promise<{ invitation: { id: string; token: string; expiresAt: Date } }> {
  const data = invitationRequestSchema.parse(input)

  const tenant = await tx.tenant.findUnique({ where: { id: data.tenantId }, select: { id: true } })
  if (!tenant) throw new InvitationError(404, 'Tenant not found')

  // An existing account for this email cannot be re-invited as a new administrator.
  const existingUser = await tx.user.findUnique({ where: { email: data.email }, select: { id: true } })
  if (existingUser) throw new InvitationError(409, 'An account already uses that email')

  // Invalidate any prior open invitations for this email on this tenant (resend semantics).
  await tx.adminInvitation.updateMany({
    where: { tenantId: data.tenantId, email: data.email, status: { in: ['PENDING', 'SENT'] } },
    data: { status: 'REVOKED', revokedAt: new Date() },
  })

  const { token, tokenHash } = generateInvitationToken()
  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS)
  const created = await tx.adminInvitation.create({
    data: {
      tenantId: data.tenantId,
      tokenHash,
      email: data.email,
      fullName: data.fullName,
      mobileNumber: data.mobileNumber ?? null,
      status: 'PENDING',
      expiresAt,
    },
  })

  return { invitation: { id: created.id, token, expiresAt } }
}

/**
 * Redeems an invitation token: verifies it is known, single-use, unexpired, unrevoked, and not yet
 * accepted. Returns the invitation (with its tenant) without consuming; the caller sets the
 * administrator's password and marks ACCEPTED in the same transaction.
 */
export async function redeemInvitation(tx: InvitationTx, token: string): Promise<{ id: string; tenantId: string; email: string; fullName: string }> {
  const tokenHash = hashInvitationToken(token)
  const invitation = await tx.adminInvitation.findUnique({ where: { tokenHash }, select: {
    id: true, tenantId: true, email: true, fullName: true, status: true, expiresAt: true, acceptedAt: true,
  } })
  if (!invitation) throw new InvitationError(400, 'This invitation is not valid')
  if (!invitationIsRedeemable(invitation.status, invitation.expiresAt)) {
    throw new InvitationError(invitation.status === 'ACCEPTED' ? 409 : 410, invitation.status === 'ACCEPTED' ? 'This invitation has already been used' : 'This invitation has expired or been revoked')
  }
  if (invitation.acceptedAt) throw new InvitationError(409, 'This invitation has already been used')
  return { id: invitation.id, tenantId: invitation.tenantId, email: invitation.email, fullName: invitation.fullName }
}

/** Revokes an open invitation, idempotently. */
export async function revokeInvitation(tx: InvitationTx, invitationId: string): Promise<boolean> {
  const result = await tx.adminInvitation.updateMany({
    where: { id: invitationId, status: { in: ['PENDING', 'SENT'] } },
    data: { status: 'REVOKED', revokedAt: new Date() },
  })
  return result.count > 0
}
