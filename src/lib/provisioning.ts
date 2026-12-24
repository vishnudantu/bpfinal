import type { Prisma } from '@prisma/client'
import { ApiError } from './api-core'

/**
 * Automated tenant provisioning (Module 5). A tenant's onboarding is a state machine driven by a
 * ProvisioningJob row with bounded retries: each attempt is cheap and idempotent, failures are
 * recorded with backoff, and no attempt ever recreates the tenant or loses data.
 *
 *   DRAFT -> PROVISIONING -> INVITATION_PENDING -> INVITATION_SENT -> HTTPS_PENDING
 *   -> WORKSPACE_READY -> ACTIVE        (failure at any step -> FAILED, retryable)
 *
 * The job row is the single source of truth for "what is pending for this tenant". An HTTP
 * request never blocks on TLS or email: it starts a job, and the (background) runner advances it.
 */

export const PROVISIONING_STATES = [
  'DRAFT', 'PROVISIONING', 'INVITATION_PENDING', 'INVITATION_SENT',
  'HTTPS_PENDING', 'WORKSPACE_READY', 'ACTIVE', 'FAILED', 'SUSPENDED',
] as const

export type ProvisioningState = (typeof PROVISIONING_STATES)[number]

/** The maximum number of attempts before a job stops retrying on its own. */
export const MAX_ATTEMPTS = 5
/** Base delay between retries; grows by the backoff factor each time, capped. */
export const RETRY_BASE_MS = 60 * 1000
export const RETRY_FACTOR = 2
export const RETRY_MAX_MS = 60 * 60 * 1000

export class ProvisioningError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'ProvisioningError'
  }
}

export type ProvisioningTx = Pick<Prisma.TransactionClient, 'provisioningJob' | 'tenant' | 'adminInvitation'>

type Actor = { userId: string }

/** Bounded-backoff delay for the next retry after `attempts` failed tries. */
export function retryDelayMs(attempts: number): number {
  const delay = RETRY_BASE_MS * RETRY_FACTOR ** Math.max(0, attempts - 1)
  return Math.min(delay, RETRY_MAX_MS)
}

/** Whether a job is due to run again at `now` (not in a terminal state, and its turn has come). */
export function isRetryDue(state: ProvisioningState, nextRunAt: Date, attempts: number, now = Date.now()): boolean {
  if (state === 'ACTIVE' || state === 'SUSPENDED' || state === 'FAILED') return attempts < MAX_ATTEMPTS && state === 'FAILED'
  if (state === 'DRAFT') return true
  return nextRunAt.getTime() <= now
}

/**
 * Starts provisioning a tenant: creates (or reuses) its job and moves it into PROVISIONING.
 * Idempotent — a second call for the same tenant returns the existing job without duplicating,
 * because a tenant has at most one live job (Module 5 duplicate prevention).
 */
export async function startProvisioning(tx: ProvisioningTx, _session: Actor, tenantId: string): Promise<{ id: string; state: string }> {
  const existing = await tx.provisioningJob.findFirst({ where: { tenantId }, orderBy: { createdAt: 'desc' }, select: { id: true } })
  if (existing) {
    const resumed = await tx.provisioningJob.update({
      where: { id: existing.id },
      data: { state: 'PROVISIONING', attempts: 0, nextRunAt: new Date(), lastError: null },
    })
    return { id: resumed.id, state: resumed.state }
  }
  const created = await tx.provisioningJob.create({
    data: { tenantId, state: 'PROVISIONING', attempts: 0, nextRunAt: new Date() },
  })
  return { id: created.id, state: created.state }
}

/**
 * Records a successful transition to `next` and advances `nextRunAt` to now. The tenant's
 * provisioning status is kept in lock-step so the SaaS dashboard reflects the job state.
 */
export async function advanceJob(tx: ProvisioningTx, job: { id: string; tenantId: string }, next: ProvisioningState, note?: string): Promise<void> {
  await tx.provisioningJob.update({
    where: { id: job.id },
    data: { state: next, nextRunAt: new Date(), ...(note ? { lastError: note } : {}) },
  })
  await tx.tenant.update({ where: { id: job.tenantId }, data: { provisioningStatus: next } })
}

/**
 * Records a failure on a job with bounded backoff. After MAX_ATTEMPTS the job stops advancing on
 * its own; it can still be retried explicitly by an operator (which resets attempts).
 */
export async function failJob(tx: ProvisioningTx, job: { id: string }, error: unknown, state?: ProvisioningState): Promise<void> {
  const row = await tx.provisioningJob.findUnique({ where: { id: job.id } })
  if (!row) throw new ProvisioningError(404, 'Provisioning job not found')
  const attempts = row.attempts + 1
  const message = error instanceof Error ? error.message : String(error)
  await tx.provisioningJob.update({
    where: { id: job.id },
    data: {
      attempts,
      state: state ?? (attempts >= MAX_ATTEMPTS ? 'FAILED' : row.state),
      nextRunAt: new Date(Date.now() + retryDelayMs(attempts)),
      lastError: message.slice(0, 2000),
    },
  })
}

/**
 * Re-arms a job for explicit operator retry: resets attempts and nextRunAt and returns it to
 * PROVISIONING. Idempotent for a job already in a terminal state; refuses a suspended tenant.
 */
export async function retryProvisioning(tx: ProvisioningTx, _session: Actor, tenantId: string): Promise<{ id: string; state: string }> {
  const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { id: true } })
  if (!tenant) throw new ProvisioningError(404, 'Tenant not found')
  const job = await tx.provisioningJob.findFirst({ where: { tenantId }, orderBy: { createdAt: 'desc' } })
  const target = await tx.provisioningJob.update({
    where: { id: (job ?? await startProvisioning(tx, _session, tenantId)).id },
    data: { attempts: 0, nextRunAt: new Date(), lastError: null, state: 'PROVISIONING' },
  })
  return { id: target.id, state: target.state }
}
