/**
 * Platform onboarding: POST /api/platform/tenants.
 *
 * What is proved here, and how:
 *
 *  - AUTHORIZATION. The guards are exercised against the REAL request funnel (lib/api-server)
 *    and the REAL tenant extension (lib/tenant-prisma). A recording client stacked inside the
 *    isolation layer sees exactly what would be sent to the database, so "nothing was written"
 *    is an observation, not an assumption.
 *  - ATOMICITY. The recording client keeps its own small store and applies writes only when the
 *    transaction callback resolves. A failure part-way therefore leaves the store untouched,
 *    which is the property "rolls back" names.
 *  - HOST RESOLUTION. The slug the route writes is fed to the real `resolveTenantHost`, to show
 *    that a tenant it creates is the tenant a request to its address resolves to.
 *
 * The administrator password is a fixed synthetic string. No real credential is involved.
 */
import { Prisma, PrismaClient } from '@prisma/client'
import { NextRequest } from 'next/server'
import type { SessionPayload } from '@/lib/auth-server'
import { runInSessionScope } from '@/lib/tenant-context'
import { tenantIsolationExtension } from '@/lib/tenant-prisma'
import { resolveTenantHost, parseTrustedHosts, RESERVED_SUBDOMAINS } from '@/lib/tenant-host'
import { hashPassword } from '@/lib/auth-server'

interface Query { model: string; operation: string; args: Record<string, unknown> }

const sent: Query[] = []

// ---------------------------------------------------------------------------
// An in-memory store the recording client keeps, so conflicts and rollbacks are real.
// ---------------------------------------------------------------------------
interface StoredUser { id: string; email: string; fullName: string; passwordHash: string; tenantId: string | null; isActive: boolean; mfaEnabled: boolean; mobileNumber: string | null; employeeId: string | null; designation: string | null; department: string | null }
interface StoredTenant { id: string; name: string; slug: string; domain: string; isActive: boolean; branding: unknown }
interface StoredAssignment { id: string; userId: string; roleId: string; assignedBy: string | null; scope: string; matchId: string | null; isActive: boolean }
interface StoredAudit { entityType: string; entityId: string; action: string; tenantId: string | null; newValues: string | null; userId: string | null }

interface Store {
  tenants: StoredTenant[]
  users: StoredUser[]
  assignments: StoredAssignment[]
  audits: StoredAudit[]
  roles: Array<{ id: string; name: string; isActive: boolean }>
  /** When set, the named write throws, as a failed statement would. */
  failOn: 'user.create' | 'role.lookup' | 'roleAssignment.create' | 'audit.create' | null
  /** When set, the tenant conflict pre-read reports nothing found, as it would mid-race. */
  skipConflictRead: boolean
}

function freshStore(): Store {
  return {
    tenants: [], users: [], assignments: [], audits: [],
    roles: [{ id: 'role-match-admin', name: 'MATCH_ADMIN', isActive: true }, { id: 'role-super', name: 'SUPER_ADMIN', isActive: true }],
    failOn: null,
    skipConflictRead: false,
  }
}

let store: Store

/** The recording client: every operation is recorded, then applied to `store` at commit. */
function recordingClient() {
  const base = new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } })
  let sequence = 0
  const nextId = (prefix: string) => `${prefix}-${++sequence}`
  const recorder = Prisma.defineExtension({
    name: 'recorder',
    query: {
      $allOperations({ model, operation, args }) {
        const name = String(model)
        sent.push({ model: name, operation, args: (args ?? {}) as Record<string, unknown> })
        const failAt = store.failOn
        if (failAt && `${name.toLowerCase()}.${operation}` === failAt) return Promise.reject(new Error(`simulated failure: ${failAt}`))
        if (name === 'Tenant' && operation === 'findFirst') {
          if (store.skipConflictRead) return Promise.resolve(null)
          const where = ((args as Record<string, unknown>)?.where ?? {}) as { OR?: Array<Record<string, unknown>> }
          const match = store.tenants.find((tenant) => (where.OR ?? []).some((clause) =>
            (clause.slug !== undefined && tenant.slug === clause.slug)
            || (clause.domain !== undefined && tenant.domain === clause.domain)
            || (clause.name !== undefined && tenant.name === clause.name)))
          return Promise.resolve(match ?? null)
        }
        if (name === 'Tenant' && operation === 'create') {
          const data = (args as { data: Record<string, unknown> }).data
          const row: StoredTenant = { id: nextId('tenant'), name: String(data.name), slug: String(data.slug), domain: String(data.domain), isActive: data.isActive !== false, branding: data.branding }
          // The database's unique constraint, modelled: a duplicate key is refused.
          if (store.tenants.some((tenant) => tenant.slug === row.slug || tenant.domain === row.domain || tenant.name === row.name)) {
            return Promise.reject(new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: Prisma.prismaVersion.client }))
          }
          pending.tenants.push(row)
          return Promise.resolve({ id: row.id, slug: row.slug, name: row.name, domain: row.domain })
        }
        if (name === 'User' && operation === 'findUnique') {
          const where = ((args as Record<string, unknown>)?.where ?? {}) as { email?: string }
          const found = store.users.find((user) => user.email === where.email) ?? pending.users.find((user) => user.email === where.email)
          return Promise.resolve(found ? { id: found.id } : null)
        }
        if (name === 'User' && operation === 'create') {
          const data = (args as { data: Record<string, unknown> }).data
          const row: StoredUser = {
            id: nextId('user'), email: String(data.email), fullName: String(data.fullName), passwordHash: String(data.passwordHash),
            tenantId: (data.tenantId as string | null) ?? null, isActive: data.isActive !== false, mfaEnabled: data.mfaEnabled === true,
            mobileNumber: null, employeeId: null, designation: null, department: null,
          }
          if (store.users.some((user) => user.email === row.email) || pending.users.some((user) => user.email === row.email)) {
            return Promise.reject(new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: Prisma.prismaVersion.client }))
          }
          pending.users.push(row)
          const created = { id: row.id, email: row.email, fullName: row.fullName }
          // A nested create inside the user's roleAssignments is written as part of this statement.
          const nested = (data.roleAssignments as { create?: Record<string, unknown> } | undefined)?.create
          if (nested) {
            if (store.failOn === 'roleAssignment.create') return Promise.reject(new Error('simulated failure: roleAssignment.create'))
            pending.assignments.push({ id: nextId('assignment'), userId: row.id, roleId: String(nested.roleId), assignedBy: (nested.assignedBy as string | null) ?? null, scope: String(nested.scope), matchId: null, isActive: nested.isActive !== false })
          }
          return Promise.resolve(created)
        }
        if (name === 'Role' && operation === 'findFirst') {
          const where = ((args as Record<string, unknown>)?.where ?? {}) as { name?: string; isActive?: boolean }
          const found = store.roles.find((role) => role.name === where.name && role.isActive)
          return Promise.resolve(found ? { id: found.id } : null)
        }
        if (name === 'AuditEvent' && operation === 'create') {
          if (store.failOn === 'audit.create') return Promise.reject(new Error('simulated failure: audit.create'))
          const data = (args as { data: Record<string, unknown> }).data
          pending.audits.push({ entityType: String(data.entityType), entityId: String(data.entityId), action: String(data.action), tenantId: (data.tenantId as string | null) ?? null, newValues: (data.newValues as string | null) ?? null, userId: (data.userId as string | null) ?? null })
          return Promise.resolve({ id: nextId('audit') })
        }
        return Promise.resolve({ count: 0 })
      },
    },
  })
  return base.$extends(tenantIsolationExtension()).$extends(recorder)
}

/** Rows written inside the open transaction, applied to the store only when it commits. */
const pending = { tenants: [] as StoredTenant[], users: [] as StoredUser[], assignments: [] as StoredAssignment[], audits: [] as StoredAudit[] }

function commit() {
  store.tenants.push(...pending.tenants); store.users.push(...pending.users); store.assignments.push(...pending.assignments); store.audits.push(...pending.audits)
  discard()
}
function discard() {
  pending.tenants = []; pending.users = []; pending.assignments = []; pending.audits = []
}

const prismaMock = { $transaction: jest.fn(), $extends: undefined as unknown }
jest.mock('@/lib/prisma', () => ({ prisma: prismaMock }))
// Sessions are supplied directly; the handler then runs in the scope that belongs to the session,
// exactly as the real withSessionScope does.
jest.mock('@/lib/auth-server', () => {
  const getSession = jest.fn<Promise<SessionPayload | null>, []>()
  return {
    ...jest.requireActual('@/lib/auth-server'),
    getSession,
    withSessionScope: (fn: (session: SessionPayload | null) => Promise<unknown>) =>
      getSession().then((session: SessionPayload | null) => runInSessionScope(session, () => fn(session))),
  }
})

import { getSession } from '@/lib/auth-server'
import { POST as createTenant } from '@/app/api/platform/tenants/route'
import { isReservedTenantSlug, isValidTenantSlug } from '@/lib/platform-onboarding'

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
const ADMIN_HOST = 'app.behindplay.com'
const TRUSTED = 'behindplay.com,app.behindplay.com,www.behindplay.com,status.behindplay.com'
const ORIGINAL_ENV = { ...process.env }

/** The platform administrator: no tenant, the platform role. */
const PLATFORM: SessionPayload = {
  userId: 'root', email: 'root@platform.test', fullName: 'Platform Admin', roles: ['SUPER_ADMIN'],
  permissions: ['settings:read', 'settings:write', 'users:write'], tenantId: null, tenantBranding: null,
}
/** A tenant administrator, holding the permissions a tenant role may hold. */
const TENANT_ADMIN: SessionPayload = {
  userId: 'match-admin', email: 'admin@alpha.test', fullName: 'Alpha Match Admin', roles: ['MATCH_ADMIN'],
  permissions: ['settings:read', 'settings:write', 'users:write'], tenantId: 'tenant-alpha', tenantBranding: null,
}
/** No tenant, and not the platform role: nobody who may administer the platform. */
const NEITHER: SessionPayload = { ...PLATFORM, roles: ['AUDITOR'], permissions: [] }
/** A tenant user that also carries the platform role: a misconfiguration, treated as a tenant user. */
const BOTH: SessionPayload = { ...TENANT_ADMIN, roles: ['SUPER_ADMIN'] }

const PASSWORD = 'correct-horse-battery-staple'
const VALID = {
  organisationName: 'Example Sports Association',
  slug: 'example-sports',
  administratorFullName: 'Example Administrator',
  administratorEmail: 'admin@example.test',
  administratorPassword: PASSWORD,
}

/** A request as the funnel hands it to the route. The Host is that of the administration address unless said otherwise. */
function post(body: unknown = VALID, host = ADMIN_HOST): NextRequest {
  return new NextRequest(`http://${host}/api/platform/tenants`, { method: 'POST', body: JSON.stringify(body), headers: { host, 'content-type': 'application/json' } })
}

const writes = () => sent.filter((query) => ['create', 'createMany', 'update', 'updateMany', 'delete', 'deleteMany', 'upsert'].includes(query.operation))
const createdUsers = () => store.users.map((user) => ({ ...user }))

beforeEach(() => {
  sent.length = 0
  store = freshStore()
  discard()
  process.env.TRUSTED_HOSTS = TRUSTED
  process.env.PLATFORM_ADMIN_HOST = ADMIN_HOST
  jest.mocked(getSession).mockReset()
  const client = recordingClient() as unknown as { [key: string]: unknown }
  // The transaction commits when the callback resolves and ROLLS BACK when it throws: whatever
  // was written inside is discarded, exactly as the database would discard it.
  prismaMock.$transaction.mockImplementation(async (work: (tx: unknown) => Promise<unknown>) => {
    try {
      const result = await work(client)
      commit()
      return result
    } catch (error) {
      discard()
      throw error
    }
  })
  Object.assign(prismaMock, client)
})

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

// ===========================================================================
// AUTHORIZATION
// ===========================================================================
describe('POST /api/platform/tenants: who may create a tenant', () => {
  it('answers 401 to an unauthenticated request and writes nothing', async () => {
    jest.mocked(getSession).mockResolvedValue(null)
    const response = await createTenant(post())
    expect(response.status).toBe(401)
    expect(sent).toEqual([])
  })

  it.each([
    ['a tenant administrator', TENANT_ADMIN],
    ['a tenant user that also carries SUPER_ADMIN', BOTH],
    ['a tenantless user without the platform role', NEITHER],
  ] as const)('answers 403 to %s and writes nothing', async (_label, session) => {
    jest.mocked(getSession).mockResolvedValue(session)
    const response = await createTenant(post())
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ success: false })
    expect(sent).toEqual([])
  })
})

describe('POST /api/platform/tenants: the administration host', () => {
  it('creates the tenant when the platform administrator calls on the administration host', async () => {
    jest.mocked(getSession).mockResolvedValue(PLATFORM)
    const response = await createTenant(post())
    expect(response.status).toBe(201)
  })

  it.each([
    ['the marketing site', 'behindplay.com'],
    ['www', 'www.behindplay.com'],
    ['status', 'status.behindplay.com'],
    ['a tenant address', 'alpha.behindplay.com'],
    ['a host that is not trusted', 'evil.example.org'],
    ['a missing host', ''],
  ])('answers 403 to the platform administrator calling from %s, and writes nothing', async (_label, host) => {
    jest.mocked(getSession).mockResolvedValue(PLATFORM)
    const response = await createTenant(post(VALID, host))
    expect(response.status).toBe(403)
    expect(sent).toEqual([])
  })

  it('answers 403 when no administration host is configured at all', async () => {
    delete process.env.PLATFORM_ADMIN_HOST
    jest.mocked(getSession).mockResolvedValue(PLATFORM)
    const response = await createTenant(post())
    expect(response.status).toBe(403)
    expect(sent).toEqual([])
  })

  it('is refused on a forwarded header that claims the administration host while the request is elsewhere', async () => {
    jest.mocked(getSession).mockResolvedValue(PLATFORM)
    const request = new NextRequest('http://app.behindplay.com/api/platform/tenants', {
      method: 'POST', body: JSON.stringify(VALID), headers: { 'content-type': 'application/json' },
    })
    // NextRequest derives the URL from its constructor; the Host header is set independently.
    const forwarded = new NextRequest('http://alpha.behindplay.com/api/platform/tenants', {
      method: 'POST', body: JSON.stringify(VALID),
      headers: { host: 'alpha.behindplay.com', 'x-forwarded-host': 'app.behindplay.com', 'content-type': 'application/json' },
    })
    expect(forwarded.headers.get('host')).toBe('alpha.behindplay.com')
    expect(request.headers.get('host')).toBeNull()
    const response = await createTenant(forwarded)
    expect(response.status).toBe(403)
    expect(sent).toEqual([])
  })
})

// ===========================================================================
// VALIDATION
// ===========================================================================
describe('POST /api/platform/tenants: validation', () => {
  beforeEach(() => { jest.mocked(getSession).mockResolvedValue(PLATFORM) })

  it.each([
    ['an empty slug', { slug: '' }],
    ['an upper-case slug', { slug: 'Example-Sports' }],
    ['a slug that starts with a hyphen', { slug: '-example' }],
    ['a slug that ends with a hyphen', { slug: 'example-' }],
    ['a slug with a double hyphen', { slug: 'example--sports' }],
    ['a slug with a space', { slug: 'example sports' }],
    ['a slug with a dot', { slug: 'example.sports' }],
    ['a slug with an underscore', { slug: 'example_sports' }],
    ['a slug with a slash', { slug: 'example/sports' }],
    ['a slug in punycode notation', { slug: 'xn--example' }],
    ['a slug that is too long', { slug: 'a'.repeat(64) }],
    ['a missing organisation name', { organisationName: '' }],
    ['a one-character organisation name', { organisationName: 'A' }],
    ['an organisation name with a control character', { organisationName: 'Example\u0000Association' }],
    ['a missing administrator name', { administratorFullName: '' }],
    ['an administrator email without an @', { administratorEmail: 'admin.example.test' }],
    ['an administrator email that is not an address', { administratorEmail: 'admin@' }],
    ['a password of 15 characters', { administratorPassword: 'a'.repeat(15) }],
    ['a password that is empty', { administratorPassword: '' }],
    ['a logo that is not a same-origin path', { branding: { logoUrl: 'https://evil.test/logo.png' } }],
    ['a logo with a query string', { branding: { logoUrl: '/logo.png?x=1' } }],
    ['a colour that is not six hex digits', { branding: { primaryColor: 'red' } }],
    ['a colour with a stylesheet escape in it', { branding: { primaryColor: '#fff; background:url(x)' } }],
  ] as const)('answers 400 to %s and writes nothing', async (_label, override) => {
    const response = await createTenant(post({ ...VALID, ...override }))
    expect(response.status).toBe(400)
    expect(sent).toEqual([])
  })

  it('refuses a password of 15 characters but accepts one of 16, so the minimum is exactly 16', async () => {
    // Arrange: the boundary on both sides. A 15-character password is one below the minimum; a
    // 16-character one is the shortest that satisfies it. The two together pin the exact number,
    // which a single refusal could not: any smaller minimum would also refuse the empty string.
    const fifteen = post({ ...VALID, administratorPassword: 'a'.repeat(15) })
    const sixteen = post({ ...VALID, administratorPassword: 'a'.repeat(16) })

    // Act
    const refused = await createTenant(fifteen)

    // Assert: the shorter one is refused by validation and sends nothing to the database at all.
    expect(refused.status).toBe(400)
    expect(sent).toEqual([])

    // The shortest accepted password then passes, and creates the tenant.
    sent.length = 0
    const accepted = await createTenant(sixteen)
    expect(accepted.status).toBe(201)
    expect(store.tenants).toHaveLength(1)
  })

  it('refuses a password of 15 characters as a validation error naming the password field, before any query is sent', async () => {
    // Arrange
    const request = post({ ...VALID, administratorPassword: 'a'.repeat(15) })

    // Act
    const response = await createTenant(request)

    // Assert: it is the schema's length rule that refuses it, not a later layer. The refusal is
    // the validation envelope, its one detail is against the password field, and the message is
    // the length rule's own. Nothing reached the database: not even the conflict pre-read ran.
    expect(response.status).toBe(400)
    expect(sent).toEqual([])
    expect(await response.json()).toEqual({
      success: false,
      error: 'Invalid onboarding request',
      details: [{ field: 'administratorPassword', message: 'Password must be at least 16 characters' }],
    })
  })

  it.each([
    'app', 'www', 'api', 'admin', 'status', 'staging', 'alpha', 'beta', 'mail', 'static', 'login', 'platform', 'behindplay', 'auth',
  ])('answers 400 to the reserved slug "%s"', async (slug) => {
    const response = await createTenant(post({ ...VALID, slug }))
    expect(response.status).toBe(400)
    expect(sent).toEqual([])
  })

  it.each([
    // Reserved here and nowhere else: these are not the host resolver's list, so the ONLY thing
    // that refuses them is the schema's reserved-slug rule. A 400 therefore proves that rule ran.
    ['production', 'an environment'], ['sso', 'an authentication endpoint'], ['cpanel', 'a hosting panel'], ['docs', 'a documentation site'],
  ] as const)('refuses the slug "%s" by validation as reserved, before any query is sent', async (slug, _whatItNames) => {
    // Arrange
    const request = post({ ...VALID, slug })

    // Act
    const response = await createTenant(request)

    // Assert: the refusal is the validation envelope, its one detail is against the slug field
    // with the reserved rule's own message, and the database was never reached.
    expect(response.status).toBe(400)
    expect(sent).toEqual([])
    expect(await response.json()).toEqual({
      success: false,
      error: 'Invalid onboarding request',
      details: [{ field: 'slug', message: 'That address is reserved and cannot be used for a tenant' }],
    })
  })

  it('refuses every name the host resolver treats as the platform, so a tenant can never be unreachable', () => {
    for (const reserved of RESERVED_SUBDOMAINS) expect(isReservedTenantSlug(reserved)).toBe(true)
    expect(isValidTenantSlug('example-sports')).toBe(true)
    expect(isValidTenantSlug('a'.repeat(63))).toBe(true)
    expect(isValidTenantSlug('a'.repeat(64))).toBe(false)
  })

  it('refuses a key the request may not carry, rather than ignoring it', async () => {
    const attempts = [
      { roleId: 'role-super' }, { role: 'SUPER_ADMIN' }, { permissions: ['approvals:decide'] },
      { tenantId: 'tenant-alpha' }, { domain: 'behindplay.com' }, { host: 'app.behindplay.com' },
      { includeSampleData: true }, { sampleData: true }, { isActive: false },
    ]
    for (const extra of attempts) {
      sent.length = 0
      const response = await createTenant(post({ ...VALID, ...extra }))
      expect([400]).toContain(response.status)
      expect(sent).toEqual([])
    }
  })

  it('trims what it accepts, and normalises the email but never the address', async () => {
    const response = await createTenant(post({ ...VALID, slug: '  padded-slug  ', administratorEmail: '  Admin@Padded.test ', organisationName: '  Padded Association  ' }))
    expect(response.status).toBe(201)
    const tenant = store.tenants[0]
    // The slug is stored exactly as asked, bar surrounding whitespace: it is a hostname.
    expect(tenant.slug).toBe('padded-slug')
    expect(tenant.domain).toBe('padded-slug')
    expect(tenant.name).toBe('Padded Association')
    // An email address is case-insensitive, so it is stored once, in lower case.
    expect(store.users[0].email).toBe('admin@padded.test')
  })

  it('refuses an upper-case slug rather than silently changing the address asked for', async () => {
    const response = await createTenant(post({ ...VALID, slug: 'Example-Sports' }))
    expect(response.status).toBe(400)
    expect(sent).toEqual([])
  })

  it('answers 400 to a body that is not a JSON object', async () => {
    for (const body of ['[]', 'null', '"text"', '42']) {
      sent.length = 0
      const request = new NextRequest(`http://${ADMIN_HOST}/api/platform/tenants`, { method: 'POST', body, headers: { host: ADMIN_HOST } })
      const response = await createTenant(request)
      expect(response.status).toBe(400)
      expect(sent).toEqual([])
    }
  })

  it('answers 400 to a body that is not JSON at all', async () => {
    const request = new NextRequest(`http://${ADMIN_HOST}/api/platform/tenants`, { method: 'POST', body: '{not json', headers: { host: ADMIN_HOST } })
    expect((await createTenant(request)).status).toBe(400)
  })
})

// ===========================================================================
// CREATION
// ===========================================================================
describe('POST /api/platform/tenants: what it creates', () => {
  beforeEach(() => { jest.mocked(getSession).mockResolvedValue(PLATFORM) })

  it('creates an active tenant, its administrator and exactly one role assignment', async () => {
    const response = await createTenant(post())
    expect(response.status).toBe(201)
    expect(store.tenants).toHaveLength(1)
    expect(store.users).toHaveLength(1)
    expect(store.assignments).toHaveLength(1)
    expect(store.tenants[0]).toMatchObject({ slug: 'example-sports', domain: 'example-sports', name: 'Example Sports Association', isActive: true })
  })

  it('puts the administrator inside the new tenant, active, with no second factor enrolled', async () => {
    await createTenant(post())
    const user = store.users[0]
    expect(user.tenantId).toBe(store.tenants[0].id)
    expect(user.isActive).toBe(true)
    expect(user.mfaEnabled).toBe(false)
  })

  it('assigns only the tenant-administration role, granted by the platform administrator', async () => {
    await createTenant(post())
    const assignment = store.assignments[0]
    expect(store.roles.find((role) => role.id === assignment.roleId)?.name).toBe('MATCH_ADMIN')
    expect(store.assignments.filter((item) => store.roles.find((role) => role.id === item.roleId)?.name === 'SUPER_ADMIN')).toHaveLength(0)
    expect(assignment).toMatchObject({ userId: store.users[0].id, assignedBy: 'root', scope: 'GLOBAL', matchId: null, isActive: true })
  })

  it('invents no profile details for the administrator', async () => {
    await createTenant(post())
    expect(store.users[0]).toMatchObject({ mobileNumber: null, employeeId: null, designation: null, department: null })
  })

  it('stores a hash of the password, never the password', async () => {
    await createTenant(post())
    const stored = JSON.stringify(createdUsers())
    expect(stored).not.toContain(PASSWORD)
    expect(store.users[0].passwordHash).toMatch(/^\$2[aby]\$/)
    expect(await require('@/lib/auth-server').verifyPassword(PASSWORD, store.users[0].passwordHash)).toBe(true)
  })

  it('never returns the password, a hash, or a session', async () => {
    const response = await createTenant(post())
    const text = JSON.stringify(await response.json())
    expect(text).not.toContain(PASSWORD)
    expect(text).not.toMatch(/password|passwordHash|\$2[aby]\$/)
    expect(response.headers.get('set-cookie')).toBeNull()
  })

  it('writes no operational record of any kind', async () => {
    await createTenant(post())
    const models = new Set(writes().map((query) => query.model))
    expect([...models].sort()).toEqual(['AuditEvent', 'Tenant', 'User'])
  })

  it('records an audit event against the new tenant, holding no password', async () => {
    await createTenant(post())
    expect(store.audits).toHaveLength(1)
    expect(store.audits[0]).toMatchObject({ entityType: 'TENANT', entityId: store.tenants[0].id, action: 'CREATE', tenantId: store.tenants[0].id, userId: 'root' })
    expect(store.audits[0].newValues).not.toContain(PASSWORD)
  })

  it('does not report the new address as live', async () => {
    const body = await (await createTenant(post())).json()
    expect(body.hostProvisioned).toBe(false)
  })

  it('applies optional branding when given, and the platform colours when it is not', async () => {
    await createTenant(post({ ...VALID, branding: { primaryColor: '#123456', secondaryColor: '#654321', logoUrl: '/logos/example.png' } }))
    expect(store.tenants[0].branding).toMatchObject({ primaryColor: '#123456', secondaryColor: '#654321', logo: '/logos/example.png' })
    sent.length = 0
    await createTenant(post({ ...VALID, slug: 'second-tenant', organisationName: 'Second Association', administratorEmail: 'second@example.test' }))
    expect(store.tenants).toHaveLength(2)
    expect(store.tenants[1].branding).toMatchObject({ primaryColor: '#101021', secondaryColor: '#00AEED', logo: null })
  })

  it('leaves an existing tenant and an existing account untouched', async () => {
    await createTenant(post())
    const before = JSON.stringify({ tenants: store.tenants, users: createdUsers(), assignments: store.assignments })
    sent.length = 0
    const response = await createTenant(post({ ...VALID, administratorEmail: 'someone-else@example.test' }))
    expect(response.status).toBe(409)
    expect(JSON.stringify({ tenants: store.tenants, users: createdUsers(), assignments: store.assignments })).toBe(before)
  })
})

describe('POST /api/platform/tenants: conflicts', () => {
  beforeEach(() => { jest.mocked(getSession).mockResolvedValue(PLATFORM) })

  it('answers 409 for a slug that is already in use', async () => {
    await createTenant(post())
    sent.length = 0
    const response = await createTenant(post({ ...VALID, administratorEmail: 'other@example.test' }))
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ success: false, details: expect.arrayContaining([expect.objectContaining({ field: 'slug' })]) })
    expect(writes()).toEqual([])
  })

  it('answers 409 for an organisation name that is already in use', async () => {
    await createTenant(post())
    sent.length = 0
    const response = await createTenant(post({ ...VALID, slug: 'another-address', administratorEmail: 'other@example.test' }))
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ details: expect.arrayContaining([expect.objectContaining({ field: 'organisationName' })]) })
    expect(writes()).toEqual([])
  })

  it('answers 409 for an administrator email that already belongs to any account', async () => {
    store.users.push({ id: 'existing', email: 'taken@example.test', fullName: 'Someone', passwordHash: 'x', tenantId: 'tenant-alpha', isActive: true, mfaEnabled: false, mobileNumber: null, employeeId: null, designation: null, department: null })
    const response = await createTenant(post({ ...VALID, administratorEmail: 'TAKEN@example.test' }))
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ details: expect.arrayContaining([expect.objectContaining({ field: 'administratorEmail' })]) })
    expect(writes()).toEqual([])
  })

  it('is still refused, with nothing half-made, when the pre-read finds nothing and only the database constraint catches it', async () => {
    await createTenant(post())
    // The pre-read is answered "not found" for this one request, as it would be for two requests
    // that pass the check at the same moment. The store's unique constraint is then what refuses it.
    store.skipConflictRead = true
    sent.length = 0
    const response = await createTenant(post({ ...VALID, administratorEmail: 'other@example.test' }))
    expect(response.status).toBe(500)
    expect(store.tenants).toHaveLength(1)
    expect(store.users).toHaveLength(1)
    expect(pending.tenants).toHaveLength(0)
  })
})

// ===========================================================================
// ROLLBACK
// ===========================================================================
describe('POST /api/platform/tenants: rollback', () => {
  beforeEach(() => { jest.mocked(getSession).mockResolvedValue(PLATFORM) })

  it.each([
    ['the administrator', 'user.create', ['tenants']],
    ['the role assignment', 'roleAssignment.create', ['tenants', 'users']],
    ['the audit event', 'audit.create', ['tenants', 'users', 'assignments']],
  ] as const)('creates nothing when %s cannot be written', async (_label, failOn, alreadyWritten) => {
    store.failOn = failOn
    const response = await createTenant(post())
    expect(response.status).toBe(500)
    // Whatever had been written before the failure is rolled back with it.
    for (const table of ['tenants', 'users', 'assignments', 'audits'] as const) expect(store[table]).toHaveLength(0)
    expect(alreadyWritten.length).toBeGreaterThan(0)
    expect(pending.tenants).toHaveLength(0)
  })

  it('creates nothing when the tenant-administration role does not exist', async () => {
    store.roles = [{ id: 'role-super', name: 'SUPER_ADMIN', isActive: true }]
    const response = await createTenant(post())
    expect(response.status).toBe(500)
    expect(store.tenants).toHaveLength(0)
    expect(store.users).toHaveLength(0)
  })

  it('never falls back to a broader role when the tenant-administration role is missing', async () => {
    store.roles = [{ id: 'role-super', name: 'SUPER_ADMIN', isActive: true }]
    await createTenant(post())
    const assignmentWrites = writes().filter((query) => query.model === 'RoleAssignment')
    expect(assignmentWrites).toHaveLength(0)
  })

  it('creates nothing when the tenant-administration role is inactive', async () => {
    store.roles = [{ id: 'role-match-admin', name: 'MATCH_ADMIN', isActive: false }]
    const response = await createTenant(post())
    expect(response.status).toBe(500)
    expect(store.tenants).toHaveLength(0)
  })
})

// ===========================================================================
// HOST RESOLUTION
// ===========================================================================
describe('a tenant created by onboarding is the tenant its address resolves to', () => {
  const config = { hosts: parseTrustedHosts(TRUSTED) }

  it('resolves the address of a newly created tenant to that tenant', async () => {
    jest.mocked(getSession).mockResolvedValue(PLATFORM)
    await createTenant(post())
    const tenant = store.tenants[0]
    const resolved = resolveTenantHost(`${tenant.slug}.behindplay.com`, config)
    expect(resolved).toEqual({ kind: 'tenant', hostname: 'example-sports.behindplay.com', subdomain: 'example-sports', platformDomain: 'behindplay.com' })
    // The label host resolution returns is the key `auth-server` looks the tenant up by.
    expect(resolved.kind === 'tenant' && resolved.subdomain).toBe(tenant.slug)
  })

  it('resolves no tenant for the administration address, and so keeps the platform and a tenant apart', () => {
    expect(resolveTenantHost(ADMIN_HOST, config)).toMatchObject({ kind: 'platform' })
  })

  it('never resolves a reserved name to a tenant, which is why such a slug is refused at creation', async () => {
    for (const reserved of RESERVED_SUBDOMAINS) {
      expect(resolveTenantHost(`${reserved}.behindplay.com`, config)).toMatchObject({ kind: 'platform' })
    }
    jest.mocked(getSession).mockResolvedValue(PLATFORM)
    const response = await createTenant(post({ ...VALID, slug: 'app' }))
    expect(response.status).toBe(400)
  })
})
