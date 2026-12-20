import { apiKeyPrefixOf, mintApiKeyToken, sha256Hex } from '@portfolio/shared'
import type { Payload, PayloadRequest } from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { approvalNeeds, pruneConnections } from '../src/auth/mcpGrant'
import { personalApiKey } from '../src/auth/personalApiKey'
import { MEMBER_DOCUMENT_QUOTAS } from '../src/hooks/quota'
import {
  attempt,
  BAD_REQUEST,
  BOB,
  CLIENT,
  CREATED,
  connectionKey,
  FRONT_DOOR,
  GRANT_PUBLIC_KEY,
  heldKeys,
  sealedFor,
  selfMint,
} from './fakes/grantRequest'
import { createFakePayload, type OwnedRow } from './fakes/payload'

type Actor = Parameters<typeof createFakePayload>[1]

const agent = { id: 1, role: 'agent', status: 'active' } as Actor

const owner = { id: 2, role: 'owner', status: 'active' } as Actor

const NOW = new Date('2026-12-20T12:00:00.000Z')

const EXPIRED_AT = '2026-09-21T12:00:00.000Z'

const OLD_AT = '2026-06-01T00:00:00.000Z'

const LIVE_AT = '2026-09-21T12:00:01.000Z'

const RECENT_AT = '2026-12-19T00:00:00.000Z'

const CAP = MEMBER_DOCUMENT_QUOTAS['api-keys']

const runPrune = async (rows: readonly OwnedRow[], actor: Actor) => {
  const fake = createFakePayload(rows, actor)
  const response = (await pruneConnections.handler(fake.req as PayloadRequest)) as Response
  return { body: (await response.json()) as Record<string, unknown>, fake, status: response.status }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  vi.stubEnv('MCP_FRONT_DOOR_SECRET', FRONT_DOOR)
  vi.stubEnv('MCP_GRANT_PUBLIC_KEY', GRANT_PUBLIC_KEY)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('pruning expired assistant connections', () => {
  it('deletes connection keys at or past 90 days and leaves live connections and personal keys alone', async () => {
    const { body, fake, status } = await runPrune(
      [
        connectionKey({ id: 1, client: CLIENT, txn: 'txn-old', createdAt: OLD_AT }),
        connectionKey({ id: 2, client: CLIENT, txn: 'txn-edge', createdAt: EXPIRED_AT }),
        connectionKey({ id: 3, client: CLIENT, txn: 'txn-live', createdAt: LIVE_AT }),
        connectionKey({ id: 4, client: CLIENT, txn: 'txn-new', createdAt: RECENT_AT }),
        { collection: 'api-keys', id: 5, owner: BOB, label: 'Scripts', createdAt: OLD_AT },
      ],
      agent,
    )

    expect(status).toBe(200)
    expect(body).toEqual({ before: EXPIRED_AT, deleted: 2 })
    expect(fake.surviving().map((row) => row.id)).toEqual([3, 4, 5])
  })

  it('refuses non-agent callers, the owner included', async () => {
    const { fake, status } = await runPrune(
      [connectionKey({ id: 1, client: CLIENT, txn: 'txn-old', createdAt: OLD_AT })],
      owner,
    )

    expect(status).toBe(403)
    expect(fake.surviving()).toHaveLength(1)
  })
})

describe('authenticating with a connection key past its 90-day lifetime', () => {
  const authenticate = async (row: Record<string, unknown>) => {
    const token = mintApiKeyToken()
    const stored = {
      ...row,
      id: 42,
      keyHash: await sha256Hex(token),
      keyPrefix: apiKeyPrefixOf(token),
      owner: BOB,
      scope: 'read',
    }
    const payload = {
      db: { updateOne: () => Promise.resolve() },
      find: () => Promise.resolve({ docs: [stored] }),
      findByID: () =>
        Promise.resolve({
          id: BOB,
          email: 'bob@qa.portofoliu.app',
          role: 'member',
          status: 'active',
        }),
      logger: { error: () => undefined },
    } as unknown as Payload

    return personalApiKey.authenticate({
      headers: new Headers({ authorization: `Bearer ${token}` }),
      payload,
    } as Parameters<typeof personalApiKey.authenticate>[0])
  }

  it('refuses an expired connection key even before daily pruning removes the row', async () => {
    const result = await authenticate({ grantTxn: 'txn-expired', createdAt: EXPIRED_AT })

    expect(result.user).toBeNull()
  })

  it('still accepts a live connection key and an old personal key', async () => {
    const liveConnection = await authenticate({ grantTxn: 'txn-live', createdAt: LIVE_AT })
    const oldPersonal = await authenticate({ createdAt: OLD_AT })

    expect(liveConnection.user?.id).toBe(BOB)
    expect(oldPersonal.user?.id).toBe(BOB)
  })
})

describe('expired connections in consent and quota checks', () => {
  it('does not warn that approving replaces a connection when the earlier one already expired', async () => {
    const now = NOW.getTime()
    const req = {
      context: {},
      headers: new Headers(),
      method: 'GET',
      payload: {
        find: () =>
          Promise.resolve({
            docs: [{ id: 1, grantClient: CLIENT, createdAt: EXPIRED_AT }],
          }),
      },
      searchParams: new URLSearchParams(`client=${encodeURIComponent(CLIENT)}`),
      user: {
        _sid: 'sid-1',
        collection: 'users',
        email: 'bob@qa.portofoliu.app',
        id: BOB,
        role: 'member',
        sessions: [
          {
            id: 'sid-1',
            createdAt: new Date(now - 60_000).toISOString(),
            expiresAt: new Date(now + 3_600_000).toISOString(),
          },
        ],
        status: 'active',
      },
    } as unknown as PayloadRequest

    const response = (await approvalNeeds.handler(req)) as Response

    expect(await response.json()).toEqual({ passwordRequired: false, replacesConnection: false })
  })

  it('does not let an expired connection consume a member’s key quota in Settings', async () => {
    const { creates, run } = selfMint({
      body: { label: 'Laptop scripts', scope: 'read' },
      rows: [
        ...heldKeys(CAP - 1),
        connectionKey({ client: CLIENT, id: 300, txn: 'txn-expired', createdAt: EXPIRED_AT }),
      ],
    })

    expect((await run()).status).toBe(CREATED)
    expect(creates).toHaveLength(1)
  })

  it('still deletes an expired earlier row on reconnect, without double-counting it against a full live quota', async () => {
    const full = attempt({
      body: { grant: await sealedFor(BOB), label: 'Claude' },
      rows: [
        ...heldKeys(CAP),
        connectionKey({ client: CLIENT, id: 300, txn: 'txn-expired', createdAt: EXPIRED_AT }),
      ],
    })

    expect((await full.run()).status).toBe(BAD_REQUEST)
    expect(full.creates).toHaveLength(0)

    const room = attempt({
      body: { grant: await sealedFor(BOB), label: 'Claude' },
      rows: [
        ...heldKeys(CAP - 1),
        connectionKey({ client: CLIENT, id: 300, txn: 'txn-expired', createdAt: EXPIRED_AT }),
      ],
    })

    expect((await room.run()).status).toBe(CREATED)
    expect(room.deletes).toHaveLength(1)
  })
})
