import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { withApiHandler } from '@/lib/api-server'
import { ApiError } from '@/lib/api-core'
import { recordAudit } from '@/lib/audit'
import { requirePlatformAdministrator } from '@/lib/tenant-context'
import { parseTrustedHosts } from '@/lib/tenant-host'
import { generateInvitationToken, INVITATION_TTL_MS } from '@/lib/admin-invitation'
import { deliverInvitation } from '@/lib/invitation-delivery'
import { startProvisioning, advanceJob } from '@/lib/provisioning'
import {
  OnboardingConflictError,
  parseOnboardingRequest,
  requirePlatformAdministrationHost,
  TENANT_ADMINISTRATOR_ROLE,
  type ConflictKind,
} from '@/lib/platform-onboarding'

const NO_STORE = { 'Cache-Control': 'no-store' } as const

/**
 * GET /api/platform/tenants — the platform administrator's list of every tenant.
 *
 * A tenant session is refused at the data layer (Tenant is a platform table) and again here:
 * the permission check and `requirePlatformAdministrator` both run before any read. The list is
 * the deployment state the SaaS owner sees on its own panel, and is never visible to a tenant.
 */
export const GET = withApiHandler(async (_request: NextRequest, session) => {
  requirePlatformAdministrator(session)
  const tenants = await prisma.tenant.findMany({
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: {
      id: true,
      name: true,
      slug: true,
      domain: true,
      isActive: true,
      createdAt: true,
      deactivatedAt: true,
      provisioningStatus: true,
      shortName: true,
      associationType: true,
      sport: true,
      state: true,
      // The open invitation (if any) and its delivery outcome are what the SaaS dashboard
      // reports: whether the administrator has been invited, whether delivery was confirmed,
      // and whether the tenant has an administrator yet.
      invitations: {
        where: { status: { in: ['PENDING', 'SENT'] } },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { id: true, email: true, mobileNumber: true, status: true, deliveryStatus: true, expiresAt: true },
      },
      _count: { select: { users: true } },
    },
  })
  return NextResponse.json({ success: true, tenants }, { headers: NO_STORE })
})

/** The one response shape for a failure: a message, and which field it concerns when it is one. */
const refusal = (status: number, error: string, details?: Array<{ field: string; message: string }>) =>
  NextResponse.json(details ? { success: false, error, details } : { success: false, error }, { status, headers: NO_STORE })

/**
 * POST /api/platform/tenants — creates a tenant and its first administrator.
 *
 * Platform onboarding. It is a separate route from `api/tenants/onboard`, which lets a tenant
 * set its own branding and creates nothing; that behaviour is unchanged.
 *
 * Who may call it, each check independent of the ones before it:
 *
 *   1. a session that exists in the database (`withApiHandler`), else 401;
 *   2. the platform administrator: no tenant, and the `SUPER_ADMIN` role, else 403. A tenant
 *      administrator holding `settings:write` is not enough, and a tenant user that also
 *      carries `SUPER_ADMIN` is still a tenant user;
 *   3. the request is sent to the configured administration host, else 403.
 *
 * Nothing about the new tenant's administrator comes from the request beyond its name, email
 * and password: the role is a constant, the tenant is the one being created, and every other
 * profile field is left empty.
 *
 * The three writes — tenant, administrator, role assignment — and the audit event are one
 * transaction. If any of them fails nothing is created.
 */
export const POST = withApiHandler(async (request: NextRequest, session) => {
  requirePlatformAdministrator(session)
  requirePlatformAdministrationHost(request.headers.get('host'), {
    hosts: parseTrustedHosts(process.env.TRUSTED_HOSTS),
    administrationHost: process.env.PLATFORM_ADMIN_HOST ?? null,
  })

  // A malformed body or an invalid field is the caller's problem (400), answered with the field
  // it concerns; the handler's own error path would log it as a fault, which it is not.
  let data
  try {
    data = parseOnboardingRequest(await readJsonBody(request))
  } catch (error) {
    if (error instanceof ApiError && error.status === 400) return refusal(400, error.message, error.details as Array<{ field: string; message: string }> | undefined)
    throw error
  }

  const { token, tokenHash } = generateInvitationToken()
  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS)

  const created = await prisma.$transaction(async (tx) => {
    // Uniqueness is checked first and answered as 409. The database's own unique constraints
    // remain the final authority: two requests racing past these reads are settled by the
    // constraint, and the loser fails and rolls back like any other failed attempt.
    const existing = await existingConflicts(tx, data.slug, data.administratorEmail, data.organisationName)
    if (existing) throw existing

    // The address a tenant is reached at is its slug beneath the platform domain, which is how
    // lib/tenant-host resolves a host: by `slug`, with `domain` kept equal to it.
    const tenant = await tx.tenant.create({
      data: {
        name: data.organisationName,
        slug: data.slug,
        domain: data.slug,
        isActive: true,
        shortName: data.shortName ?? null,
        associationType: data.associationType ?? null,
        sport: data.sport ?? null,
        state: data.state ?? null,
        provisioningStatus: 'INVITATION_PENDING',
        branding: {
          name: data.organisationName,
          logo: data.branding?.logoUrl ?? null,
          primaryColor: data.branding?.primaryColor ?? '#101021',
          secondaryColor: data.branding?.secondaryColor ?? '#00AEED',
        },
      },
      select: { id: true, slug: true, name: true, domain: true },
    })

    // The invitation is issued instead of a password: only its hash is stored. The administrator
    // creates their own password when they accept it. No administrator User row is created yet.
    const invitation = await tx.adminInvitation.create({
      data: {
        tenantId: tenant.id,
        tokenHash,
        email: data.administratorEmail,
        fullName: data.administratorFullName,
        mobileNumber: data.administratorMobileNumber ?? null,
        status: 'PENDING',
        expiresAt,
      },
      select: { id: true },
    })

    // The provisioning job is the tenant's onboarding state machine (Module 5). It starts in
    // INVITATION_PENDING, matching the tenant's provisioningStatus, and is advanced by the
    // background runner as delivery and acceptance are observed.
    const job = await startProvisioning(tx, session, tenant.id)
    await advanceJob(tx, { id: job.id, tenantId: tenant.id }, 'INVITATION_PENDING')

    // The platform administrator records what it did against the tenant it created. The audit
    // entry holds no password and no invitation token.
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'TENANT',
      entityId: tenant.id,
      action: 'CREATE',
      newValues: JSON.stringify({
        slug: tenant.slug, name: tenant.name, domain: tenant.domain,
        administratorEmail: data.administratorEmail, administratorRole: TENANT_ADMINISTRATOR_ROLE,
      }),
      changedFields: ['name', 'slug', 'domain', 'administrator'],
      severity: 'WARNING',
    }, tenant.id)

    return { tenant, invitation, job }
  })

  // Delivery is attempted after the transaction commits, so a send never holds the commit's
  // locks. Without a configured provider this records the invitation as PENDING (not delivered);
  // it is never claimed as sent.
  const delivery = await deliverInvitation(created.invitation.id, token, `${process.env.APP_URL ?? ''}`.replace(/\/$/, '') || 'https://app.behindplay.com')

  // What is returned is what the operator needs to proceed. The invitation token is returned
  // exactly once so the operator can deliver it; it is never stored or logged by this route.
  return NextResponse.json({
    success: true,
    tenant: { id: created.tenant.id, slug: created.tenant.slug, name: created.tenant.name },
    administrator: { email: data.administratorEmail, fullName: data.administratorFullName, role: TENANT_ADMINISTRATOR_ROLE },
    invitation: { token, expiresAt: expiresAt.toISOString(), deliveryStatus: delivery.deliveryStatus },
    hostProvisioned: false,
  }, { status: 201, headers: NO_STORE })
})

/** Reads the JSON body of the request, refusing anything that is not a JSON object. */
async function readJsonBody(request: NextRequest): Promise<unknown> {
  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    throw new ApiError(400, 'Request body must be valid JSON')
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError(400, 'Request body must be a JSON object')
  }
  return raw
}

/**
 * The one conflict that makes this request impossible, or null when there is none.
 *
 * All three of the tenant's unique fields are examined, not only the slug: `name` and `domain`
 * are unique as well, and a clash on any of them must be the same clean 409 rather than a raw
 * constraint failure. The administrator's email is unique across the whole platform, so an
 * address already belonging to any user, in any tenant, refuses the request: an existing account
 * is never moved into or merged with the new tenant.
 */
async function existingConflicts(
  tx: Prisma.TransactionClient,
  slug: string,
  administratorEmail: string,
  organisationName: string,
): Promise<OnboardingConflictError | null> {
  const tenant = await tx.tenant.findFirst({
    where: { OR: [{ slug }, { domain: slug }, { name: organisationName }] },
    select: { slug: true, domain: true, name: true },
  })
  if (tenant) {
    const kind: ConflictKind = 'slug'
    const which = tenant.slug === slug || tenant.domain === slug ? 'address' : 'name'
    const message = which === 'address'
      ? 'A tenant already uses that address'
      : 'A tenant already uses that organisation name'
    return new OnboardingConflictError(kind, message, [{ field: which === 'address' ? 'slug' : 'organisationName', message }])
  }
  const emailTaken = await tx.user.findUnique({ where: { email: administratorEmail }, select: { id: true } })
  if (emailTaken) {
    return new OnboardingConflictError('administratorEmail', 'An account already uses that administrator email', [{ field: 'administratorEmail', message: 'An account already uses that administrator email' }])
  }
  return null
}

// The tenant-administrator role id resolution moved to lib/admin-invitation (shared with the
// invitation accept route). This file no longer needs it; it was previously only used to create
// the first administrator, which the invitation flow now does at acceptance time.
