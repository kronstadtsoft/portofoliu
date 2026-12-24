import {
  ACCOUNT_SUSPENDED_CODE,
  FRONT_DOOR_HEADER,
  OTHER_MEMBER_CODE,
  REAUTH_REQUIRED_CODE,
  REGISTRATION_FULL_CODE,
} from '@portfolio/shared'
import type { Access, PayloadRequest } from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { changePassword } from '../src/auth/changePassword'
import { deleteMembership } from '../src/auth/deleteMembership'
import { oauthLogin } from '../src/auth/oauthLogin'
import { Users } from '../src/collections/Users'

const FRONT_DOOR = 'test-front-door-secret-social-login'

interface FakeUserRow {
  id: number
  email: string
  name?: string | null
  role: 'owner' | 'agent' | 'member'
  status: 'active' | 'suspended'
  plan: 'free' | 'plus'
  _verified: boolean
  hasPassword: boolean
  hash: string
  createdAt: string
  sessions?: { id: string; createdAt: string; expiresAt: string }[]
}

interface FakeIdentityRow {
  id: string
  _parent_id: number
  provider: string
  subject: string
  email: string | null
  revocation_token: string | null
}

function makeHarness(initialUsers: FakeUserRow[] = [], initialIdentities: FakeIdentityRow[] = []) {
  const users = [...initialUsers]
  const identities = [...initialIdentities]
  const sessions: { userId: number; sid: string }[] = []
  let nextId = Math.max(0, ...users.map((u) => u.id)) + 1

  const prepare = (sql: string) => {
    let bound: unknown[] = []
    const stmt = {
      bind: (...values: unknown[]) => {
        bound = values
        return stmt
      },
      first: () => {
        if (sql.includes('SELECT _parent_id FROM users_identities')) {
          const [provider, subject] = bound
          const match = identities.find((r) => r.provider === provider && r.subject === subject)
          return Promise.resolve(match ? { _parent_id: match._parent_id } : null)
        }
        if (sql.includes('SELECT id FROM users_identities')) {
          const [parentId, provider, subject] = bound
          const match = identities.find(
            (r) => r._parent_id === parentId && r.provider === provider && r.subject === subject,
          )
          return Promise.resolve(match ? { id: match.id } : null)
        }
        return Promise.resolve(null)
      },
      all: () => {
        if (sql.includes('SELECT revocation_token FROM users_identities')) {
          const [parentId] = bound
          return Promise.resolve({
            results: identities
              .filter(
                (r) =>
                  r._parent_id === parentId &&
                  r.provider === 'apple' &&
                  r.revocation_token !== null &&
                  r.revocation_token !== '',
              )
              .map((r) => ({ revocation_token: r.revocation_token })),
          })
        }
        if (sql.includes('SELECT provider, email FROM users_identities')) {
          const [parentId] = bound
          return Promise.resolve({
            results: identities
              .filter((r) => r._parent_id === parentId)
              .map((r) => ({ provider: r.provider, email: r.email })),
          })
        }
        return Promise.resolve({ results: [] })
      },
      _sql: () => sql,
      _bound: () => bound,
    }
    return stmt
  }

  const client = {
    prepare,
    batch: async (stmts: ReturnType<typeof prepare>[]) =>
      stmts.map((stmt) => {
        const sql = stmt._sql()
        const vals = stmt._bound()
        if (sql.includes('INSERT INTO users_sessions')) {
          const [userId, sid] = vals
          sessions.push({ userId: Number(userId), sid: String(sid) })
          return { meta: { changes: 1 } }
        }
        if (sql.includes('INSERT INTO users_identities')) {
          const [parentId, id, provider, subject, email, revocationToken] = vals
          identities.push({
            id: String(id),
            _parent_id: Number(parentId),
            provider: String(provider),
            subject: String(subject),
            email: typeof email === 'string' ? email : null,
            revocation_token: typeof revocationToken === 'string' ? revocationToken : null,
          })
          return { meta: { changes: 1 } }
        }
        if (sql.includes('UPDATE users_identities')) {
          const [email, revocationToken, id] = vals
          const row = identities.find((r) => r.id === id)
          if (row) {
            if (typeof email === 'string') {
              row.email = email
            }
            if (typeof revocationToken === 'string') {
              row.revocation_token = revocationToken
            }
          }
          return { meta: { changes: row ? 1 : 0 } }
        }
        return { meta: { changes: 0 } }
      }),
  }

  const makeReq = (
    body: unknown,
    options: { frontDoor?: boolean; user?: unknown } = {},
  ): PayloadRequest => {
    const text = JSON.stringify(body)
    const headers = new Headers({ 'Content-Type': 'application/json' })
    if (options.frontDoor !== false) {
      headers.set(FRONT_DOOR_HEADER, FRONT_DOOR)
    }
    const req = {
      body: text,
      context: {},
      headers,
      method: 'POST',
      text: () => Promise.resolve(text),
      user: options.user ?? null,
    } as unknown as PayloadRequest

    req.payload = {
      secret: 'unit-test-payload-secret-32-chars!!',
      collections: { users: { config: Users } },
      logger: { error: () => undefined },
      count: () =>
        Promise.resolve({
          totalDocs: users.filter(
            (u) => u.role === 'member' && u.status === 'active' && u._verified,
          ).length,
        }),
      create: (args: { data: Partial<FakeUserRow> }) => {
        const created: FakeUserRow = {
          id: nextId++,
          email: String(args.data.email ?? ''),
          name: args.data.name ?? null,
          role: args.data.role ?? 'member',
          status: args.data.status ?? 'active',
          plan: args.data.plan ?? 'free',
          _verified: args.data._verified === true,
          hasPassword: args.data.hasPassword !== false,
          hash: 'pbkdf2-sha256-100k-v1:generated-hash',
          createdAt: new Date().toISOString(),
        }
        users.push(created)
        return Promise.resolve(created)
      },
      update: (args: { id: number; data: Partial<FakeUserRow> }) => {
        const row = users.find((u) => u.id === args.id)
        if (!row) {
          return Promise.reject(new Error('not found'))
        }
        Object.assign(row, args.data)
        return Promise.resolve(row)
      },
      delete: async (args: { id: number }) => {
        const deleteAccess = Users.access?.delete as Access | undefined
        const allowed: unknown = deleteAccess
          ? await deleteAccess({ req } as Parameters<Access>[0])
          : false
        if (allowed === false) {
          throw new Error('forbidden')
        }
        const idx = users.findIndex((u) => u.id === args.id)
        if (idx >= 0) {
          users.splice(idx, 1)
        }
        return {}
      },
      db: {
        client,
        findOne: ({ where }: { where: Record<string, { equals: unknown } | undefined> }) => {
          const idWhere = where['id']
          if (idWhere) {
            return Promise.resolve(users.find((u) => u.id === idWhere.equals) ?? null)
          }
          const emailWhere = where['email']
          if (emailWhere) {
            return Promise.resolve(users.find((u) => u.email === emailWhere.equals) ?? null)
          }
          return Promise.resolve(null)
        },
        deleteMany: () => Promise.resolve(undefined),
        updateOne: () => Promise.resolve(null),
      },
    } as unknown as PayloadRequest['payload']
    return req
  }

  return { users, identities, sessions, makeReq }
}

beforeEach(() => {
  vi.stubEnv('SIGNUP_SECRET', FRONT_DOOR)
  vi.stubEnv('MEMBER_CAP', '10')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('POST /api/users/oauth-login', () => {
  it('lets a member signing in again be nobody but themselves, and creates nobody', async () => {
    const { identities, makeReq, sessions, users } = makeHarness()
    const signIn = async (subject: string, member?: number) =>
      (await oauthLogin.handler(
        makeReq({
          provider: 'google',
          subject,
          email: `${subject}@kronstadtsoft.ro`,
          emailVerified: true,
          member,
        }),
      )) as Response
    await signIn('mine')
    const [me] = users
    const other = await signIn('someone-else', me?.id)

    expect(other.status).toBe(403)
    expect(JSON.stringify(await other.json())).toContain(OTHER_MEMBER_CODE)
    expect([users.length, identities.length, sessions.length]).toEqual([1, 1, 1])
    expect((await signIn('mine', me?.id)).status).toBe(200)
  })

  it('refuses requests without the front-door header', async () => {
    const { makeReq } = makeHarness()
    const res = (await oauthLogin.handler(
      makeReq(
        {
          provider: 'google',
          subject: 'g-1',
          email: 'alice@kronstadtsoft.ro',
          emailVerified: true,
        },
        { frontDoor: false },
      ),
    )) as Response
    expect(res.status).toBe(403)
  })

  it('creates a verified passwordless member, links the identity, and mints a Payload JWT', async () => {
    const h = makeHarness()
    const res = (await oauthLogin.handler(
      h.makeReq({
        provider: 'apple',
        subject: 'apple-sub-001',
        email: 'relay123@privaterelay.appleid.com',
        emailVerified: true,
        name: 'Alex A.',
        revocationToken: 'sealed-apple-rt',
      }),
    )) as Response

    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      token: string
      exp: number
      user: { email: string; hasPassword: boolean; identities: { provider: string }[] }
    }
    expect(body.token.split('.')).toHaveLength(3)
    expect(body.exp).toBeGreaterThan(0)
    expect(body.user.email).toBe('relay123@privaterelay.appleid.com')
    expect(body.user.hasPassword).toBe(false)
    expect(body.user.identities).toEqual([
      { provider: 'apple', email: 'relay123@privaterelay.appleid.com' },
    ])
    expect(h.sessions).toHaveLength(1)

    // Repeat Apple login omits email — still resolves via (provider, subject)
    const repeat = (await oauthLogin.handler(
      h.makeReq({
        provider: 'apple',
        subject: 'apple-sub-001',
        email: '',
        emailVerified: false,
      }),
    )) as Response
    expect(repeat.status).toBe(200)
    expect(h.users).toHaveLength(1)
  })

  it('auto-links when both provider email and existing Portofoliu account are verified', async () => {
    const h = makeHarness([
      {
        id: 7,
        email: 'member@kronstadtsoft.ro',
        name: 'Member',
        role: 'member',
        status: 'active',
        plan: 'free',
        _verified: true,
        hasPassword: true,
        hash: 'pbkdf2-sha256-100k-v1:existing',
        createdAt: new Date().toISOString(),
      },
    ])

    // Unverified provider email must NOT link
    const unverifiedRes = (await oauthLogin.handler(
      h.makeReq({
        provider: 'google',
        subject: 'g-unverified',
        email: 'member@kronstadtsoft.ro',
        emailVerified: false,
      }),
    )) as Response
    expect(unverifiedRes.status).toBe(400)

    // Verified provider email auto-links cleanly while keeping hasPassword: true
    const linkedRes = (await oauthLogin.handler(
      h.makeReq({
        provider: 'google',
        subject: 'g-777',
        email: 'member@kronstadtsoft.ro',
        emailVerified: true,
      }),
    )) as Response
    expect(linkedRes.status).toBe(200)
    const body = (await linkedRes.json()) as { user: { id: number; hasPassword: boolean } }
    expect(body.user.id).toBe(7)
    expect(body.user.hasPassword).toBe(true)
    expect(h.identities).toHaveLength(1)
  })

  it('refuses suspended memberships and respects MEMBER_CAP on new signups', async () => {
    const h = makeHarness([
      {
        id: 3,
        email: 'suspended@kronstadtsoft.ro',
        role: 'member',
        status: 'suspended',
        plan: 'free',
        _verified: true,
        hasPassword: false,
        hash: 'h',
        createdAt: new Date().toISOString(),
      },
    ])
    const suspendedRes = (await oauthLogin.handler(
      h.makeReq({
        provider: 'google',
        subject: 'g-sus',
        email: 'suspended@kronstadtsoft.ro',
        emailVerified: true,
      }),
    )) as Response
    expect(suspendedRes.status).toBe(403)
    expect(
      ((await suspendedRes.json()) as { errors: { data?: { code?: string } }[] }).errors[0]?.data
        ?.code,
    ).toBe(ACCOUNT_SUSPENDED_CODE)

    vi.stubEnv('MEMBER_CAP', '0')
    const fullRes = (await oauthLogin.handler(
      h.makeReq({
        provider: 'google',
        subject: 'g-new',
        email: 'newbie@kronstadtsoft.ro',
        emailVerified: true,
      }),
    )) as Response
    expect(fullRes.status).toBe(409)
    expect(
      ((await fullRes.json()) as { errors: { data?: { code?: string } }[] }).errors[0]?.data?.code,
    ).toBe(REGISTRATION_FULL_CODE)
  })
})

describe('passwordless social member security (set password & delete membership)', () => {
  it('requires fresh social sign-in to set a first password and flips hasPassword to true', async () => {
    const now = Date.now()
    const staleUser = {
      id: 9,
      email: 'social@kronstadtsoft.ro',
      role: 'member' as const,
      status: 'active' as const,
      plan: 'free' as const,
      _verified: true,
      hasPassword: false,
      hash: 'h',
      createdAt: new Date(now - 3_600_000).toISOString(),
      collection: 'users',
      _sid: 'sid-old',
      sessions: [
        {
          id: 'sid-old',
          createdAt: new Date(now - 10 * 60_000).toISOString(),
          expiresAt: new Date(now + 3_600_000).toISOString(),
        },
      ],
    }
    const h = makeHarness([staleUser])

    const staleRes = (await changePassword.handler(
      h.makeReq(
        { newPassword: 'a quiet harbour ledger 2026', disconnect: false },
        { user: staleUser },
      ),
    )) as Response
    expect(staleRes.status).toBe(400)
    expect(((await staleRes.json()) as { code?: string }).code).toBe(REAUTH_REQUIRED_CODE)

    const freshUser = {
      ...staleUser,
      _sid: 'sid-fresh',
      sessions: [
        {
          id: 'sid-fresh',
          createdAt: new Date(now - 30_000).toISOString(),
          expiresAt: new Date(now + 3_600_000).toISOString(),
        },
      ],
    }
    const okRes = (await changePassword.handler(
      h.makeReq(
        { newPassword: 'a quiet harbour ledger 2026', disconnect: false },
        { user: freshUser },
      ),
    )) as Response
    expect(okRes.status).toBe(200)
    expect(h.users[0]?.hasPassword).toBe(true)
  })

  const appleMember = () => {
    const now = Date.now()
    const socialUser = {
      id: 12,
      email: 'appleuser@privaterelay.appleid.com',
      role: 'member' as const,
      status: 'active' as const,
      plan: 'free' as const,
      _verified: true,
      hasPassword: false,
      hash: 'h',
      createdAt: new Date(now - 3_600_000).toISOString(),
      collection: 'users',
      _sid: 'sid-stale',
      sessions: [
        {
          id: 'sid-stale',
          createdAt: new Date(now - 20 * 60_000).toISOString(),
          expiresAt: new Date(now + 3_600_000).toISOString(),
        },
      ],
    }
    const h = makeHarness(
      [socialUser],
      [
        {
          id: 'id-1',
          _parent_id: 12,
          provider: 'apple',
          subject: 'apple-sub-12',
          email: socialUser.email,
          revocation_token: 'sealed-rt-12',
        },
        {
          id: 'id-2',
          _parent_id: 99,
          provider: 'apple',
          subject: 'apple-sub-stranger',
          email: 'stranger@privaterelay.appleid.com',
          revocation_token: 'sealed-rt-99',
        },
      ],
    )

    const remove = async (
      subject: string | null,
      options: Parameters<typeof h.makeReq>[1] = {},
    ): Promise<Response> =>
      (await deleteMembership.handler(
        h.makeReq(subject === null ? {} : { socialReauth: { provider: 'apple', subject } }, {
          user: socialUser,
          ...options,
        }),
      )) as Response

    return { h, remove, socialUser }
  }

  it("refuses to delete on another member's Apple identity, even through the front door", async () => {
    const { h, remove } = appleMember()
    const response = await remove('apple-sub-stranger')

    expect(response.status).toBe(400)
    expect(((await response.json()) as { code?: string }).code).toBe(REAUTH_REQUIRED_CODE)
    expect(h.users).toHaveLength(1)
  })

  it('hands the sealed Apple revocation tokens to the web app when it deletes', async () => {
    const { h, remove } = appleMember()
    const response = await remove('apple-sub-12')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, appleRevocationTokens: ['sealed-rt-12'] })
    expect(h.users).toHaveLength(0)
  })

  it('takes the word of no other caller about an Apple identity', async () => {
    const { h, remove } = appleMember()
    const response = await remove('apple-sub-12', { frontDoor: false })

    expect(response.status).toBe(400)
    expect(h.users).toHaveLength(1)
  })

  it('names no revocation token to a caller outside the front door', async () => {
    const { h, remove, socialUser } = appleMember()
    const [session] = socialUser.sessions
    const justSignedIn = {
      ...socialUser,
      sessions: [{ ...session, createdAt: new Date(Date.now() - 30_000).toISOString() }],
    }
    const response = await remove(null, { frontDoor: false, user: justSignedIn })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    expect(h.users).toHaveLength(0)
  })
})
