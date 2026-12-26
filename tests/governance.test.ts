/**
 * Governance (lib/governance), against the REAL tenant extension over a recording client.
 *
 * The properties that matter are the ones an association relies on years later: a decision is
 * immutable, adoption is recorded separately from drafting the minutes, a cancelled meeting has no
 * minutes, and an action cannot be closed without saying what was done.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { runWithTenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import {
  addAgendaItem, assignAction, carryForward, closeAction, conveneMeeting, listMeetings,
  openActions, recordAttendance, recordDecision, recordMinutes, type GovernanceTx,
} from '@/lib/governance'

interface Row { id: string; tenantId: string; [key: string]: unknown }
const rows: Record<string, Row[]> = {
  Meeting: [], AgendaItem: [], MeetingDecision: [], MeetingAction: [], MeetingAttendance: [], Person: [], OrgUnit: [],
}
const SESSION = { userId: 'u1' }

function seed(model: string, row: Row): void { rows[model].push(row) }

const COLUMN_DEFAULTS: Record<string, Record<string, unknown>> = {
  Meeting: { status: 'SCHEDULED' },
  AgendaItem: { purpose: 'FOR_DISCUSSION', outcome: 'PENDING' },
  MeetingAction: { status: 'OPEN' },
  MeetingAttendance: { capacity: 'MEMBER', attendance: 'PRESENT' },
}

function buildClient(): GovernanceTx {
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  let sequence = 0

  const matches = (row: Record<string, unknown>, where: Record<string, unknown>): boolean => {
    for (const [key, expected] of Object.entries(where)) {
      if (expected === undefined) continue
      if (key === 'AND') { if (!(expected as Array<Record<string, unknown>>).every((c) => matches(row, c))) return false; continue }
      if (key === 'NOT') { if (matches(row, expected as Record<string, unknown>)) return false; continue }
      if (key === 'notIn') { if ((expected as string[]).includes(String(row.__key))) return false; continue }
      const actual = row[key]
      if (expected !== null && typeof expected === 'object' && !(expected instanceof Date)) {
        const op = expected as Record<string, unknown>
        if ('lte' in op) { if ((actual as Date).getTime() > (op.lte as Date).getTime()) return false; continue }
        if ('notIn' in op) { if ((op.notIn as string[]).includes(String(actual))) return false; continue }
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
        if (operation === 'findFirst') return Promise.resolve(store.find((row) => matches(row, where)) ?? null)
        if (operation === 'create') {
          const data = ((args as { data?: Record<string, unknown> }).data ?? {}) as Record<string, unknown>
          const row: Record<string, unknown> = { id: `g-${++sequence}`, ...COLUMN_DEFAULTS[name], ...data }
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
  return base.$extends(tenantIsolationExtension()).$extends(recorder) as unknown as GovernanceTx
}

let db: GovernanceTx
const asTenant = <T,>(tenantId: string, fn: () => Promise<T>): Promise<T> =>
  runWithTenantScope({ kind: 'tenant', tenantId }, fn)

const COUNCIL = { kind: 'APEX_COUNCIL' as const, title: 'Apex Council — March 2026', heldOn: new Date('2026-03-10') }

beforeEach(() => {
  for (const key of Object.keys(rows)) rows[key] = []
  seed('Person', { id: 'p1', tenantId: 'tenant-alpha', fullName: 'Alice' })
  seed('Person', { id: 'p2', tenantId: 'tenant-beta', fullName: 'Bob' })
  db = buildClient()
})

describe('convening', () => {
  it('schedules a meeting as SCHEDULED', async () => {
    const meeting = await asTenant('tenant-alpha', () => conveneMeeting(db, SESSION, COUNCIL))
    expect(meeting).toMatchObject({ status: 'SCHEDULED', tenantId: 'tenant-alpha' })
  })

  it('refuses a unit from another tenant', async () => {
    seed('OrgUnit', { id: 'u-other', tenantId: 'tenant-beta', name: 'Elsewhere' })
    await expect(asTenant('tenant-alpha', () => conveneMeeting(db, SESSION, { ...COUNCIL, orgUnitId: 'u-other' })))
      .rejects.toThrow(/Organisational unit not found/)
  })
})

describe('decisions', () => {
  async function meeting(): Promise<Row> {
    return (await asTenant('tenant-alpha', () => conveneMeeting(db, SESSION, COUNCIL))) as unknown as Row
  }

  it('records a decision against the meeting', async () => {
    const council = await meeting()
    const decision = await asTenant('tenant-alpha', () => recordDecision(db, SESSION, {
      meetingId: council.id, resolution: 'That the district receive four sets of practice nets.', disposition: 'APPROVED',
    }))
    expect(decision).toMatchObject({ disposition: 'APPROVED' })
    // Read straight from the store rather than through the client: an unscoped query is refused,
    // which is the rule this whole file is written against.
    expect(rows.MeetingDecision).toHaveLength(1)
  })

  it('refuses a resolution too short to be one', async () => {
    const council = await meeting()
    await expect(asTenant('tenant-alpha', () => recordDecision(db, SESSION, {
      meetingId: council.id, resolution: 'Yes', disposition: 'APPROVED',
    }))).rejects.toThrow()
  })

  it('refuses an agenda item from another meeting', async () => {
    const first = await meeting()
    const second = (await asTenant('tenant-alpha', () => conveneMeeting(db, SESSION, { ...COUNCIL, title: 'Second sitting' }))) as unknown as Row
    const item = (await asTenant('tenant-alpha', () => addAgendaItem(db, SESSION, { meetingId: first.id, title: 'Nets for the district' }))) as unknown as Row
    await expect(asTenant('tenant-alpha', () => recordDecision(db, SESSION, {
      meetingId: second.id, agendaItemId: item.id as string, resolution: 'Resolved that the matter proceed.', disposition: 'APPROVED',
    }))).rejects.toThrow(/another meeting/)
  })
})

describe('minutes and adoption', () => {
  async function meeting(): Promise<Row> {
    return (await asTenant('tenant-alpha', () => conveneMeeting(db, SESSION, COUNCIL))) as unknown as Row
  }

  it('drafting does not adopt', async () => {
    const council = await meeting()
    const drafted = await asTenant('tenant-alpha', () => recordMinutes(db, SESSION, {
      meetingId: council.id, minutes: 'The council discussed practice nets and agreed to allocate four sets.', adopt: false,
    }))
    expect(drafted.status).toBe('MINUTES_DRAFTED')
    expect(drafted.adoptedOn ?? null).toBe(null)
  })

  it('adoption is a recorded act with its own date', async () => {
    const council = await meeting()
    const adopted = await asTenant('tenant-alpha', () => recordMinutes(db, SESSION, {
      meetingId: council.id, minutes: 'The council discussed practice nets and agreed to allocate four sets.', adopt: true,
    }))
    expect(adopted.status).toBe('MINUTES_ADOPTED')
    expect(adopted.adoptedOn).toBeTruthy()
  })

  it('refuses a cancelled meeting', async () => {
    const council = await meeting()
    rows.Meeting[0].status = 'CANCELLED'
    await expect(asTenant('tenant-alpha', () => recordMinutes(db, SESSION, {
      meetingId: council.id, minutes: 'Too short to matter at all, but still refused.', adopt: true,
    }))).rejects.toThrow(/cancelled meeting/)
  })
})

describe('actions', () => {
  async function meeting(): Promise<Row> {
    return (await asTenant('tenant-alpha', () => conveneMeeting(db, SESSION, COUNCIL))) as unknown as Row
  }

  it('assigns an action to a named owner', async () => {
    const council = await meeting()
    const action = await asTenant('tenant-alpha', () => assignAction(db, SESSION, {
      meetingId: council.id, title: 'Obtain quotations for four sets of nets', ownerId: 'p1', dueOn: new Date('2026-04-01'),
    }))
    expect(action).toMatchObject({ status: 'OPEN', ownerId: 'p1' })
  })

  it('refuses an owner from another tenant', async () => {
    const council = await meeting()
    await expect(asTenant('tenant-alpha', () => assignAction(db, SESSION, {
      meetingId: council.id, title: 'Obtain quotations for the nets programme', ownerId: 'p2',
    }))).rejects.toThrow(/Person not found/)
  })

  it('refuses to close without saying what was done', async () => {
    const council = await meeting()
    const action = (await asTenant('tenant-alpha', () => assignAction(db, SESSION, {
      meetingId: council.id, title: 'Obtain quotations for four sets of nets',
    }))) as unknown as Row
    await expect(asTenant('tenant-alpha', () => closeAction(db, SESSION, { actionId: action.id as string, status: 'DONE' })))
      .rejects.toThrow(/what was done/)
  })

  it('refuses to close the same action twice', async () => {
    const council = await meeting()
    const action = (await asTenant('tenant-alpha', () => assignAction(db, SESSION, {
      meetingId: council.id, title: 'Obtain quotations for four sets of nets',
    }))) as unknown as Row
    await asTenant('tenant-alpha', () => closeAction(db, SESSION, { actionId: action.id as string, status: 'DONE', closureNote: 'Four quotations received.' }))
    await expect(asTenant('tenant-alpha', () => closeAction(db, SESSION, { actionId: action.id as string, status: 'CANCELLED', closureNote: 'No longer needed.' })))
      .rejects.toThrow(/already closed/)
  })

  it('openActions returns only what remains unfinished', async () => {
    const council = await meeting()
    const closed = (await asTenant('tenant-alpha', () => assignAction(db, SESSION, { meetingId: council.id, title: 'A finished piece of work' }))) as unknown as Row
    await asTenant('tenant-alpha', () => assignAction(db, SESSION, { meetingId: council.id, title: 'Something still outstanding' }))
    await asTenant('tenant-alpha', () => closeAction(db, SESSION, { actionId: closed.id as string, status: 'DONE', closureNote: 'Done.' }))
    const open = await asTenant('tenant-alpha', () => openActions(db))
    expect(open).toHaveLength(1)
    expect(open[0]).toMatchObject({ title: 'Something still outstanding' })
  })
})

describe('agenda and attendance', () => {
  it('numbers agenda items in order', async () => {
    const council = (await asTenant('tenant-alpha', () => conveneMeeting(db, SESSION, COUNCIL))) as unknown as Row
    const first = await asTenant('tenant-alpha', () => addAgendaItem(db, SESSION, { meetingId: council.id, title: 'Confirmation of minutes' }))
    const second = await asTenant('tenant-alpha', () => addAgendaItem(db, SESSION, { meetingId: council.id, title: 'Matters arising' }))
    expect([first.position, second.position]).toEqual([1, 2])
  })

  it('carries a matter forward, linked to where it came from', async () => {
    const first = (await asTenant('tenant-alpha', () => conveneMeeting(db, SESSION, COUNCIL))) as unknown as Row
    const original = (await asTenant('tenant-alpha', () => addAgendaItem(db, SESSION, { meetingId: first.id, title: 'Nets for the district', purpose: 'FOR_DECISION' }))) as unknown as Row
    const second = (await asTenant('tenant-alpha', () => conveneMeeting(db, SESSION, { ...COUNCIL, title: 'Apex Council — April 2026' }))) as unknown as Row

    const carried = await asTenant('tenant-alpha', () => carryForward(db, SESSION, { meetingId: second.id, title: 'Nets for the district', carriedFromId: original.id as string }))
    expect(carried).toMatchObject({ purpose: 'FROM_PREVIOUS', carriedFromId: original.id })
  })

  it('records attendance and updates it rather than duplicating', async () => {
    const council = (await asTenant('tenant-alpha', () => conveneMeeting(db, SESSION, COUNCIL))) as unknown as Row
    await asTenant('tenant-alpha', () => recordAttendance(db, SESSION, { meetingId: council.id, personId: 'p1', conflictDeclared: 'Club affiliation' }))
    await asTenant('tenant-alpha', () => recordAttendance(db, SESSION, { meetingId: council.id, personId: 'p1', attendance: 'ABSENT' }))
    expect(rows.MeetingAttendance).toHaveLength(1)
    expect(rows.MeetingAttendance[0]).toMatchObject({ attendance: 'ABSENT', conflictDeclared: null })
  })
})

describe('isolation', () => {
  it('lists only the session tenant meetings', async () => {
    seed('Meeting', { id: 'foreign', tenantId: 'tenant-beta', kind: 'COMMITTEE', title: 'Elsewhere', status: 'SCHEDULED' })
    await asTenant('tenant-alpha', () => conveneMeeting(db, SESSION, COUNCIL))
    const visible = await asTenant('tenant-alpha', () => listMeetings(db))
    expect(visible).toHaveLength(1)
  })

  it('refuses to convene with no tenant scope', async () => {
    await expect(conveneMeeting(db, SESSION, COUNCIL)).rejects.toThrow(/tenant scope/)
  })
})