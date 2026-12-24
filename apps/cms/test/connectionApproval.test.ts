import {
  type GrantErasureRpc,
  MCP_FRONT_DOOR_HEADER,
  openSessionApproval,
  REAUTH_REQUIRED_CODE,
} from '@portfolio/shared'
import type { PayloadRequest } from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const counted = new Map<string, number>()

const PER_MINUTE = 5

const keyRevocations: [string, number][] = []

const mcp: GrantErasureRpc = {
  revokeUserGrants: () => Promise.resolve(0),
  revokeKeyGrants: (userId: string, keyId: number) => {
    keyRevocations.push([userId, keyId])
    return Promise.resolve(1)
  },
}

const env = {
  MCP: mcp,
  PASSWORD_CHECK_LIMITER: {
    limit: ({ key }: { key: string }) => {
      const seen = (counted.get(key) ?? 0) + 1
      counted.set(key, seen)
      return Promise.resolve({ success: seen <= PER_MINUTE })
    },
  },
}

vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: () => ({ env }) }))

const { approvalNeeds, approve, endConnectionOfKey, retire, SIGN_IN_ENDED } = await import(
  '../src/auth/mcpGrant'
)
const { mint } = await import('../src/auth/mintKey')
const { INVALID_CURRENT_PASSWORD_CODE, TOO_MANY_PASSWORD_CHECKS_MESSAGE } = await import(
  '../src/auth/currentPassword'
)
const { approvalFor, attempt, BOB, BOB_JOINED, errorOf, FRONT_DOOR, GRANT_PUBLIC_KEY, sealedFor } =
  await import('./fakes/grantRequest')
const { HELD_PASSWORD, STORED_PASSWORD } = await import('./fakes/password')

const PAYLOAD_SECRET = 'the-secret-payload-derives-its-keys-from'

const SID = 'sid-this-browser'

const MINUTE = 60_000

const HOUR = 60 * MINUTE

const TXN = 'txn-abc'

interface Staging {
  readonly body?: unknown
  readonly signedInAgo?: number
  readonly method?: 'GET' | 'POST'
  readonly sid?: string
  readonly search?: string
  readonly heldClients?: readonly string[]
  readonly hasPassword?: boolean
}

const staged = (
  endpoint: { handler: (req: PayloadRequest) => unknown },
  {
    body = {},
    signedInAgo = MINUTE,
    method = 'POST',
    sid = SID,
    search = '',
    heldClients = [],
    hasPassword = true,
  }: Staging,
) => {
  const lookups: unknown[] = []
  const searched: unknown[] = []
  const created: unknown[] = []
  const text = JSON.stringify(body)
  const now = Date.now()
  const req = {
    body: text,
    context: {},
    headers: new Headers({ 'Content-Type': 'application/json' }),
    method,
    payload: {
      db: {
        findOne: (args: unknown) => {
          lookups.push(args)
          return Promise.resolve({ id: BOB, ...STORED_PASSWORD })
        },
      },
      create: ({ data }: { data: object }) => {
        created.push(data)
        return Promise.resolve({ id: 1, ...data })
      },
      find: (args: { where: unknown }) => {
        searched.push(args.where)
        const asked = JSON.stringify(args.where)
        const docs = heldClients
          .filter((client) => asked.includes(JSON.stringify(client)))
          .map((grantClient, index) => ({ id: index + 1, grantClient }))
        return Promise.resolve({ docs })
      },
      logger: { error: () => undefined, warn: () => undefined },
      secret: PAYLOAD_SECRET,
    },
    searchParams: new URLSearchParams(search),
    text: () => Promise.resolve(text),
    user: {
      _sid: sid,
      collection: 'users',
      createdAt: BOB_JOINED,
      email: 'bob@qa.portofoliu.app',
      hasPassword,
      id: BOB,
      role: 'member',
      sessions: [
        {
          id: SID,
          createdAt: new Date(now - signedInAgo).toISOString(),
          expiresAt: new Date(now + HOUR).toISOString(),
        },
      ],
      status: 'active',
    },
  } as unknown as PayloadRequest
  return { created, lookups, searched, run: async () => (await endpoint.handler(req)) as Response }
}

const approvalIn = async (response: Response) =>
  openSessionApproval(
    ((await response.json()) as { approval?: string }).approval ?? '',
    PAYLOAD_SECRET,
    new Date(),
  )

beforeEach(() => {
  counted.clear()
  keyRevocations.length = 0
  vi.stubEnv('MCP_FRONT_DOOR_SECRET', FRONT_DOOR)
  vi.stubEnv('MCP_GRANT_PUBLIC_KEY', GRANT_PUBLIC_KEY)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('approving a connection from a sign-in younger than an hour', () => {
  it('needs no password, and says so before the screen asks', async () => {
    const needs = await staged(approvalNeeds, { method: 'GET' }).run()
    const { lookups, run } = staged(approve, { body: { txn: TXN } })
    const response = await run()

    expect(await needs.json()).toEqual({ passwordRequired: false, replacesConnection: false })
    expect(response.status).toBe(200)
    expect(await approvalIn(response)).toEqual({ sid: SID, txn: TXN, userId: BOB })
    expect(lookups).toHaveLength(0)
  })
})

describe('asking whether approving replaces an earlier connection', () => {
  const CLIENT = 'https://assistant.example/client.json'

  it('says so when this member already connected the same client', async () => {
    const needs = await staged(approvalNeeds, {
      method: 'GET',
      search: `client=${encodeURIComponent(CLIENT)}`,
      heldClients: [CLIENT],
    }).run()

    expect(await needs.json()).toMatchObject({ replacesConnection: true })
  })

  it("looks only at this member's own keys", async () => {
    const { run, searched } = staged(approvalNeeds, {
      method: 'GET',
      search: `client=${encodeURIComponent(CLIENT)}`,
    })

    expect(await (await run()).json()).toMatchObject({ replacesConnection: false })
    expect(JSON.stringify(searched)).toContain(`{"owner":{"equals":${String(BOB)}}}`)
  })

  it('does not look at all without a client', async () => {
    const { run, searched } = staged(approvalNeeds, { method: 'GET', heldClients: [CLIENT] })

    expect(await (await run()).json()).toMatchObject({ replacesConnection: false })
    expect(searched).toHaveLength(0)
  })
})

describe('approving a connection from a sign-in older than an hour', () => {
  const old = { signedInAgo: HOUR + MINUTE }

  it('asks for the current password first', async () => {
    const needs = await staged(approvalNeeds, { ...old, method: 'GET' }).run()
    const response = await staged(approve, { ...old, body: { txn: TXN } }).run()

    expect(await needs.json()).toEqual({ passwordRequired: true, replacesConnection: false })
    expect(response.status).toBe(400)
    expect(((await response.json()) as { code?: string }).code).toBe(INVALID_CURRENT_PASSWORD_CODE)
  })

  it('approves with the right one', async () => {
    const response = await staged(approve, {
      ...old,
      body: { txn: TXN, currentPassword: HELD_PASSWORD },
    }).run()

    expect(response.status).toBe(200)
    expect(await approvalIn(response)).toEqual({ sid: SID, txn: TXN, userId: BOB })
  })

  it('shares the password limiter and its words', async () => {
    const statuses: number[] = []
    for (let tries = 0; tries < PER_MINUTE + 1; tries += 1) {
      const mistyped = { txn: TXN, currentPassword: 'not it at all' }
      statuses.push((await staged(approve, { ...old, body: mistyped }).run()).status)
    }
    const refused = await staged(approve, {
      ...old,
      body: { txn: TXN, currentPassword: HELD_PASSWORD },
    }).run()

    expect(statuses).toEqual([400, 400, 400, 400, 400, 429])
    expect(refused.status).toBe(429)
    expect(await errorOf(refused)).toBe(TOO_MANY_PASSWORD_CHECKS_MESSAGE)
  })
})

describe('a member who joined with Apple or Google and has no password', () => {
  const social = { hasPassword: false }

  it('approves from a sign-in younger than an hour', async () => {
    const response = await staged(approve, { ...social, body: { txn: TXN } }).run()

    expect(response.status).toBe(200)
  })

  it('is asked to sign in again after that, never for a password', async () => {
    const { lookups, run } = staged(approve, {
      ...social,
      signedInAgo: HOUR + MINUTE,
      body: { txn: TXN, currentPassword: HELD_PASSWORD },
    })
    const response = await run()

    expect(response.status).toBe(400)
    expect(((await response.json()) as { code?: string }).code).toBe(REAUTH_REQUIRED_CODE)
    expect(lookups).toHaveLength(0)
  })

  it('creates a key only within five minutes of signing in', async () => {
    const body = { label: 'Laptop', scope: 'read' }
    const late = await staged(mint, { ...social, signedInAgo: 6 * MINUTE, body }).run()
    const inTime = staged(mint, { ...social, body })
    await inTime.run()

    expect(late.status).toBe(400)
    expect(((await late.json()) as { code?: string }).code).toBe(REAUTH_REQUIRED_CODE)
    expect(inTime.created).toEqual([expect.objectContaining({ label: 'Laptop', scope: 'read' })])
  })
})

describe('the grant a web app signs', () => {
  it('is refused without an approval this worker sealed', async () => {
    const forged = await sealedFor(BOB, 'read', 0, TXN, 'client-1', 'made-up-by-the-web-app')
    const { creates, run } = attempt({ body: { grant: forged, label: 'Claude' } })

    expect((await run()).status).toBe(403)
    expect(creates).toHaveLength(0)
  })

  it('is refused when the approval names another member or another request', async () => {
    for (const approval of [await approvalFor(BOB + 1), await approvalFor(BOB, 'txn-other')]) {
      const grant = await sealedFor(BOB, 'read', 0, TXN, 'client-1', approval)
      const { creates, run } = attempt({ body: { grant, label: 'Claude' } })

      expect((await run()).status).toBe(403)
      expect(creates).toHaveLength(0)
    }
  })

  it('is refused once the sign-in that approved it has ended, as a password change ends it', async () => {
    const approval = await approvalFor(BOB, TXN, 'sid-ended-by-a-password-change')
    const grant = await sealedFor(BOB, 'read', 0, TXN, 'client-1', approval)
    const { creates, run } = attempt({ body: { grant, label: 'Claude' } })
    const response = await run()

    expect(response.status).toBe(403)
    expect(await errorOf(response)).toBe(SIGN_IN_ENDED)
    expect(creates).toHaveLength(0)
  })
})

describe('retiring the key of a connection the assistant ended', () => {
  const retiring = (frontDoor: string) => {
    const deletes: unknown[] = []
    const text = JSON.stringify({ clientId: 'client-1', keyId: 12, userId: BOB })
    const req = {
      body: text,
      headers: new Headers({
        'Content-Type': 'application/json',
        ...(frontDoor === '' ? {} : { [MCP_FRONT_DOOR_HEADER]: frontDoor }),
      }),
      method: 'POST',
      payload: {
        db: {
          deleteMany: (args: unknown) => {
            deletes.push(args)
            return Promise.resolve()
          },
        },
      },
      text: () => Promise.resolve(text),
    } as unknown as PayloadRequest
    return { deletes, run: async () => (await retire.handler(req)) as Response }
  }

  it('deletes only that member’s key for that client', async () => {
    const { deletes, run } = retiring(FRONT_DOOR)

    expect((await run()).status).toBe(204)
    expect(deletes).toEqual([
      expect.objectContaining({
        collection: 'api-keys',
        where: {
          and: [
            { id: { equals: 12 } },
            { owner: { equals: BOB } },
            { grantClient: { equals: 'client-1' } },
          ],
        },
      }),
    ])
  })

  it('refuses a caller without the MCP front door', async () => {
    const { deletes, run } = retiring('')

    expect((await run()).status).toBe(403)
    expect(deletes).toHaveLength(0)
  })
})

describe('removing a connection key', () => {
  const removed = (grantClient: string | null) =>
    endConnectionOfKey({
      doc: { id: 12, owner: BOB, grantClient },
      req: { payload: { logger: { warn: () => undefined } } },
    } as never)

  it('ends the OAuth grant that carried it', async () => {
    await removed('client-1')

    expect(keyRevocations).toEqual([[String(BOB), 12]])
  })

  it('leaves a key minted in Settings alone, no grant carrying it', async () => {
    await removed(null)

    expect(keyRevocations).toEqual([])
  })
})
