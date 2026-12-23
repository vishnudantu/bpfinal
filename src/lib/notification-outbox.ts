import type { Prisma } from '@prisma/client'
import { ownedByTenant } from './tenant-context'

/** Exactly the storage this module writes: the outbox table and the recipient's address. */
export type OutboxStore = Pick<Prisma.TransactionClient, 'notificationLog' | 'user'>

/** The channels a notification can be queued for. */
export const OUTBOX_CHANNELS = ['EMAIL', 'SMS', 'WHATSAPP', 'IN_APP'] as const
export type OutboxChannel = (typeof OUTBOX_CHANNELS)[number]

/** A notification to deliver. Who to is a user of the session's tenant, never an address. */
export interface OutboxMessage {
  readonly userId: string
  readonly channel: OutboxChannel
  readonly subject: string
  readonly body: string
}

/**
 * What became of a queued notification.
 *
 *  - `QUEUED`       a pending row was written; a worker delivers it later.
 *  - `UNDIRECTABLE` nothing can be delivered: the recipient is gone, or has no address for that
 *                   channel. The row is stored as SKIPPED with the reason, so it is visible.
 */
export type OutboxResult =
  | { readonly outcome: 'QUEUED'; readonly logId: string }
  | { readonly outcome: 'UNDIRECTABLE'; readonly logId: string; readonly reason: string }

/** Whether `channel` needs an address on the recipient's record. In-app does not. */
function needsAddress(channel: OutboxChannel): boolean {
  return channel !== 'IN_APP'
}

/**
 * Queues a notification in the same transaction as the business change that caused it.
 *
 * This is the transactional outbox. Because the pending row commits with the change, a change can
 * never be committed with its notification lost, nor a notification queued for a change that
 * rolled back. Delivery happens elsewhere and later: nothing here talks to a provider, so an
 * unconfigured provider can never be mistaken for a working one.
 *
 * The recipient must be a user of the CURRENT tenant scope. The tenant is taken from that scope
 * and cannot be supplied, so a request can never queue a notification under another tenant, and
 * the recipient lookup is confined to that tenant by the data layer.
 *
 * The recipient's address is read from their own record and never constructed from an id. The
 * previous behaviour built `<userId>@example.com`, an address that belongs to nobody; with a
 * provider configured that would send a tenant's mail to the outside. A recipient who cannot be
 * reached is recorded as SKIPPED, with the reason.
 *
 * Must run inside a tenant scope: the outbox table is tenant-owned and the data layer refuses it
 * to any other scope.
 */
export async function queueNotification(db: OutboxStore, message: OutboxMessage): Promise<OutboxResult> {
  // Resolves the tenant from the scope, or throws (403) if there is none.
  const owner = ownedByTenant({})
  // Only deliverability is read: no password hash, name or profile detail.
  const recipient = await db.user.findFirst({
    where: { id: message.userId },
    select: { email: true, mobileNumber: true },
  })
  const base = {
    recipientId: message.userId,
    channel: message.channel,
    subject: message.subject,
    body: message.body,
  }
  const reason = undeliverableReason(message.channel, recipient)
  if (reason) {
    const skipped = await db.notificationLog.create({ data: {
      ...owner, ...base, status: 'SKIPPED', errorMessage: reason,
    } })
    return { outcome: 'UNDIRECTABLE', logId: skipped.id, reason }
  }
  const pending = await db.notificationLog.create({ data: { ...owner, ...base, status: 'PENDING' } })
  return { outcome: 'QUEUED', logId: pending.id }
}

/** Why `recipient` cannot be reached on `channel`, or null when they can. */
function undeliverableReason(
  channel: OutboxChannel,
  recipient: { readonly email: string; readonly mobileNumber: string | null } | null,
): string | null {
  if (!recipient) return 'The recipient no longer exists'
  if (!needsAddress(channel)) return null
  if (channel === 'EMAIL' && !recipient.email) return 'The recipient has no email address on record'
  if ((channel === 'SMS' || channel === 'WHATSAPP') && !recipient.mobileNumber) return 'The recipient has no mobile number on record'
  return null
}
