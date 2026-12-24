import { createHash, randomBytes } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { ApiError } from './api-core'

/**
 * Forgot-password / account recovery (Module 1, item 13). A single-use, 1-hour reset token. Only
 * its SHA-256 is stored. Completing a reset revokes the account's existing sessions, so a leaked
 * code cannot be used alongside a live session.
 */

export const RESET_TTL_MS = 60 * 60 * 1000

export class PasswordResetError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'PasswordResetError'
  }
}

export function hashResetToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function generateResetToken(): { token: string; tokenHash: string } {
  const token = randomBytes(24).toString('base64url')
  return { token, tokenHash: hashResetToken(token) }
}

export type ResetTx = Pick<Prisma.TransactionClient, 'passwordResetToken' | 'user'>

/** Issues a new reset token for an account, invalidating any prior unused ones. */
export async function issueResetToken(tx: ResetTx, userId: string): Promise<{ token: string; expiresAt: Date }> {
  await tx.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } })
  const { token, tokenHash } = generateResetToken()
  const expiresAt = new Date(Date.now() + RESET_TTL_MS)
  await tx.passwordResetToken.create({ data: { userId, tokenHash, expiresAt } })
  return { token, expiresAt }
}

/**
 * Redeems a reset token. Returns the account it belongs to, or throws. The token is single-use:
 * redemption is confirmed only by writing `usedAt`, so a second use of the same token fails.
 */
export async function redeemResetToken(tx: ResetTx, token: string): Promise<string> {
  const tokenHash = hashResetToken(token)
  const found = await tx.passwordResetToken.findUnique({ where: { tokenHash }, select: { id: true, userId: true, expiresAt: true, usedAt: true } })
  if (!found || found.usedAt || found.expiresAt.getTime() <= Date.now()) {
    throw new PasswordResetError(410, 'This recovery link is not valid or has expired')
  }
  // Mark it used in the same write that the caller's reset will confirm.
  await tx.passwordResetToken.update({ where: { id: found.id }, data: { usedAt: new Date() } })
  return found.userId
}
