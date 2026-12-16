import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SPENT_GRANT } from '../src/auth/mintKey'
import { MEMBER_DOCUMENT_QUOTAS } from '../src/hooks/quota'
import {
  attempt,
  BAD_REQUEST,
  BOB,
  CLAUDE,
  CLIENT,
  CONFLICT,
  CREATED,
  connectionKey,
  duplicateGrantTxn,
  errorOf,
  FRONT_DOOR,
  GRANT_PUBLIC_KEY,
  heldKeys,
  keyPrefixClash,
  rawUniqueViolation,
  sealedFor,
  selfMint,
  TWIN_CLIENT,
  TXN,
} from './fakes/grantRequest'

const OTHER_ACCOUNT = 92

const EARLIER = 300

const TWIN = 301

const CAP = MEMBER_DOCUMENT_QUOTAS['api-keys']

const asClaude = async () => ({ grant: await sealedFor(BOB), label: 'Claude' })

const keyIds = (surviving: () => readonly { collection?: string; id: number }[]): number[] =>
  surviving()
    .filter((row) => row.collection === 'api-keys')
    .map((row) => row.id)

beforeEach(() => {
  vi.stubEnv('MCP_FRONT_DOOR_SECRET', FRONT_DOOR)
  vi.stubEnv('MCP_GRANT_PUBLIC_KEY', GRANT_PUBLIC_KEY)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('the transaction a grant is spent on', () => {
  it('stamps it on the row it mints, so the database can refuse the second one', async () => {
    const { creates, run } = attempt({ body: await asClaude() })

    await run()

    expect(creates[0]?.data['grantTxn']).toBe(TXN)
    expect(creates[0]?.data['grantClient']).toBe(CLIENT)
  })

  it('refuses a replay whose transaction already minted a key, and mints nothing', async () => {
    const { creates, run } = attempt({
      body: await asClaude(),
      rows: [connectionKey({ client: CLIENT, id: EARLIER, txn: TXN })],
    })

    const response = await run()

    expect(response.status).toBe(CONFLICT)
    expect(await errorOf(response)).toBe(SPENT_GRANT)
    expect(creates).toHaveLength(0)
  })

  it('leaves the key the first approval minted alone when it refuses the replay', async () => {
    const { deletes, run, surviving } = attempt({
      body: await asClaude(),
      rows: [connectionKey({ client: CLIENT, id: EARLIER, txn: TXN })],
    })

    await run()

    expect(deletes).toHaveLength(0)
    expect(keyIds(surviving)).toHaveLength(1)
  })

  it('refuses when the database itself blames the unique index, not the pre-flight read', async () => {
    const { creates, run } = attempt({ body: await asClaude(), refuses: duplicateGrantTxn() })

    const response = await run()

    expect(response.status).toBe(CONFLICT)
    expect(await errorOf(response)).toBe(SPENT_GRANT)
    expect(creates).toHaveLength(0)
  })

  it('reads the same refusal out of a raw D1 error carried on the cause chain', async () => {
    const { run } = attempt({ body: await asClaude(), refuses: rawUniqueViolation() })

    const response = await run()

    expect(response.status).toBe(CONFLICT)
    expect(await errorOf(response)).toBe(SPENT_GRANT)
  })

  it('still retries a key-prefix clash once, which is not a replay', async () => {
    const { creates, run } = attempt({ body: await asClaude(), refusesOnce: keyPrefixClash() })

    const response = await run()

    expect(response.status).toBe(CREATED)
    expect(creates).toHaveLength(1)
  })

  it('stamps no transaction or client on a key minted from Settings, which has neither', async () => {
    const { creates, run } = selfMint({ body: { label: 'A script', scope: 'read' } })

    const response = await run()

    expect(response.status).toBe(CREATED)
    expect(creates).toHaveLength(1)
    expect('grantTxn' in (creates[0]?.data ?? {})).toBe(false)
    expect('grantClient' in (creates[0]?.data ?? {})).toBe(false)
  })

  it('lets Settings mint a second key, since a null transaction collides with nothing', async () => {
    const { creates, run } = selfMint({
      body: { label: 'Another script', scope: 'read' },
      rows: [connectionKey({ id: EARLIER, label: 'A script' })],
    })

    expect((await run()).status).toBe(CREATED)
    expect(creates).toHaveLength(1)
  })
})

describe('reconnecting a client that already holds a key', () => {
  it('retires the earlier key for that client instead of adding a second one', async () => {
    const { creates, deletes, run, surviving } = attempt({
      body: await asClaude(),
      rows: [connectionKey({ client: CLIENT, id: EARLIER, txn: 'txn-older' })],
    })

    const response = await run()

    expect(response.status).toBe(CREATED)
    expect(creates).toHaveLength(1)
    expect(deletes).toHaveLength(1)
    expect(deletes[0]?.collection).toBe('api-keys')
    expect(keyIds(surviving)).toHaveLength(0)
  })

  it('keeps the earlier key when minting the new one fails, so a reconnect never strands the client', async () => {
    const { creates, deletes, run, surviving } = attempt({
      body: await asClaude(),
      refuses: new Error('D1 is unavailable'),
      rows: [connectionKey({ client: CLIENT, id: EARLIER, txn: 'txn-older' })],
    })

    const response = await run()

    expect(response.status).toBe(500)
    expect(creates).toHaveLength(0)
    expect(deletes).toHaveLength(0)
    expect(keyIds(surviving)).toEqual([EARLIER])
  })

  it('mints the new key before it retires the earlier one', async () => {
    const { creates, deletes, run } = attempt({
      body: await asClaude(),
      rows: [connectionKey({ client: CLIENT, id: EARLIER, txn: 'txn-older' })],
    })
    const order: string[] = []
    const seenCreates = creates as unknown as { push: (...rows: unknown[]) => number }
    const seenDeletes = deletes as unknown as { push: (...rows: unknown[]) => number }
    const pushCreate = seenCreates.push.bind(creates)
    const pushDelete = seenDeletes.push.bind(deletes)
    seenCreates.push = (...rows) => {
      order.push('create')
      return pushCreate(...rows)
    }
    seenDeletes.push = (...rows) => {
      order.push('delete')
      return pushDelete(...rows)
    }

    expect((await run()).status).toBe(CREATED)
    expect(order).toEqual(['create', 'delete'])
  })

  it('leaves a key belonging to a different registered client alone', async () => {
    const { deletes, run, surviving } = attempt({
      body: await asClaude(),
      rows: [connectionKey({ client: TWIN_CLIENT, id: TWIN, label: 'mcp:Cursor', txn: 'txn-b' })],
    })

    expect((await run()).status).toBe(CREATED)
    expect(deletes).toHaveLength(0)
    expect(keyIds(surviving)).toHaveLength(1)
  })

  it('keeps two clients apart even when they registered the very same display name', async () => {
    const { deletes, run, surviving } = attempt({
      body: await asClaude(),
      rows: [
        connectionKey({ client: CLIENT, id: EARLIER, label: CLAUDE, txn: 'txn-older' }),
        connectionKey({ client: TWIN_CLIENT, id: TWIN, label: CLAUDE, txn: 'txn-twin' }),
      ],
    })

    const response = await run()

    expect(response.status).toBe(CREATED)
    expect(deletes).toHaveLength(1)
    expect(keyIds(surviving)).toEqual([TWIN])
  })

  it('retires nothing at all when the twin is the one reconnecting', async () => {
    const { deletes, run, surviving } = attempt({
      body: { grant: await sealedFor(BOB, 'read', 0, 'txn-new', TWIN_CLIENT), label: 'Claude' },
      rows: [connectionKey({ client: CLIENT, id: EARLIER, label: CLAUDE, txn: 'txn-older' })],
    })

    expect((await run()).status).toBe(CREATED)
    expect(deletes).toHaveLength(0)
    expect(keyIds(surviving)).toEqual([EARLIER])
  })

  it('leaves another account key that carries the very same client alone', async () => {
    const { deletes, run, surviving } = attempt({
      body: await asClaude(),
      rows: [connectionKey({ client: CLIENT, id: EARLIER, owner: OTHER_ACCOUNT, txn: 'txn-b' })],
    })

    expect((await run()).status).toBe(CREATED)
    expect(deletes).toHaveLength(0)
    expect(keyIds(surviving)).toHaveLength(1)
  })

  it('mints at the quota, because retiring the earlier key frees the slot it needs', async () => {
    const { creates, run } = attempt({
      body: await asClaude(),
      rows: [...heldKeys(CAP - 1), connectionKey({ client: CLIENT, id: EARLIER, txn: 'txn-b' })],
    })

    const response = await run()

    expect(response.status).toBe(CREATED)
    expect(creates).toHaveLength(1)
  })

  it('still refuses at the quota when none of the keys held belong to this client', async () => {
    const { creates, run } = attempt({ body: await asClaude(), rows: heldKeys(CAP) })

    const response = await run()

    expect(response.status).toBe(BAD_REQUEST)
    expect(await errorOf(response)).toMatch(new RegExp(`limit of ${CAP} API keys`))
    expect(creates).toHaveLength(0)
  })
})
