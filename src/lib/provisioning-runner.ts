import { prisma } from './prisma'
import { runWithTenantScope } from './tenant-context'
import { advanceJob, failJob, MAX_ATTEMPTS, type ProvisioningState } from './provisioning'

/**
 * Background provisioning runner (Module 5, "Cron/Job processes pending provisioning tasks").
 *
 * An external timer (a cron/Job that runs `scripts/run-provisioning`) calls `processDueJobs`. It
 * pulls every job that is due and advances it a single step. Each step is cheap and idempotent;
 * a failure records bounded backoff and never recreates the tenant or loses data.
 *
 * Transitions are driven by observable application state (Module 5 requirement):
 *   INVITATION_PENDING -> INVITATION_SENT   when the open invitation's delivery is confirmed
 *   INVITATION_SENT    -> HTTPS_PENDING     when the administrator has accepted (an admin
 *                                           user now exists inside the tenant)
 *   HTTPS_PENDING      -> WORKSPACE_READY   when the tenant is active (Caddy issues TLS
 *                                           on-demand when the host is first requested)
 *   WORKSPACE_READY    -> ACTIVE
 *
 * A step that is not yet ready schedules the next attempt with a short delay (bounded retry), it
 * does not fail the job; only an exception is a failure.
 */

export interface JobOutcome {
  tenantId: string
  jobId: string
  from: string
  to: string
  failed: boolean
}

/** The next observable state for a job in `state`, or null when it is not yet ready. */
async function nextStateFor(tenantId: string, state: string): Promise<string | null> {
  switch (state) {
    case 'INVITATION_PENDING': {
      // Delivery is attempted at create/resend time (the only moment the raw token is available);
      // the runner reads the recorded outcome. It never re-sends: only the token's hash is stored.
      const open = await prisma.adminInvitation.findFirst({ where: { tenantId, status: { in: ['PENDING', 'SENT'] } }, select: { id: true, deliveryStatus: true } })
      if (!open) return 'HTTPS_PENDING' // no open invitation: an administrator already exists
      return open.deliveryStatus === 'DELIVERED' ? 'INVITATION_SENT' : null
    }
    case 'INVITATION_SENT': {
      const admin = await prisma.user.findFirst({ where: { tenantId, isActive: true }, select: { id: true } })
      return admin ? 'HTTPS_PENDING' : null
    }
    case 'HTTPS_PENDING': {
      const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { isActive: true } })
      return tenant?.isActive ? 'WORKSPACE_READY' : null
    }
    case 'WORKSPACE_READY':
      return 'ACTIVE'
    default:
      return null // DRAFT / PROVISIONING / terminal: the operator starts it explicitly
  }
}

const WAIT_RETRY_MS = 5 * 60 * 1000

/**
 * Processes every due job once. Returns an outcome per job so a caller or test can observe what
 * happened. A job that is not yet ready is re-scheduled (not failed); only an exception is a
 * failure, which records bounded backoff.
 *
 * The runner is a platform actor: it runs in the platform scope, because it advances
 * platform-owned jobs (ProvisioningJob is a platform table) and reads cross-tenant state
 * (tenants, invitations, users).
 */
export async function processDueJobs(now = new Date()): Promise<JobOutcome[]> {
  return runWithTenantScope({ kind: 'platform' }, async () => {
    const outcomes: JobOutcome[] = []
    const due = await prisma.provisioningJob.findMany({
      where: { state: { notIn: ['ACTIVE', 'SUSPENDED'] }, nextRunAt: { lte: now }, attempts: { lt: MAX_ATTEMPTS } },
      orderBy: { createdAt: 'asc' },
      take: 100,
    })

    for (const job of due) {
      try {
        const next = await nextStateFor(job.tenantId, job.state)
        if (next === null) {
          // Not ready yet: bounded retry, not a failure.
          await prisma.provisioningJob.update({ where: { id: job.id }, data: { nextRunAt: new Date(Date.now() + WAIT_RETRY_MS) } })
          outcomes.push({ tenantId: job.tenantId, jobId: job.id, from: job.state, to: job.state, failed: false })
        } else {
          await prisma.$transaction((tx) => advanceJob(tx, { id: job.id, tenantId: job.tenantId }, next as ProvisioningState))
          outcomes.push({ tenantId: job.tenantId, jobId: job.id, from: job.state, to: next, failed: false })
        }
      } catch (error) {
        await prisma.$transaction((tx) => failJob(tx, { id: job.id }, error)).catch(() => undefined)
        outcomes.push({ tenantId: job.tenantId, jobId: job.id, from: job.state, to: 'FAILED', failed: true })
      }
    }
    return outcomes
  })
}
