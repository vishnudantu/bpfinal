/**
 * Activities (lib/activities), against the REAL tenant extension over a recording client.
 *
 * The properties worth pinning: an activity is tenant-scoped end to end; a status cannot move
 * backwards or reopen a completed activity; attendance is a per-participant fact rather than a
 * flag on the activity; and `impactOf` returns what a change would touch, which is the whole
 * reason the aggregate exists.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { runWithTenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import {
  addParticipant, changeStatus, commitResource, impactOf, listActivities,
  recordAttendance, recordCompletion, scheduleActivity, type ActivitiesTx,
} from '@/lib/activities'

interface Row { id: string; tenantId: string; [key: string]: unknown }
const rows: Record<string, Row[]> = { Activity: [], ActivityParticipant: [], ActivityResource: [], Person: [], Venue: [], OrgUnit: [], Season: [] }
const SESSION = { userId: 'u1' }

function seed(model: string, row: Row): void { rows[model].push(row) }

/**
 * Prisma applies column defaults on the database side. A recorder that stores only the supplied
 * data leaves those columns undefined, and every assertion about a freshly created row fails for a
 * reason that has nothing to do with the service.
 */
const COLUMN_DEFAULTS: Record<string, Record<string, unknown>> = {
  Activity: { status: 'PLANNED' },
  ActivityParticipant: { attendance: 'CONFIRMED' },
  ActivityResource: { quantity: 1 },
}

function buildClient(): ActivitiesTx {
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  let sequence = 0

  const matches = (row: Record<string, unknown>, where: Record<string, unknown>): boolean => {
    for (const [key, expected] of Object.entries(where)) {
      if (expected === undefined) continue
      if (key === 'AND') { if (!(expected as Array<Record<string, unknown>>).every((c) => matches(row, c))) return false; continue }
      if (key === 'OR') { if (!(expected as Array<Record<string, unknown>>).some((c) => matches(row, c))) return false; continue }
      if (key === 'NOT') { if (matches(row, expected as Record<string, unknown>)) return false; continue }
      const actual = row[key]
      if (expected !== null && typeof expected === 'object' && !(expected instanceof Date)) {
        const op = expected as Record<string, unknown>
        if ('gte' in op) { if ((actual as Date).getTime() < (op.gte as Date).getTime()) return false; continue }
        if ('not' in op) { if (actual === op.not) return false; continue }
      }
      if (actual !== expected) return false
    }
    return true
  }

  const recorder = Prisma.defineExtension({
    name: 'recorder',
    query: {
      async $allOperations({ model, operation, args, query }) {
        const name = String(model)
        const store = ((rows[name] ??= []) as Array<Record<string, unknown>>)
        const where = ((args as { where?: Record<string, unknown> }).where ?? {}) as Record<string, unknown>
        if (operation === 'findFirst') {
          const found = store.find((row) => matches(row, where))
          if (!found) return Promise.resolve(null)
          // Prisma's `include` expands relations on the returned row. Ignoring it leaves
          // `activity.resources` undefined, and the service legitimately reads it.
          const include = ((args as { include?: Record<string, unknown> }).include ?? {}) as Record<string, unknown>
          if (name === 'Activity' && ('participants' in include || 'resources' in include)) {
            const children = (table: string) =>
              ((rows[table] ?? []) as Array<Record<string, unknown>>)
                .filter((row) => row.activityId === found.id && row.tenantId === found.tenantId)
            return Promise.resolve({
              ...found,
              ...(('participants' in include) ? { participants: children('ActivityParticipant') } : {}),
              ...(('resources' in include) ? { resources: children('ActivityResource') } : {}),
            })
          }
          return Promise.resolve(found)
        }
        if (operation === 'create') {
          const data = ((args as { data?: Record<string, unknown> }).data ?? {}) as Record<string, unknown>
          const row: Record<string, unknown> = { id: `a-${++sequence}`, ...COLUMN_DEFAULTS[name], ...data }
          store.push(row); return Promise.resolve(row)
        }
        if (operation === 'update') {
          const target = store.find((row) => matches(row, where))
          if (!target) return Promise.resolve(null)
          Object.assign(target, (args as { data: Record<string, unknown> }).data)
          return Promise.resolve(target)
        }
        if (operation === 'findMany') return Promise.resolve(store.filter((row) => matches(row, where)))
        return query(args)
      },
    },
  })
  return base.$extends(tenantIsolationExtension()).$extends(recorder) as unknown as ActivitiesTx
}

let db: ActivitiesTx
const asTenant = <T,>(tenantId: string, fn: () => Promise<T>): Promise<T> =>
  runWithTenantScope({ kind: 'tenant', tenantId }, fn)

const CAMP = {
  kind: 'CAMP' as const,
  name: 'South District Camp',
  startsOn: new Date('2026-03-01'),
  endsOn: new Date('2026-03-05'),
}

function seedStandardTenants(): void {
  seed('Person', { id: 'p1', tenantId: 'tenant-alpha', fullName: 'Alice' })
  seed('Person', { id: 'p2', tenantId: 'tenant-beta', fullName: 'Bob' })
  seed('Venue', { id: 'v1', tenantId: 'tenant-alpha', name: 'City Ground' })
  seed('Venue', { id: 'v-other', tenantId: 'tenant-beta', name: 'Elsewhere' })
}

beforeEach(() => {
  for (const key of Object.keys(rows)) rows[key] = []
  seedStandardTenants()
  db = buildClient()
})

describe('scheduling', () => {
  it('schedules an activity against the session tenant, still PLANNED', async () => {
    const activity = await asTenant('tenant-alpha', () => scheduleActivity(db, SESSION, { ...CAMP, venueId: 'v1' }))
    expect(activity).toMatchObject({ status: 'PLANNED', tenantId: 'tenant-alpha', kind: 'CAMP' })
  })

  it('refuses a venue from another tenant', async () => {
    await expect(asTenant('tenant-alpha', () => scheduleActivity(db, SESSION, { ...CAMP, venueId: 'v-other' })))
      .rejects.toThrow(/Venue not found/)
  })

  it('refuses an activity that ends before it starts', async () => {
    await expect(asTenant('tenant-alpha', () => scheduleActivity(db, SESSION, { ...CAMP, endsOn: new Date('2026-02-01') })))
      .rejects.toThrow()
  })

  it('needs no venue at all', async () => {
    const activity = await asTenant('tenant-alpha', () => scheduleActivity(db, SESSION, CAMP))
    expect(activity).toBeTruthy()
  })
})

describe('status', () => {
  async function planned(): Promise<Row> {
    return (await asTenant('tenant-alpha', () => scheduleActivity(db, SESSION, CAMP))) as unknown as Row
  }

  it('walks the forward path', async () => {
    const activity = await planned()
    for (const status of ['APPROVED', 'IN_PROGRESS', 'COMPLETED']) {
      const moved = await asTenant('tenant-alpha', () => changeStatus(db, SESSION, { activityId: activity.id as string, status }))
      expect(moved.status).toBe(status)
    }
  })

  it('refuses to skip a step', async () => {
    const activity = await planned()
    await expect(asTenant('tenant-alpha', () => changeStatus(db, SESSION, { activityId: activity.id as string, status: 'COMPLETED' })))
      .rejects.toThrow(/cannot become completed/)
  })

  it('refuses to reopen a completed activity', async () => {
    const activity = await planned()
    for (const status of ['APPROVED', 'IN_PROGRESS', 'COMPLETED']) {
      await asTenant('tenant-alpha', () => changeStatus(db, SESSION, { activityId: activity.id as string, status }))
    }
    await expect(asTenant('tenant-alpha', () => changeStatus(db, SESSION, { activityId: activity.id as string, status: 'IN_PROGRESS' })))
      .rejects.toThrow(/cannot become in_progress/)
  })

  it('refuses to revive a cancelled activity', async () => {
    const activity = await planned()
    await asTenant('tenant-alpha', () => changeStatus(db, SESSION, { activityId: activity.id as string, status: 'CANCELLED' }))
    await expect(asTenant('tenant-alpha', () => changeStatus(db, SESSION, { activityId: activity.id as string, status: 'APPROVED' })))
      .rejects.toThrow()
  })

  it('requires an end date before completing', async () => {
    const activity = await asTenant('tenant-alpha', () => scheduleActivity(db, SESSION, { kind: 'TRIAL', name: 'Open trials', startsOn: new Date('2026-04-01') }))
    await asTenant('tenant-alpha', () => changeStatus(db, SESSION, { activityId: activity.id as string, status: 'APPROVED' }))
    await asTenant('tenant-alpha', () => changeStatus(db, SESSION, { activityId: activity.id as string, status: 'IN_PROGRESS' }))
    await expect(asTenant('tenant-alpha', () => changeStatus(db, SESSION, { activityId: activity.id as string, status: 'COMPLETED' })))
      .rejects.toThrow(/Record the end date/)
  })

  it('refuses an activity belonging to another tenant', async () => {
    const activity = await planned()
    await expect(asTenant('tenant-beta', () => changeStatus(db, SESSION, { activityId: activity.id as string, status: 'APPROVED' })))
      .rejects.toThrow(/Activity not found/)
  })
})

describe('participants and attendance', () => {
  async function activity(): Promise<Row> {
    return (await asTenant('tenant-alpha', () => scheduleActivity(db, SESSION, CAMP))) as unknown as Row
  }

  it('records who was promised, separately from who turned up', async () => {
    const camp = await activity()
    const participant = (await asTenant('tenant-alpha', () =>
      addParticipant(db, SESSION, { activityId: camp.id, personId: 'p1', capacity: 'PLAYER' }))) as unknown as Row
    expect(participant.attendance).toBe('CONFIRMED')

    await asTenant('tenant-alpha', () => recordAttendance(db, SESSION, { participantId: participant.id as string, attendance: 'ABSENT' }))
    expect(rows.ActivityParticipant[0]).toMatchObject({ attendance: 'ABSENT', capacity: 'PLAYER' })
  })

  it('refuses the same person twice', async () => {
    const camp = await activity()
    await asTenant('tenant-alpha', () => addParticipant(db, SESSION, { activityId: camp.id, personId: 'p1', capacity: 'PLAYER' }))
    await expect(asTenant('tenant-alpha', () =>
      addParticipant(db, SESSION, { activityId: camp.id, personId: 'p1', capacity: 'COACH' })))
      .rejects.toThrow(/already part of the activity/)
  })

  it('refuses a person from another tenant', async () => {
    const camp = await activity()
    await expect(asTenant('tenant-alpha', () =>
      addParticipant(db, SESSION, { activityId: camp.id, personId: 'p2', capacity: 'PLAYER' })))
      .rejects.toThrow(/Person not found/)
  })
})

describe('resources and impact', () => {
  it('commits resources and reports what a change would touch', async () => {
    const camp = (await asTenant('tenant-alpha', () => scheduleActivity(db, SESSION, CAMP))) as unknown as Row
    await asTenant('tenant-alpha', () => addParticipant(db, SESSION, { activityId: camp.id as string, personId: 'p1', capacity: 'PLAYER' }))
    await asTenant('tenant-alpha', () => commitResource(db, SESSION, { activityId: camp.id, kind: 'NETS', label: 'Four nets', quantity: 4, cost: 1200 }))
    await asTenant('tenant-alpha', () => commitResource(db, SESSION, { activityId: camp.id, kind: 'CATERING', label: 'Lunch', quantity: 40, cost: 300 }))

    const impact = await asTenant('tenant-alpha', () => impactOf(db, camp.id as string))
    expect(impact.summary.participants).toBe(1)
    expect(impact.summary.committedCost).toBe(1500)
    expect(impact.resources).toHaveLength(2)
  })

  it('treats an uncosted resource as zero rather than NaN', async () => {
    const camp = (await asTenant('tenant-alpha', () => scheduleActivity(db, SESSION, CAMP))) as unknown as Row
    await asTenant('tenant-alpha', () => commitResource(db, SESSION, { activityId: camp.id, kind: 'KIT', label: 'Kits' }))
    const impact = await asTenant('tenant-alpha', () => impactOf(db, camp.id as string))
    expect(impact.summary.committedCost).toBe(0)
  })

  it('rejects a non-positive quantity', async () => {
    const camp = (await asTenant('tenant-alpha', () => scheduleActivity(db, SESSION, CAMP))) as unknown as Row
    await expect(asTenant('tenant-alpha', () =>
      commitResource(db, SESSION, { activityId: camp.id, kind: 'NETS', label: 'Nets', quantity: 0 })))
      .rejects.toThrow()
  })
})

describe('completion', () => {
  it('records a report and closes the activity', async () => {
    const camp = (await asTenant('tenant-alpha', () => scheduleActivity(db, SESSION, CAMP))) as unknown as Row
    const completed = await asTenant('tenant-alpha', () => recordCompletion(db, SESSION, {
      activityId: camp.id, report: 'Forty players attended; four nets delivered on schedule.',
    }))
    expect(completed.status).toBe('COMPLETED')
    expect(completed.completedOn).toBeTruthy()
  })

  it('refuses a report too short to be one', async () => {
    const camp = (await asTenant('tenant-alpha', () => scheduleActivity(db, SESSION, CAMP))) as unknown as Row
    await expect(asTenant('tenant-alpha', () => recordCompletion(db, SESSION, { activityId: camp.id, report: 'Done' })))
      .rejects.toThrow()
  })
})

describe('the extension is engaged', () => {
  it('refuses to schedule with no tenant scope', async () => {
    // Refused before the database is reached at all: `ownedByTenant` cannot resolve a tenant id
    // from no scope, so no write is even attempted.
    await expect(scheduleActivity(db, SESSION, CAMP)).rejects.toThrow(/tenant scope/)
  })

  it('lists only the session tenant activities', async () => {
    seed('Activity', { id: 'foreign', tenantId: 'tenant-beta', kind: 'CAMP', name: 'Elsewhere', startsOn: new Date(), status: 'PLANNED' })
    await asTenant('tenant-alpha', () => scheduleActivity(db, SESSION, CAMP))
    const visible = await asTenant('tenant-alpha', () => listActivities(db))
    expect(visible).toHaveLength(1)
  })
})