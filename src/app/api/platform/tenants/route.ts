import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { hashPassword } from '@/lib/auth-server'
import { withApiHandler } from '@/lib/api-server'
import { ApiError } from '@/lib/api-core'
import { recordAudit } from '@/lib/audit'
import { requirePlatformAdministrator } from '@/lib/tenant-context'
import { parseTrustedHosts } from '@/lib/tenant-host'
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

  // The password is hashed before the transaction opens, so the slow part holds no locks.
  const passwordHash = await hashPassword(data.administratorPassword)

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
        branding: {
          name: data.organisationName,
          logo: data.branding?.logoUrl ?? null,
          primaryColor: data.branding?.primaryColor ?? '#101021',
          secondaryColor: data.branding?.secondaryColor ?? '#00AEED',
        },
      },
      select: { id: true, slug: true, name: true, domain: true },
    })

    // The first administrator: active, inside the new tenant, no second factor until they enrol
    // one. No mobile number, employee id, designation or department is invented for them.
    const administrator = await tx.user.create({
      data: {
        email: data.administratorEmail,
        fullName: data.administratorFullName,
        passwordHash,
        isActive: true,
        mfaEnabled: false,
        tenantId: tenant.id,
        roleAssignments: {
          create: {
            roleId: await administratorRoleId(tx),
            assignedBy: session.userId,
            scope: 'GLOBAL',
            matchId: null,
            isActive: true,
          },
        },
      },
      select: { id: true, email: true, fullName: true },
    })

    // The platform administrator records what it did against the tenant it created. The audit
    // entry holds no password: only which account was created and which role it was given.
    await recordAudit(tx, {
      userId: session.userId,
      entityType: 'TENANT',
      entityId: tenant.id,
      action: 'CREATE',
      newValues: JSON.stringify({
        slug: tenant.slug, name: tenant.name, domain: tenant.domain,
        administratorId: administrator.id, administratorEmail: administrator.email, administratorRole: TENANT_ADMINISTRATOR_ROLE,
      }),
      changedFields: ['name', 'slug', 'domain', 'administrator'],
      severity: 'WARNING',
    }, tenant.id)

    return { tenant, administrator }
  })

  // What is returned is what the operator needs to proceed, and nothing secret: no password,
  // no password hash, no session. Whether the new address actually answers is not claimed here.
  return NextResponse.json({
    success: true,
    tenant: { id: created.tenant.id, slug: created.tenant.slug, name: created.tenant.name },
    administrator: { id: created.administrator.id, email: created.administrator.email, fullName: created.administrator.fullName, role: TENANT_ADMINISTRATOR_ROLE },
    // DNS and the reverse proxy are configured outside the application; until they are, the
    // address does not answer. The response says so rather than reporting the tenant as live.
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

/**
 * The id of the role a tenant's first administrator is given.
 *
 * The role is found by name, from a constant; the request never names a role. If the
 * application's own role definitions are missing the tenant-administration role, onboarding
 * cannot proceed and the whole transaction is rolled back rather than creating a tenant whose
 * administrator could do nothing, or giving it a broader role than intended.
 */
async function administratorRoleId(tx: Prisma.TransactionClient): Promise<string> {
  const role = await tx.role.findFirst({
    where: { name: TENANT_ADMINISTRATOR_ROLE, isActive: true },
    select: { id: true },
  })
  if (!role) throw new Error(`The tenant administrator role "${TENANT_ADMINISTRATOR_ROLE}" is missing or inactive`)
  return role.id
}
