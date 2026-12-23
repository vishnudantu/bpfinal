/**
 * Squad review governance (lib/review), against the REAL tenant extension.
 * Same recording-client harness as the scorecard suite.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { runWithTenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import { raiseQuestion, respondToQuestion, closeQuestion, type ReviewTx } from '@/lib/review'

interface Query { model: string; operation: string; args: Record<string, unknown> }
const sent: Query[] = []
const rows: Record<string, Array<Record<string, unknown>>> = {
  ReviewQuestion: [], ReviewResponse: [], Squad: [], Person: [], User: [],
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
    if (row[key] !== where[key]) return false
  }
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
        if (operation === 'create') {
          const data = (record.data ?? {}) as Record<string, unknown>
          rows[name] = rows[name] ?? []
          const row = { id: `${name.toLowerCase()}-${rows[name].length + 1}`, isActive: true, ...data }
          rows[name].push(row)
          return Promise.resolve(row)
        }
        if (operation === 'update') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const data = (record.data ?? {}) as Record<string, unknown>
          const hit = (rows[name] ?? []).find((row) => tenantMatches(row, where) && scalarMatch(row, where))
          if (!hit) return Promise.resolve(null)
          Object.assign(hit, data)
          return Promise.resolve(hit)
        }
        return Promise.resolve({ count: 0 })
      },
    },
  })
  return base.$extends(tenantIsolationExtension()).$extends(recorder)
}

const db = recordingClient() as unknown as ReviewTx
const asTenant = <T>(tenantId: string, work: () => Promise<T>) => runWithTenantScope({ kind: 'tenant', tenantId }, async () => work())
const SESSION = { userId: 'actor-1' }

function seedSquad(id: string, tenantId: string) { rows.Squad.push({ id, tenantId }) }
function seedPerson(id: string, tenantId: string) { rows.Person.push({ id, fullName: `Player ${id}`, tenantId }) }

beforeEach(() => {
  sent.length = 0
  for (const k of Object.keys(rows)) rows[k] = []
})

describe('review questions', () => {
  it('raises a question routed to a squad and player, stamped to the tenant', async () => {
    seedSquad('s1', 'tenant-alpha')
    seedPerson('p1', 'tenant-alpha')
    seedPerson('p2', 'tenant-alpha')
    const q = await asTenant('tenant-alpha', () => raiseQuestion(db, SESSION, {
      squadId: 's1', personId: 'p1', alternativePersonId: 'p2',
      issue: 'Why was this player preferred over the higher-scoring alternative?',
    }))
    expect(q.tenantId).toBe('tenant-alpha')
    expect(created('ReviewQuestion')[0]).toMatchObject({ squadId: 's1', personId: 'p1', alternativePersonId: 'p2', status: 'OPEN', tenantId: 'tenant-alpha' })
  })

  it('refuses a question for a squad of another tenant (404)', async () => {
    seedSquad('s1', 'tenant-beta')
    seedPerson('p1', 'tenant-alpha')
    await expect(asTenant('tenant-alpha', () => raiseQuestion(db, SESSION, {
      squadId: 's1', personId: 'p1', issue: 'Cross-tenant question',
    }))).rejects.toMatchObject({ status: 404 })
    expect(created('ReviewQuestion')).toEqual([])
  })

  it('records a response and marks the question answered, without closing it', async () => {
    rows.ReviewQuestion.push({ id: 'q1', status: 'OPEN', tenantId: 'tenant-alpha' })
    const r = await asTenant('tenant-alpha', () => respondToQuestion(db, SESSION, { questionId: 'q1', disposition: 'ACCEPTED', answer: 'Confirmed.' }))
    expect(r.tenantId).toBe('tenant-alpha')
    expect(created('ReviewResponse')[0]).toMatchObject({ questionId: 'q1', disposition: 'ACCEPTED', tenantId: 'tenant-alpha' })
    expect(rows.ReviewQuestion.find((q) => q.id === 'q1')?.status).toBe('ANSWERED')
  })

  it('refuses to respond to a closed question (409)', async () => {
    rows.ReviewQuestion.push({ id: 'q1', status: 'CLOSED', tenantId: 'tenant-alpha' })
    await expect(asTenant('tenant-alpha', () => respondToQuestion(db, SESSION, { questionId: 'q1', disposition: 'REJECTED' })))
      .rejects.toMatchObject({ status: 409 })
  })

  it('closes a question, distinct from answering', async () => {
    rows.ReviewQuestion.push({ id: 'q1', status: 'ANSWERED', tenantId: 'tenant-alpha' })
    const closed = await asTenant('tenant-alpha', () => closeQuestion(db, SESSION, { questionId: 'q1' }))
    expect(closed.status).toBe('CLOSED')
  })
})
