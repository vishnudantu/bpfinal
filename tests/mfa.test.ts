import { NextRequest } from 'next/server'
import { createHash, createHmac } from 'node:crypto'
import type { SessionPayload } from '../src/lib/auth-core'
import { runInSessionScope } from '../src/lib/tenant-context'

const prismaMock = {
  user: { findUnique: jest.fn(), update: jest.fn() },
  sessionToken: { create: jest.fn() },
  $transaction: jest.fn(),
}

const cookieStore = {
  get: jest.fn(),
  set: jest.fn(),
  delete: jest.fn(),
}

jest.mock('../src/lib/prisma', () => ({ prisma: prismaMock }))
jest.mock('next/headers', () => ({ cookies: jest.fn(async () => cookieStore) }))
// The route reads the session through withSessionScope; sessions are supplied directly here.
// jest.mock factories are hoisted above every const, so the mocks are created inside the
// factory and the named references below point at those same objects.
jest.mock('../src/lib/auth-server', () => ({
  ...jest.requireActual('../src/lib/auth-server'),
  // Faithful to the real one: the handler runs in the tenant scope that belongs to the session
  // it resolved, not merely with the session object handed to it.
  withSessionScope: async (fn: (session: SessionPayload | null) => Promise<unknown>) => {
    const session = await getSessionMockRef.current()
    return runInSessionScope(session, () => fn(session))
  },
  createSession: jest.fn<Promise<string>, [unknown]>(),
}))

import * as authServer from '../src/lib/auth-server'
import { POST as mfaPost, GET as mfaGet } from '../src/app/api/auth/mfa/route'
import { createMfaChallenge, MFA_CHALLENGE_COOKIE } from '../src/lib/mfa-challenge'

const getSessionMockRef: { current: () => Promise<SessionPayload | null> } = { current: async () => null }
const mockedAuth = authServer as unknown as {
  withSessionScope: (fn: (session: SessionPayload | null) => Promise<unknown>) => Promise<unknown>
  createSession: jest.Mock<Promise<string>, [unknown]>
}
const getSessionMock = jest.fn<Promise<SessionPayload | null>, []>()
getSessionMockRef.current = () => getSessionMock()
const createSessionMock = mockedAuth.createSession

// A known base32 secret and the RFC 6238 code it produces for "now".
const SECRET = 'JBSWY3DPEHPK3PXP'
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function decodeBase32(input: string): Buffer {
  let bits = 0
  let value = 0
  const bytes: number[] = []
  for (const character of input.replace(/=+$/, '')) {
    value = (value << 5) | BASE32.indexOf(character)
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes.push((value >>> bits) & 0xff)
    }
  }
  return Buffer.from(bytes)
}

function totp(secret: string, offsetSteps = 0): string {
  let counter = Math.floor(Date.now() / 1000 / 30) + offsetSteps
  const buffer = Buffer.alloc(8)
  for (let index = 7; index >= 0; index -= 1) {
    buffer[index] = counter & 0xff
    counter = Math.floor(counter / 256)
  }
  const hmac = createHmac('sha1', decodeBase32(secret)).update(buffer).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const binary = ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) | ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff)
  return String(binary % 1000000).padStart(6, '0')
}

const operator: SessionPayload = {
  userId: 'user-1', email: 'operator@example.test', fullName: 'Test Operator',
  roles: ['OPERATOR'], permissions: ['account:mfa'], tenantId: 'tenant-1', tenantBranding: null,
}
const mfaAdmin: SessionPayload = {
  userId: 'admin-1', email: 'admin@example.test', fullName: 'Admin',
  roles: ['SUPER_ADMIN'], permissions: ['account:mfa', 'users:mfa_admin'], tenantId: null, tenantBranding: null,
}
const noMfaPermission: SessionPayload = { ...operator, permissions: [] }

function req(body?: object, query?: string, cookie?: string): NextRequest {
  return new NextRequest(`http://localhost/api/auth/mfa${query ?? ''}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie: `${MFA_CHALLENGE_COOKIE}=${cookie}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
}

const mfaUser = { id: 'user-1', email: 'operator@example.test', isActive: true, mfaEnabled: true }

beforeEach(() => {
  jest.clearAllMocks()
  cookieStore.get.mockReturnValue(undefined)
  getSessionMock.mockResolvedValue(null)
  createSessionMock.mockResolvedValue('session-token')
  prismaMock.user.update.mockResolvedValue({} as never)
  // MFA state lookups return the operator's factor; the managed-account lookup (selecting only
  // id and tenantId) returns the account's stored tenant, keyed by the id that was asked for.
  prismaMock.user.findUnique.mockImplementation(async ({ where, select }: { where: { id: string }; select?: Record<string, unknown> }) => {
    if (select && 'tenantId' in select && !('mfaSecret' in select)) {
      return where.id === 'user-2' ? { id: 'user-2', tenantId: 'tenant-1' } : null
    }
    return { ...mfaUser, mfaSecret: SECRET, mfaRecoveryCodes: [] } as never
  })
})

describe('second factor of sign-in', () => {
  it('completes sign-in with a valid code and consumes the challenge', async () => {
    cookieStore.get.mockReturnValue({ value: createMfaChallenge('user-1') })

    const response = await mfaPost(req({ path: 'verify', code: totp(SECRET) }))

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    // The session is for the account named by the challenge, and is created exactly once.
    expect(createSessionMock).toHaveBeenCalledTimes(1)
    expect(createSessionMock.mock.calls[0][0]).toMatchObject({ userId: 'user-1' })
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'user-1' } }))
    expect(cookieStore.delete).toHaveBeenCalledWith(MFA_CHALLENGE_COOKIE)
  })

  it('rejects a wrong code and creates no session', async () => {
    cookieStore.get.mockReturnValue({ value: createMfaChallenge('user-1') })

    const response = await mfaPost(req({ path: 'verify', code: '000000' }))

    expect(response.status).toBe(401)
    await expect(response.json()).resolves.toEqual({ success: false, error: 'Invalid verification code' })
    expect(createSessionMock).not.toHaveBeenCalled()
  })

  it('is single-use: a challenge cannot be redeemed twice', async () => {
    const challenge = createMfaChallenge('user-1')
    cookieStore.get.mockReturnValue({ value: challenge })
    expect((await mfaPost(req({ path: 'verify', code: totp(SECRET) }))).status).toBe(200)

    cookieStore.get.mockReturnValue({ value: challenge })
    prismaMock.user.findUnique.mockClear()
    const replay = await mfaPost(req({ path: 'verify', code: totp(SECRET) }))

    expect(replay.status).toBe(401)
    expect(createSessionMock).toHaveBeenCalledTimes(1)
    // No account lookup happens for an unknown challenge, so there is nothing to probe.
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled()
  })

  it('expires after five minutes', async () => {
    const challenge = createMfaChallenge('user-1', Date.now())
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 5 * 60 * 1000 + 1000)

    cookieStore.get.mockReturnValue({ value: challenge })
    const response = await mfaPost(req({ path: 'verify', code: totp(SECRET) }))

    expect(response.status).toBe(401)
    expect(createSessionMock).not.toHaveBeenCalled()
    jest.restoreAllMocks()
  })

  it('ignores a client-supplied userId: the account comes from the challenge', async () => {
    // No challenge was issued, so no code is checked against any account.
    prismaMock.user.findUnique.mockClear()

    const response = await mfaPost(req({ path: 'verify', userId: 'victim', code: totp(SECRET) }))

    expect(response.status).toBe(401)
    await expect(response.json()).resolves.toMatchObject({ error: expect.stringContaining('expired') })
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled()
    expect(createSessionMock).not.toHaveBeenCalled()
  })

  it.each([
    ['switched MFA off', { mfaEnabled: false }],
    ['been deactivated', { isActive: false }],
  ])('refuses a challenge whose account has %s', async (_case, override) => {
    prismaMock.user.findUnique.mockResolvedValue({ ...mfaUser, mfaSecret: SECRET, mfaRecoveryCodes: [], ...override } as never)
    cookieStore.get.mockReturnValue({ value: createMfaChallenge('user-1') })

    const response = await mfaPost(req({ path: 'verify', code: totp(SECRET) }))

    expect(response.status).toBe(401)
    expect(createSessionMock).not.toHaveBeenCalled()
  })

  it('does not let a signed-in user redeem a challenge to switch accounts', async () => {
    getSessionMock.mockResolvedValue({ ...operator, userId: 'someone-else' })
    cookieStore.get.mockReturnValue({ value: createMfaChallenge('user-1') })

    const response = await mfaPost(req({ path: 'verify', code: totp(SECRET) }))

    // The challenge names user-1; the session that results belongs to that account, not the caller's.
    expect(response.status).toBe(200)
    expect(createSessionMock.mock.calls[0][0]).toMatchObject({ userId: 'user-1' })
  })

  it('keeps only a hash of the challenge id in memory', async () => {
    const challenge = createMfaChallenge('user-1')
    const store = (globalThis as unknown as { __mfaChallenges?: Map<string, unknown> }).__mfaChallenges

    expect(store?.has(challenge)).toBe(false)
    expect(store?.has(createHash('sha256').update(challenge).digest('hex'))).toBe(true)
  })
})

describe('MFA management', () => {
  it('requires authentication', async () => {
    const response = await mfaPost(req({ path: 'enroll' }))
    expect(response.status).toBe(401)
    expect((await mfaGet(req(undefined, '?path=is-enabled'))).status).toBe(401)
  })

  it('requires the account:mfa permission', async () => {
    getSessionMock.mockResolvedValue(noMfaPermission)
    expect((await mfaPost(req({ path: 'enroll' }))).status).toBe(403)
  })

  it('enrolls the signed-in user without needing a userId in the request', async () => {
    getSessionMock.mockResolvedValue(operator)

    const response = await mfaPost(req({ path: 'enroll' }))

    expect(response.status).toBe(200)
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'user-1' } }))
    await expect(response.json()).resolves.toMatchObject({ success: true, data: { secret: expect.any(String) } })
  })

  it('enables MFA only with a valid code', async () => {
    getSessionMock.mockResolvedValue(operator)

    expect((await mfaPost(req({ path: 'enable', code: '000000' }))).status).toBe(401)
    expect(prismaMock.user.update).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ mfaEnabled: true }) }))

    // Enabling starts from an enrolled-but-not-yet-enabled account; the service refuses
    // to "enable" one that is already on.
    prismaMock.user.findUnique.mockResolvedValue({ ...mfaUser, mfaEnabled: false, mfaSecret: SECRET, mfaRecoveryCodes: [] } as never)
    expect((await mfaPost(req({ path: 'enable', code: totp(SECRET) }))).status).toBe(200)
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ mfaEnabled: true }) }))
  })

  it('refuses to disable MFA without a current code, even for an administrator', async () => {
    getSessionMock.mockResolvedValue(mfaAdmin)

    const response = await mfaPost(req({ path: 'disable' }))

    expect(response.status).toBe(400)
    expect(prismaMock.user.update).not.toHaveBeenCalled()
  })

  it('refuses to disable MFA with a wrong code', async () => {
    getSessionMock.mockResolvedValue(operator)

    const response = await mfaPost(req({ path: 'disable', code: '000000' }))

    expect(response.status).toBe(401)
    expect(prismaMock.user.update).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ mfaEnabled: false }) }))
  })

  it('disables MFA with a valid code', async () => {
    getSessionMock.mockResolvedValue(operator)

    const response = await mfaPost(req({ path: 'disable', code: totp(SECRET) }))

    expect(response.status).toBe(200)
    expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'user-1' }, data: expect.objectContaining({ mfaEnabled: false }) }))
  })

  it('lets an MFA administrator act on another account, and refuses a plain user', async () => {
    getSessionMock.mockResolvedValue(mfaAdmin)
    expect((await mfaGet(req(undefined, '?path=is-enabled&userId=user-2'))).status).toBe(200)

    getSessionMock.mockResolvedValue(operator)
    expect((await mfaGet(req(undefined, '?path=is-enabled&userId=user-2'))).status).toBe(403)
  })

  it('keeps a tenant MFA administrator inside its own tenant', async () => {
    const tenantAdmin: SessionPayload = { ...operator, userId: 'admin-t1', roles: ['MATCH_ADMIN'], permissions: ['account:mfa', 'users:mfa_admin'], tenantId: 'tenant-1' }
    // user-2 belongs to tenant-1 (see the managed-account lookup in beforeEach): allowed.
    getSessionMock.mockResolvedValue(tenantAdmin)
    expect((await mfaGet(req(undefined, '?path=is-enabled&userId=user-2'))).status).toBe(200)

    // An account of another tenant: "not found", never a hint that it exists.
    prismaMock.user.findUnique.mockImplementation(async () => ({ id: 'user-9', tenantId: 'tenant-2' }) as never)
    getSessionMock.mockResolvedValue({ ...tenantAdmin, tenantId: 'tenant-1' })
    const response = await mfaGet(req(undefined, '?path=is-enabled&userId=user-9'))
    expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('answers "not found" when the managed account does not exist', async () => {
    getSessionMock.mockResolvedValue(mfaAdmin)
    prismaMock.user.findUnique.mockImplementation(async () => null)
    expect((await mfaGet(req(undefined, '?path=is-enabled&userId=nobody'))).status).toBe(404)
  })

  it('rejects an unknown operation and never caches a response', async () => {
    getSessionMock.mockResolvedValue(operator)

    const response = await mfaPost(req({ path: 'something-else' }))

    expect(response.status).toBe(400)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })
})
