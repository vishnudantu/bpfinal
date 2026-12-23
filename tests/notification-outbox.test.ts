/**
 * The transactional outbox (lib/notification-outbox).
 *
 * Tested against the REAL tenant extension (lib/tenant-prisma). A recording client stacked inside
 * the isolation layer sees exactly what would be sent to the database, so what the outbox writes
 * — and what it refuses — is observed, not assumed.
 *
 * What is proved: the tenant comes from the scope and never from the message; a recipient's
 * address is never invented from an id; a recipient who cannot be reached is recorded as SKIPPED
 * with the reason; the outbox is refused outside a tenant scope and to the platform administrator.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { runWithTenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'

interface Query { model: string; operation: string; args: Record<string, unknown> }
const sent: Query[] = []

/** One recipient's record, as the outbox reads it. */
interface Recipient { id: string; email: string; mobileNumber: string | null; tenantId: string | null }
let recipients: Recipient[] = []
let sequence = 0

function recordingClient() {
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  const recorder = Prisma.defineExtension({
    name: 'recorder',
    query: {
      $allOperations({ model, operation, args }) {
        const name = String(model)
        const record = (args ?? {}) as Record<string, unknown>
        sent.push({ model: name, operation, args: record })
        if (name === 'User' && operation === 'findFirst') {
          // The isolation layer rewrites the lookup to `{ AND: [{ tenantId }, { ...caller's where }] }`.
          // The recorder answers inside that filter, so a user of another tenant is "not found",
          // exactly as the real database would answer.
          const conditions = conditionsOf((record.where ?? {}) as Record<string, unknown>)
          const tenantFilter = valueOf(conditions, 'tenantId')
          const id = valueOf(conditions, 'id')
          const found = recipients.find((user) => user.id === id && (!tenantFilter || user.tenantId === tenantFilter))
          return Promise.resolve(found ? { email: found.email, mobileNumber: found.mobileNumber } : null)
        }
        if (name === 'NotificationLog' && operation === 'create') {
          const data = (record as { data: Record<string, unknown> }).data
          sequence += 1
          return Promise.resolve({ id: `log-${sequence}`, ...data })
        }
        return Promise.resolve({ count: 0 })
      },
    },
  })
  return base.$extends(tenantIsolationExtension()).$extends(recorder)
}

/** Every condition object in a `where`: the caller's own, and each one ANDed in by the isolation layer. */
function conditionsOf(where: Record<string, unknown>): Array<Record<string, unknown>> {
  const own = Object.keys(where).filter((key) => key !== 'AND' && key !== 'OR' && key !== 'NOT').length ? [where] : []
  const anded = (where.AND as Array<Record<string, unknown>> | undefined) ?? []
  return [...own, ...anded]
}

/** The value of `field` across the conditions, or undefined when none sets it. */
function valueOf(conditions: Array<Record<string, unknown>>, field: string): string | undefined {
  for (const condition of conditions) {
    const value = condition[field]
    if (typeof value === 'string') return value
  }
  return undefined
}

const logs = () => sent.filter((query) => query.model === 'NotificationLog' && query.operation === 'create')
const dataOf = (query: Query) => query.args.data as Record<string, unknown>

const db = recordingClient() as unknown as Parameters<typeof import('@/lib/notification-outbox').queueNotification>[0]
import { queueNotification } from '@/lib/notification-outbox'

const MESSAGE = { userId: 'user-a', channel: 'EMAIL' as const, subject: 'Request approved', body: 'Your request was approved.' }

beforeEach(() => {
  sent.length = 0
  sequence = 0
  recipients = [
    { id: 'user-a', email: 'a@alpha.test', mobileNumber: '+10000000001', tenantId: 'tenant-alpha' },
    { id: 'user-b', email: 'b@alpha.test', mobileNumber: null, tenantId: 'tenant-alpha' },
    { id: 'user-elsewhere', email: 'x@beta.test', mobileNumber: '+10000000009', tenantId: 'tenant-beta' },
  ]
})

/** Runs `work` as a user of `tenantId`. */
const asTenant = <T>(tenantId: string, work: () => Promise<T>) => runWithTenantScope({ kind: 'tenant', tenantId }, async () => work())

describe('queueNotification: what it writes', () => {
  it('queues a pending row in the tenant of the current scope', async () => {
    const result = await asTenant('tenant-alpha', () => queueNotification(db, MESSAGE))
    expect(result.outcome).toBe('QUEUED')
    expect(logs()).toHaveLength(1)
    expect(dataOf(logs()[0])).toMatchObject({
      tenantId: 'tenant-alpha', recipientId: 'user-a', channel: 'EMAIL',
      subject: 'Request approved', body: 'Your request was approved.', status: 'PENDING',
    })
  })

  it('takes the tenant from the scope even when the message names another', async () => {
    // The message type has no tenant field; this proves one cannot be smuggled in at runtime.
    const smuggled = { ...MESSAGE, tenantId: 'tenant-beta' } as typeof MESSAGE
    await asTenant('tenant-alpha', () => queueNotification(db, smuggled))
    expect(dataOf(logs()[0]).tenantId).toBe('tenant-alpha')
  })

  it('never writes an address it constructed from the recipient id', async () => {
    await asTenant('tenant-alpha', () => queueNotification(db, MESSAGE))
    const written = JSON.stringify(logs())
    expect(written).not.toContain('@example.com')
    expect(written).not.toContain('user-a@')
    // The address is not stored on the row at all: delivery resolves it from the recipient record.
    expect(dataOf(logs()[0])).not.toHaveProperty('email')
  })

  it('stores the subject and body, and nothing else about the recipient', async () => {
    await asTenant('tenant-alpha', () => queueNotification(db, MESSAGE))
    const read = sent.find((query) => query.model === 'User')
    expect((read?.args as { select?: Record<string, unknown> }).select).toEqual({ email: true, mobileNumber: true })
    expect(JSON.stringify(read?.args)).not.toMatch(/passwordHash|fullName|employeeId/)
  })
})

describe('queueNotification: a recipient who cannot be reached', () => {
  it('records SKIPPED with the reason when the recipient has no address for the channel', async () => {
    const result = await asTenant('tenant-alpha', () => queueNotification(db, { ...MESSAGE, userId: 'user-b', channel: 'SMS' }))
    expect(result).toMatchObject({ outcome: 'UNDIRECTABLE', reason: 'The recipient has no mobile number on record' })
    expect(dataOf(logs()[0])).toMatchObject({ status: 'SKIPPED', errorMessage: 'The recipient has no mobile number on record' })
  })

  it('records SKIPPED when the recipient no longer exists', async () => {
    const result = await asTenant('tenant-alpha', () => queueNotification(db, { ...MESSAGE, userId: 'user-gone' }))
    expect(result).toMatchObject({ outcome: 'UNDIRECTABLE', reason: 'The recipient no longer exists' })
    expect(dataOf(logs()[0])).toMatchObject({ status: 'SKIPPED' })
  })

  it('cannot queue for a user of ANOTHER tenant: the lookup is confined, so it is recorded as skipped there', async () => {
    // The data layer confines the recipient lookup to the session tenant. A user of another tenant
    // is therefore not found, and the row — if one is written at all — belongs to the caller's.
    const result = await asTenant('tenant-alpha', () => queueNotification(db, { ...MESSAGE, userId: 'user-elsewhere' }))
    expect(result.outcome).toBe('UNDIRECTABLE')
    expect(dataOf(logs()[0]).tenantId).toBe('tenant-alpha')
    // It must be SKIPPED, never PENDING: a pending row is one a delivery worker would later try.
    expect(dataOf(logs()[0]).status).toBe('SKIPPED')
    expect(JSON.stringify(logs())).not.toContain('x@beta.test')
  })

  it('queues an in-app notification without an address, because none is needed', async () => {
    const result = await asTenant('tenant-alpha', () => queueNotification(db, { ...MESSAGE, userId: 'user-b', channel: 'IN_APP' }))
    expect(result.outcome).toBe('QUEUED')
    expect(dataOf(logs()[0])).toMatchObject({ status: 'PENDING', channel: 'IN_APP' })
  })
})

describe('queueNotification: who may queue', () => {
  it('is refused outside any tenant scope and writes nothing', async () => {
    await expect(runWithTenantScope({ kind: 'none' }, async () => queueNotification(db, MESSAGE))).rejects.toMatchObject({ status: 403 })
    expect(logs()).toEqual([])
  })

  it('is refused to the platform administrator, who belongs to no tenant, and writes nothing', async () => {
    await expect(runWithTenantScope({ kind: 'platform' }, async () => queueNotification(db, MESSAGE))).rejects.toMatchObject({ status: 403 })
    expect(logs()).toEqual([])
  })

  it('refuses BEFORE it looks anyone up: with no tenant scope, not even the recipient is read', async () => {
    // The module asks for the tenant first. If it instead read the recipient and only then failed
    // in the data layer, a user of any tenant could be probed for existence. Nothing is read.
    await runWithTenantScope({ kind: 'none' }, async () => queueNotification(db, MESSAGE).catch(() => undefined))
    expect(sent).toEqual([])
  })
})
