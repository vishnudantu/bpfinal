import type { Prisma, OrgUnit, Position, PositionAppointment, RoleGrant, Membership } from '@prisma/client'
import { z } from 'zod'
import { ApiError } from './api-core'
import { requireGrantableRole } from './role-assignment'
import { ownedByTenant, runWithTenantScope } from './tenant-context'
import { prisma } from './prisma'

/**
 * Organisation authority: units, positions, appointments, dated role grants and memberships.
 *
 * This is the administrative structure a grant or membership is scoped to. It is deliberately
 * NOT the ticket `Organisation` (a requester directory that grants no rights) and it grants no
 * rights by itself — a grant is a separate RoleGrant row.
 *
 * Every write takes the tenant from the session scope (the Prisma tenant extension stamps it),
 * never from input. Cross-tenant references are refused twice: here, and by the database.
 */

export const ORG_UNIT_KINDS = [
  'OFFICE',
  'DEPARTMENT',
  'DISTRICT',
  'CLUB',
  'ACADEMY',
  'VENUE',
  'PROGRAMME',
  'ASSOCIATION',
] as const
export type OrgUnitKind = (typeof ORG_UNIT_KINDS)[number]

const code = z
  .string()
  .trim()
  .min(2, 'Code must be at least 2 characters')
  .max(16, 'Code must be at most 16 characters')
  .regex(/^[A-Z0-9_]+$/, 'Code must be uppercase letters, digits and underscores only')
const name = z.string().trim().min(2, 'Name must be at least 2 characters').max(120, 'Name must be at most 120 characters')

export const orgUnitSchema = z.object({
  code,
  name,
  kind: z.enum(ORG_UNIT_KINDS),
  parentId: z.string().optional(),
})

export const positionSchema = z.object({
  code,
  name,
  description: z.string().trim().max(500).optional(),
  orgUnitId: z.string().optional(),
})

export const appointmentSchema = z
  .object({
    positionId: z.string().min(1),
    userId: z.string().min(1),
    startsOn: z.coerce.date(),
    endsOn: z.coerce.date().optional(),
    isActing: z.boolean().optional(),
    justification: z.string().trim().max(1000).optional(),
  })
  .refine((v) => v.endsOn === undefined || v.endsOn > v.startsOn, {
    message: 'The end must be after the start',
    path: ['startsOn'],
  })

export const grantSchema = z
  .object({
    userId: z.string().min(1),
    roleId: z.string().min(1),
    orgUnitId: z.string().optional(),
    startsOn: z.coerce.date().optional(),
    endsOn: z.coerce.date().optional(),
    reason: z.string().trim().max(1000).optional(),
  })
  .refine((v) => v.endsOn === undefined || v.startsOn === undefined || v.endsOn > v.startsOn, {
    message: 'The end must be after the start',
    path: ['startsOn'],
  })

export const membershipSchema = z
  .object({
    userId: z.string().min(1),
    orgUnitId: z.string().min(1),
    startsOn: z.coerce.date().optional(),
    endsOn: z.coerce.date().optional(),
    reason: z.string().trim().max(1000).optional(),
  })
  .refine((v) => v.endsOn === undefined || v.startsOn === undefined || v.endsOn > v.startsOn, {
    message: 'The end must be after the start',
    path: ['startsOn'],
  })

export class OrganisationError extends ApiError {
  constructor(status: number, message: string) {
    super(status, message)
    this.name = 'OrganisationError'
  }
}

export type OrgTx = Pick<
  Prisma.TransactionClient,
  'orgUnit' | 'position' | 'positionAppointment' | 'roleGrant' | 'membership' | 'role' | 'user'
>

type Actor = { userId: string }

/** True when [aStart, aEnd] and [bStart, bEnd] overlap; a null end is open-ended. */
function overlaps(
  aStart: Date,
  aEnd: Date | null,
  bStart: Date,
  bEnd: Date | null,
): boolean {
  const aStop = aEnd ?? new Date(8640000000000000)
  const bStop = bEnd ?? new Date(8640000000000000)
  return aStart <= bStop && bStart <= aStop
}

async function unitExists(tx: OrgTx, id: string): Promise<boolean> {
  const unit = await tx.orgUnit.findFirst({ where: { id }, select: { id: true } })
  return unit !== null
}

async function userInTenant(tx: OrgTx, id: string): Promise<boolean> {
  const user = await tx.user.findFirst({ where: { id }, select: { id: true } })
  return user !== null
}

export async function createOrgUnit(
  tx: OrgTx,
  _session: Actor,
  input: unknown,
): Promise<OrgUnit> {
  const data = orgUnitSchema.parse(input)
  const existing = await tx.orgUnit.findFirst({ where: { code: data.code }, select: { id: true } })
  if (existing) throw new OrganisationError(409, 'A unit with this code already exists')
  if (data.parentId && !(await unitExists(tx, data.parentId))) {
    throw new OrganisationError(404, 'Parent unit not found')
  }
  // No cycle check is needed on create: a brand-new unit has no children, so naming a parent
  // cannot make it its own ancestor. (Reparenting, if added later, is where that guard belongs.)
  return tx.orgUnit.create({
    data: ownedByTenant({ code: data.code, name: data.name, kind: data.kind, parentId: data.parentId ?? null }),
  })
}

/**
 * Updates a district, club or department.
 *
 * Every other module in this product can create a record and none can correct one, so a mistyped
 * district name was permanent. This is the correction path.
 *
 * Three guards, each of which exists because skipping it corrupts the hierarchy rather than just
 * the row:
 *
 *  - A code may not be taken by a DIFFERENT unit. Re-saving the same unit's own code is fine, and
 *    refusing that would make a unit uneditable for no reason.
 *  - A unit may not become its own parent.
 *  - A unit may not be parented to one of its own descendants. That is the cycle the create path
 *    never had to check, because a new unit has no children — reparenting is exactly where the
 *    guard belongs, and the comment on createOrgUnit says so.
 */
export async function updateOrgUnit(
  tx: OrgTx,
  _session: Actor,
  input: unknown,
): Promise<OrgUnit> {
  const schema = orgUnitSchema.extend({ id: z.string().trim().min(1) })
  const data = schema.parse(input)

  const current = await tx.orgUnit.findFirst({ where: { id: data.id }, select: { id: true, code: true } })
  if (!current) throw new OrganisationError(404, 'Unit not found')

  const taken = await tx.orgUnit.findFirst({
    where: { code: data.code, id: { not: data.id } },
    select: { id: true },
  })
  if (taken) throw new OrganisationError(409, 'A unit with this code already exists')

  if (data.parentId) {
    if (data.parentId === data.id) throw new OrganisationError(422, 'A unit cannot be its own parent')
    if (!(await unitExists(tx, data.parentId))) throw new OrganisationError(404, 'Parent unit not found')
    if (await isDescendant(tx, data.id, data.parentId)) {
      throw new OrganisationError(422, 'A unit cannot be placed under one of its own districts or clubs')
    }
  }

  return tx.orgUnit.update({
    where: { id: data.id },
    data: {
      code: data.code,
      name: data.name,
      kind: data.kind,
      // A cleared parent is a deliberate reparent to the top level, not a field to be left alone.
      parentId: data.parentId ?? null,
    },
  })
}

/**
 * Whether `candidateId` sits below `ancestorId`.
 *
 * Walks upwards with a step limit rather than recursing freely: a corrupt or hostile parent chain
 * would otherwise hang the request instead of being refused.
 */
async function isDescendant(tx: OrgTx, ancestorId: string, candidateId: string): Promise<boolean> {
  const MAX_DEPTH = 32
  let cursor = candidateId
  for (let depth = 0; depth < MAX_DEPTH; depth += 1) {
    const unit = await tx.orgUnit.findFirst({ where: { id: cursor }, select: { parentId: true } })
    if (!unit?.parentId) return false
    if (unit.parentId === ancestorId) return true
    cursor = unit.parentId
  }
  return false
}

/**
 * Corrects a position.
 *
 * A position that cannot be corrected has to be left wrong forever, because retiring one that is
 * already held by someone would otherwise be the only way to change it. The duplicate check
 * excludes the position being edited, so re-saving its own code or name is allowed — refusing
 * that would make a position uneditable for no reason.
 *
 * Retiring is deliberate rather than deleting. An appointment records which position it was for,
 * and removing the position would leave those appointments pointing at nothing.
 */
export async function updatePosition(
  tx: OrgTx,
  _session: Actor,
  input: unknown,
): Promise<Position> {
  const schema = positionSchema.extend({ id: z.string().trim().min(1), isActive: z.boolean().optional() })
  const data = schema.parse(input)

  const current = await tx.position.findFirst({ where: { id: data.id }, select: { id: true } })
  if (!current) throw new OrganisationError(404, 'Position not found')

  const taken = await tx.position.findFirst({
    where: { OR: [{ code: data.code }, { name: data.name }], id: { not: data.id } },
    select: { id: true },
  })
  if (taken) throw new OrganisationError(409, 'A position with this code or name already exists')

  if (data.orgUnitId && !(await unitExists(tx, data.orgUnitId))) {
    throw new OrganisationError(404, 'Organisation unit not found')
  }

  return tx.position.update({
    where: { id: data.id },
    data: {
      code: data.code,
      name: data.name,
      description: data.description ?? null,
      orgUnitId: data.orgUnitId ?? null,
      ...(data.isActive === undefined ? {} : { isActive: data.isActive }),
    },
  })
}

export async function createPosition(
  tx: OrgTx,
  _session: Actor,
  input: unknown,
): Promise<Position> {
  const data = positionSchema.parse(input)
  const existing = await tx.position.findFirst({
    where: { OR: [{ code: data.code }, { name: data.name }] },
    select: { id: true },
  })
  if (existing) throw new OrganisationError(409, 'A position with this code or name already exists')
  if (data.orgUnitId && !(await unitExists(tx, data.orgUnitId))) {
    throw new OrganisationError(404, 'Organisation unit not found')
  }
  return tx.position.create({
    data: ownedByTenant({
      code: data.code,
      name: data.name,
      description: data.description ?? null,
      orgUnitId: data.orgUnitId ?? null,
    }),
  })
}

export async function appointToPosition(
  tx: OrgTx,
  session: Actor,
  input: unknown,
): Promise<PositionAppointment> {
  const data = appointmentSchema.parse(input)
  const position = await tx.position.findFirst({ where: { id: data.positionId }, select: { id: true } })
  if (!position) throw new OrganisationError(404, 'Position not found')
  if (!(await userInTenant(tx, data.userId))) throw new OrganisationError(404, 'User not found')

  const existing = await tx.positionAppointment.findMany({
    where: {
      positionId: data.positionId,
      isActing: false,
      OR: [{ endsOn: null }, { endsOn: { gt: data.startsOn } }],
    },
    select: { startsOn: true, endsOn: true },
  })
  if (!data.isActing) {
    for (const other of existing) {
      if (overlaps(data.startsOn, data.endsOn ?? null, other.startsOn, other.endsOn ?? null)) {
        throw new OrganisationError(
          409,
          'This position is already held for that period; mark the appointment as acting or end the current one',
        )
      }
    }
  }

  return tx.positionAppointment.create({
    data: ownedByTenant({
      positionId: data.positionId,
      userId: data.userId,
      startsOn: data.startsOn,
      endsOn: data.endsOn ?? null,
      isActing: data.isActing ?? false,
      justification: data.justification ?? null,
      authorisedBy: session.userId,
    }),
  })
}

export async function grantRole(
  tx: OrgTx,
  session: Actor,
  input: unknown,
): Promise<RoleGrant> {
  const data = grantSchema.parse(input)
  await requireGrantableRole(tx, data.roleId)
  if (!(await userInTenant(tx, data.userId))) throw new OrganisationError(404, 'User not found')
  if (data.orgUnitId && !(await unitExists(tx, data.orgUnitId))) {
    throw new OrganisationError(404, 'Organisation unit not found')
  }
  return tx.roleGrant.create({
    data: ownedByTenant({
      userId: data.userId,
      roleId: data.roleId,
      orgUnitId: data.orgUnitId ?? null,
      startsOn: data.startsOn ?? new Date(),
      endsOn: data.endsOn ?? null,
      reason: data.reason ?? null,
      grantedBy: session.userId,
    }),
  })
}

export async function grantMembership(
  tx: OrgTx,
  session: Actor,
  input: unknown,
): Promise<Membership> {
  const data = membershipSchema.parse(input)
  if (!(await userInTenant(tx, data.userId))) throw new OrganisationError(404, 'User not found')
  if (!(await unitExists(tx, data.orgUnitId))) throw new OrganisationError(404, 'Organisation unit not found')
  return tx.membership.create({
    data: ownedByTenant({
      userId: data.userId,
      orgUnitId: data.orgUnitId,
      startsOn: data.startsOn ?? new Date(),
      endsOn: data.endsOn ?? null,
      reason: data.reason ?? null,
      grantedBy: session.userId,
    }),
  })
}

export async function revokeGrant(
  tx: OrgTx,
  session: Actor,
  input: { id: string; reason?: string },
): Promise<RoleGrant> {
  const grant = await tx.roleGrant.findFirst({ where: { id: input.id }, select: { id: true, isActive: true } })
  if (!grant) throw new OrganisationError(404, 'Grant not found')
  if (!grant.isActive) throw new OrganisationError(409, 'Already revoked')
  return tx.roleGrant.update({
    where: { id: input.id },
    data: { isActive: false, revokedAt: new Date(), revokedBy: session.userId, reason: input.reason ?? null },
  })
}

export async function revokeMembership(
  tx: OrgTx,
  session: Actor,
  input: { id: string; reason?: string },
): Promise<Membership> {
  const membership = await tx.membership.findFirst({ where: { id: input.id }, select: { id: true, isActive: true } })
  if (!membership) throw new OrganisationError(404, 'Membership not found')
  if (!membership.isActive) throw new OrganisationError(409, 'Already revoked')
  return tx.membership.update({
    where: { id: input.id },
    data: { isActive: false, revokedAt: new Date(), revokedBy: session.userId, reason: input.reason ?? null },
  })
}

export interface EffectiveScope {
  readonly orgUnitId: string | null
  readonly orgUnitCode: string | null
  readonly roleName: string
  readonly roleId: string
}

export interface EffectivePermissions {
  readonly roles: string[]
  readonly permissions: string[]
  readonly scopes: EffectiveScope[]
}

/**
 * The roles, permissions and scopes a user holds right now, from dated, active grants.
 * Legacy `RoleAssignment` rows are the sign-in path's concern; this reads RoleGrant only.
 */
export async function effectivePermissions(tx: OrgTx, userId: string): Promise<EffectivePermissions> {
  const now = new Date()
  const grants = await tx.roleGrant.findMany({
    where: {
      userId,
      isActive: true,
      startsOn: { lte: now },
      OR: [{ endsOn: null }, { endsOn: { gt: now } }],
    },
    select: { roleId: true, orgUnitId: true },
  })

  const roleIds = [...new Set(grants.map((g) => g.roleId))]
  const unitIds = [...new Set(grants.map((g) => g.orgUnitId).filter((id): id is string => id !== null))]

  const roles = await runWithTenantScope({ kind: 'platform' }, async () => {
    const found = await prisma.role.findMany({
      where: { id: { in: roleIds } },
      select: {
        id: true,
        name: true,
        isActive: true,
        permissions: { select: { permission: { select: { key: true } } } },
      },
    })
    return found
  })
  const roleById = new Map(roles.map((r) => [r.id, r]))

  const units = unitIds.length
    ? await tx.orgUnit.findMany({ where: { id: { in: unitIds } }, select: { id: true, code: true } })
    : []
  const codeById = new Map(units.map((u) => [u.id, u.code]))

  const roleSet = new Set<string>()
  const permissionSet = new Set<string>()
  const scopes: EffectiveScope[] = []
  for (const grant of grants) {
    const role = roleById.get(grant.roleId)
    if (!role || !role.isActive) continue
    roleSet.add(role.name)
    for (const rp of role.permissions) permissionSet.add(rp.permission.key)
    scopes.push({
      orgUnitId: grant.orgUnitId,
      orgUnitCode: grant.orgUnitId ? (codeById.get(grant.orgUnitId) ?? null) : null,
      roleName: role.name,
      roleId: role.id,
    })
  }

  return {
    roles: [...roleSet].sort(),
    permissions: [...permissionSet].sort(),
    scopes,
  }
}

/** Pure: whether a grant is effective at `at` (defaults to now). */
export function isGrantEffective(
  grant: { startsOn: Date; endsOn: Date | null; isActive: boolean },
  at: Date = new Date(),
): boolean {
  if (!grant.isActive) return false
  if (grant.startsOn > at) return false
  if (grant.endsOn !== null && grant.endsOn <= at) return false
  return true
}
