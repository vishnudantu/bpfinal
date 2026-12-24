/**
 * eFile module (lib/efile), against the REAL tenant extension.
 * Same recording-client harness as the officials/scorecard/review suites.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { runWithTenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import {
  createEFile, addEFileNote, moveEFile, decideEFile, listEFiles, type EFileTx,
} from '@/lib/efile'

interface Query { model: string; operation: string; args: Record<string, unknown> }
const sent: Query[] = []
const rows: Record<string, Array<Record<string, unknown>>> = {
  EFile: [], EFileNote: [], EFileMovement: [], User: [],
}

function created(model: string): Array<Record<string, unknown>> {
  return sent.filter((q) => q.model === model && q.operation === 'create').map((q) => (q.args.data as Record<string, unknown>) ?? {})
}
function conditionsOf(where: Record<string, unknown>): Array<Record<string, unknown>> {
  const own = Object.keys(where).filter((k) => k !== 'AND' && k !== 'OR' && k !== 'NOT').length ? [where] : []
  return [...own, ...(where.AND as Array<Record<string, unknown>> | undefined ?? [])]
}
function valueOf(conds: Array<Record<string, unknown>>, field: string): unknown {
  for (const c of conds) if (c[field] !== undefined) return c[field]
  return undefined
}
function tenantMatches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  const t = valueOf(conditionsOf(where), 'tenantId')
  return t === undefined || row.tenantId === t
}
function scalarMatch(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  for (const key of Object.keys(where)) {
    if (key === 'AND' || key === 'OR' || key === 'NOT') continue
    const expected = where[key]
    if (expected !== null && typeof expected === 'object' && !Array.isArray(expected) && !(expected instanceof Date)) {
      const op = expected as Record<string, unknown>
      if ('lt' in op && !(row[key] as number < (op.lt as number))) return false
      if ('lte' in op && !(row[key] as number <= (op.lte as number))) return false
      if ('gt' in op && !(row[key] as number > (op.gt as number))) return false
      if ('gte' in op && !(row[key] as number >= (op.gte as number))) return false
      continue
    }
    if (row[key] !== expected) return false
  }
  const or = where.OR as Array<Record<string, unknown>> | undefined
  if (or && !or.some((b) => scalarMatch(row, b))) return false
  const and = where.AND as Array<Record<string, unknown>> | undefined
  if (and) return and.every((b) => scalarMatch(row, b))
  return true
}

function recordingClient() {
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  const recorder = Prisma.defineExtension({
    name: 'recorder',
    query: {
      $allOperations({ model, operation, args }) {
        const name = String(model)
        const record = (args ?? {}) as Record<string, unknown>
        sent.push({ model: name, operation, args: record })
        if (operation === 'findFirst') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const hit = (rows[name] ?? []).find((row) => tenantMatches(row, where) && scalarMatch(row, where))
          return Promise.resolve(hit ? { ...hit } : null)
        }
        if (operation === 'findMany') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const select = (record.select ?? {}) as Record<string, boolean>
          const hits = (rows[name] ?? []).filter((row) => tenantMatches(row, where) && scalarMatch(row, where))
          return Promise.resolve(hits.map((row) => Object.keys(select).length ? Object.keys(select).reduce<Record<string, unknown>>((acc, k) => { acc[k] = row[k]; return acc }, {}) : { ...row }))
        }
        if (operation === 'count') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const hits = (rows[name] ?? []).filter((row) => tenantMatches(row, where) && scalarMatch(row, where))
          return Promise.resolve(hits.length)
        }
        if (operation === 'create') {
          const data = (record.data ?? {}) as Record<string, unknown>
          rows[name] = rows[name] ?? []
          const row = { id: `${name.toLowerCase()}-${rows[name].length + 1}`, ...data }
          rows[name].push(row)
          return Promise.resolve(row)
        }
        if (operation === 'update') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const data = (record.data ?? {}) as Record<string, unknown>
          const hit = (rows[name] ?? []).find((row) => scalarMatch(row, where))
          if (!hit) return Promise.resolve(null)
          Object.assign(hit, data)
          return Promise.resolve({ ...hit })
        }
        return Promise.resolve({ count: 0 })
      },
    },
  })
  return base.$extends(tenantIsolationExtension()).$extends(recorder)
}

const db = recordingClient() as unknown as EFileTx
const asTenant = <T>(tenantId: string, work: () => Promise<T>) => runWithTenantScope({ kind: 'tenant', tenantId }, async () => work())
const SESSION = { userId: 'actor-1' }

function seedUser(id: string, tenantId: string) { rows.User.push({ id, fullName: `User ${id}`, tenantId }) }

beforeEach(() => {
  sent.length = 0
  for (const k of Object.keys(rows)) rows[k] = []
})

describe('eFile module', () => {
  it('creates an eFile with a sequential number, stamped to the tenant', async () => {
    const efile = await asTenant('tenant-alpha', () => createEFile(db, SESSION, {
      subject: 'Grant application for U19 coaching camp',
      category: 'GRANT',
      priority: 'HIGH',
      classification: 'INTERNAL',
    }))
    expect(efile.tenantId).toBe('tenant-alpha')
    expect(efile.number).toMatch(/^EF\/\d{4}\/0001$/)
    expect(created('EFile')[0]).toMatchObject({
      subject: 'Grant application for U19 coaching camp',
      category: 'GRANT',
      priority: 'HIGH',
      status: 'OPEN',
      tenantId: 'tenant-alpha',
    })
  })

  it('refuses an eFile with a missing subject (400)', async () => {
    await expect(asTenant('tenant-alpha', () => createEFile(db, SESSION, {
      subject: '',
      category: 'GENERAL',
    }))).rejects.toThrow()
  })

  it('adds a numbered note to an eFile', async () => {
    rows.EFile.push({ id: 'ef1', tenantId: 'tenant-alpha' })
    seedUser('u1', 'tenant-alpha')
    const note = await asTenant('tenant-alpha', () => addEFileNote(db, SESSION, {
      efileId: 'ef1',
      noteType: 'NOTE',
      content: 'Received grant application from district association.',
    }))
    expect(note.tenantId).toBe('tenant-alpha')
    expect(note.number).toBe('NOTE/1')
    expect(created('EFileNote')[0]).toMatchObject({
      efileId: 'ef1',
      number: 'NOTE/1',
      noteType: 'NOTE',
      authorId: 'actor-1',
      tenantId: 'tenant-alpha',
    })
  })

  it('moves an eFile to a new desk, recording the movement', async () => {
    rows.EFile.push({ id: 'ef1', currentDesk: 'SECRETARY', custodianId: 'u1', tenantId: 'tenant-alpha' })
    seedUser('u1', 'tenant-alpha')
    seedUser('u2', 'tenant-alpha')
    const result = await asTenant('tenant-alpha', () => moveEFile(db, SESSION, {
      efileId: 'ef1',
      toDesk: 'SELECTION COMMITTEE',
      toCustodianId: 'u2',
      reason: 'Grant application requires committee review.',
      statusChange: 'PENDING',
    }))
    expect(result.efile.currentDesk).toBe('SELECTION COMMITTEE')
    expect(result.efile.status).toBe('PENDING')
    expect(created('EFileMovement')[0]).toMatchObject({
      efileId: 'ef1',
      fromDesk: 'SECRETARY',
      toDesk: 'SELECTION COMMITTEE',
      movedById: 'actor-1',
      tenantId: 'tenant-alpha',
    })
  })

  it('records a decision on an eFile', async () => {
    rows.EFile.push({ id: 'ef1', tenantId: 'tenant-alpha' })
    const efile = await asTenant('tenant-alpha', () => decideEFile(db, SESSION, {
      efileId: 'ef1',
      decision: 'Grant approved for U19 coaching camp.',
      status: 'DECIDED',
    }))
    expect(efile.decision).toBe('Grant approved for U19 coaching camp.')
    expect(efile.status).toBe('DECIDED')
    expect(efile.decidedOn).toBeTruthy()
  })

  it('lists eFiles for a tenant', async () => {
    rows.EFile.push(
      { id: 'ef1', number: 'EF/2026/0001', subject: 'Grant A', category: 'GRANT', status: 'OPEN', tenantId: 'tenant-alpha' },
      { id: 'ef2', number: 'EF/2026/0002', subject: 'Appointment B', category: 'APPOINTMENT', status: 'CLOSED', tenantId: 'tenant-alpha' },
      { id: 'ef3', number: 'EF/2026/0001', subject: 'Grant C', category: 'GRANT', status: 'OPEN', tenantId: 'tenant-beta' },
    )
    const efiles = await asTenant('tenant-alpha', () => listEFiles(db))
    expect(efiles).toHaveLength(2)
    expect(efiles.every((e: { tenantId: string }) => e.tenantId === 'tenant-alpha')).toBe(true)
  })

  it('filters eFiles by status', async () => {
    rows.EFile.push(
      { id: 'ef1', number: 'EF/2026/0001', status: 'OPEN', tenantId: 'tenant-alpha' },
      { id: 'ef2', number: 'EF/2026/0002', status: 'CLOSED', tenantId: 'tenant-alpha' },
    )
    const efiles = await asTenant('tenant-alpha', () => listEFiles(db, { status: 'OPEN' }))
    expect(efiles).toHaveLength(1)
    expect(efiles[0].status).toBe('OPEN')
  })
})
