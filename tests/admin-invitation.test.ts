/**
 * Administrator invitations (lib/admin-invitation), against the REAL tenant extension.
 * Proves: only a token hash is stored (never the token); resend invalidates the prior token;
 * single-use; expiry; revoke; and that acceptance requires the token.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { runWithTenantScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import {
  hashInvitationToken,
  generateInvitationToken,
  invitationIsRedeemable,
  issueInvitation,
  redeemInvitation,
  revokeInvitation,
  type InvitationTx,
} from '@/lib/admin-invitation'

interface Query { model: string; operation: string; args: Record<string, unknown> }
const sent: Query[] = []
const rows: Record<string, Array<Record<string, unknown>>> = { AdminInvitation: [], Tenant: [], User: [] }

function recordingClient() {
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  const recorder = Prisma.defineExtension({
    name: 'recorder',
    query: {
      $allOperations({ model, operation, args }) {
        const name = String(model)
        const record = (args ?? {}) as Record<string, unknown>
        sent.push({ model: name, operation, args: record })
        if (operation === 'findUnique') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const hit = (rows[name] ?? []).find((row) => Object.entries(where).every(([k, v]) => row[k] === v))
          return Promise.resolve(hit ? { ...hit } : null)
        }
        if (operation === 'findFirst') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const hit = (rows[name] ?? []).find((row) => Object.entries(where).every(([k, v]) => row[k] === v))
          return Promise.resolve(hit ? { ...hit } : null)
        }
        if (operation === 'create') {
          const data = (record.data ?? {}) as Record<string, unknown>
          rows[name] = rows[name] ?? []
          const row = { id: `${name.toLowerCase()}-${rows[name].length + 1}`, ...data }
          rows[name].push(row)
          return Promise.resolve(row)
        }
        if (operation === 'updateMany') {
          const where = (record.where ?? {}) as Record<string, unknown>
          const data = (record.data ?? {}) as Record<string, unknown>
          let count = 0
          for (const row of rows[name] ?? []) {
            if (Object.entries(where).every(([k, v]) => {
              if (k === 'status' && typeof v === 'object') return (v as { in: string[] }).in.includes(row[k] as string)
              return row[k] === v
            })) { Object.assign(row, data); count++ }
          }
          return Promise.resolve({ count })
        }
        return Promise.resolve({ count: 0 })
      },
    },
  })
  return base.$extends(tenantIsolationExtension()).$extends(recorder)
}

const db = recordingClient() as unknown as InvitationTx
const asPlatform = <T>(work: () => Promise<T>) => runWithTenantScope({ kind: 'platform' }, () => work())
const SESSION = { userId: 'platform-admin' }

beforeEach(() => {
  sent.length = 0
  for (const k of Object.keys(rows)) rows[k] = []
})

describe('issueInvitation', () => {
  it('stores only the token hash, never the raw token', async () => {
    rows.Tenant.push({ id: 'tenant-1' })
    const result = await asPlatform(() => issueInvitation(db, SESSION, { tenantId: 'tenant-1', email: 'admin@x.test', fullName: 'Admin' }))
    const created = (rows.AdminInvitation[0] ?? {}) as Record<string, unknown>
    expect(created.tokenHash).toBe(hashInvitationToken(result.invitation.token))
    expect(JSON.stringify(created)).not.toContain(result.invitation.token)
    // The token itself must not be persisted anywhere.
    expect(JSON.stringify(sent)).not.toContain(result.invitation.token)
  })

  it('refuses to invite an email that already belongs to a user', async () => {
    rows.Tenant.push({ id: 'tenant-1' })
    rows.User.push({ id: 'u1', email: 'admin@x.test' })
    await expect(asPlatform(() => issueInvitation(db, SESSION, { tenantId: 'tenant-1', email: 'admin@x.test', fullName: 'Admin' })))
      .rejects.toMatchObject({ status: 409 })
  })

  it('invalidates a prior open invitation on resend', async () => {
    rows.Tenant.push({ id: 'tenant-1' })
    await asPlatform(() => issueInvitation(db, SESSION, { tenantId: 'tenant-1', email: 'admin@x.test', fullName: 'Admin' }))
    await asPlatform(() => issueInvitation(db, SESSION, { tenantId: 'tenant-1', email: 'admin@x.test', fullName: 'Admin' }))
    const open = rows.AdminInvitation.filter((i) => i.status !== 'REVOKED')
    const revoked = rows.AdminInvitation.filter((i) => i.status === 'REVOKED')
    expect(open).toHaveLength(1)
    expect(revoked).toHaveLength(1)
  })
})

describe('redeemInvitation', () => {
  function seedInvitation(overrides: Record<string, unknown> = {}) {
    const token = 'raw-token'
    rows.AdminInvitation.push({
      id: 'inv-1', tenantId: 'tenant-1', email: 'admin@x.test', fullName: 'Admin',
      status: 'PENDING', expiresAt: new Date(Date.now() + 3600_000), acceptedAt: null,
      tokenHash: hashInvitationToken(token), ...overrides,
    })
    return token
  }

  it('redeems a valid token', async () => {
    const token = seedInvitation()
    const inv = await asPlatform(() => redeemInvitation(db, token))
    expect(inv).toMatchObject({ tenantId: 'tenant-1', email: 'admin@x.test' })
  })

  it('refuses an unknown token', async () => {
    await expect(asPlatform(() => redeemInvitation(db, 'wrong-token'))).rejects.toMatchObject({ status: 400 })
  })

  it('refuses an expired token', async () => {
    const token = seedInvitation({ expiresAt: new Date(Date.now() - 1000) })
    await expect(asPlatform(() => redeemInvitation(db, token))).rejects.toMatchObject({ status: 410 })
  })

  it('refuses an already-accepted token', async () => {
    const token = seedInvitation({ status: 'ACCEPTED', acceptedAt: new Date() })
    await expect(asPlatform(() => redeemInvitation(db, token))).rejects.toMatchObject({ status: 409 })
  })

  it('refuses a revoked token', async () => {
    const token = seedInvitation({ status: 'REVOKED' })
    await expect(asPlatform(() => redeemInvitation(db, token))).rejects.toMatchObject({ status: 410 })
  })
})

describe('invitationIsRedeemable and revoke', () => {
  it('a PENDING invitation within its window is redeemable', () => {
    expect(invitationIsRedeemable('PENDING', new Date(Date.now() + 1000))).toBe(true)
    expect(invitationIsRedeemable('PENDING', new Date(Date.now() - 1000))).toBe(false)
    expect(invitationIsRedeemable('SENT', new Date(Date.now() + 1000))).toBe(true)
    expect(invitationIsRedeemable('ACCEPTED', new Date(Date.now() + 1000))).toBe(false)
  })

  it('revoke marks an open invitation REVOKED', async () => {
    rows.AdminInvitation.push({ id: 'inv-1', status: 'PENDING' })
    const done = await asPlatform(() => revokeInvitation(db, 'inv-1'))
    expect(done).toBe(true)
    expect(rows.AdminInvitation[0].status).toBe('REVOKED')
  })
})

describe('generateInvitationToken', () => {
  it('produces distinct tokens with a stable 64-char hash', () => {
    const a = generateInvitationToken()
    const b = generateInvitationToken()
    expect(a.token).not.toBe(b.token)
    expect(hashInvitationToken(a.token)).toHaveLength(64)
    expect(a.tokenHash).toBe(hashInvitationToken(a.token))
  })
})
