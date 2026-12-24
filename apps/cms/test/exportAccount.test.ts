import { FRONT_DOOR_HEADER, TENANT_COLLECTION_SLUGS } from '@portfolio/shared'
import { strFromU8, unzipSync } from 'fflate'
import type { PayloadRequest } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { exportAccount } from '../src/auth/exportAccount'

interface Row {
  readonly collection: string
  readonly owner: number
  readonly [field: string]: unknown
}

interface Query {
  readonly collection: string
  readonly where: unknown
  readonly limit?: number
  readonly page?: number
}

type Actor = Record<string, unknown> | null

const SECRET = 'front-door-secret-for-tests'

const MEMBER = 2

const STRANGER = 3

const VERSIONED = new Set(['holdings', 'research', 'policies'])

const member = { id: MEMBER, role: 'member', status: 'active' }

const memberRow = {
  id: MEMBER,
  email: 'ana@e2e.invalid',
  name: 'Ana',
  role: 'member',
  status: 'active',
  plan: 'free',
  _verified: true,
  apiKey: 'payload-api-key-of-this-user',
  enableAPIKey: true,
  sessions: [{ id: 'session-1' }],
  createdAt: '2026-09-01T08:00:00.000Z',
  updatedAt: '2026-10-01T08:00:00.000Z',
}

const baseLedger: readonly Row[] = [
  { collection: 'accounts', owner: MEMBER, id: 10, name: 'Ana broker' },
  { collection: 'accounts', owner: STRANGER, id: 11, name: 'Somebody else' },
  { collection: 'holdings', owner: MEMBER, id: 20, name: 'Ana holding' },
  { collection: 'versions:holdings', owner: MEMBER, id: 30, parent: 20 },
  { collection: 'versions:holdings', owner: STRANGER, id: 31, parent: 99 },
]

const ownerOf = (where: unknown): unknown => {
  const clause = where as Partial<Record<string, { equals?: unknown }>>
  return (clause['owner'] ?? clause['version.owner'])?.equals
}

const fakeRequest = (user: Actor, ledger: readonly Row[], frontDoor: boolean): PayloadRequest => {
  const rowsOf = (collection: string, where: unknown) =>
    ledger
      .filter((row) => row.collection === collection && row.owner === ownerOf(where))
      .map(({ collection: _collection, ...doc }) => doc)

  const payload = {
    collections: Object.fromEntries(
      TENANT_COLLECTION_SLUGS.map((slug) => [slug, { config: { versions: VERSIONED.has(slug) } }]),
    ),
    find: (args: Query) => Promise.resolve({ docs: rowsOf(args.collection, args.where) }),
    findVersions: (args: Query) => {
      const all = rowsOf(`versions:${args.collection}`, args.where)
      const limit = args.limit ?? all.length
      const start = ((args.page ?? 1) - 1) * limit
      return Promise.resolve({
        docs: all.slice(start, start + limit),
        hasNextPage: start + limit < all.length,
      })
    },
    findByID: () => Promise.resolve(memberRow),
    logger: { error: () => undefined },
  }
  const headers = new Headers(frontDoor ? { [FRONT_DOOR_HEADER]: SECRET } : {})

  return { context: {}, headers, payload, user } as unknown as PayloadRequest
}

const download = (user: Actor, ledger: readonly Row[] = baseLedger, frontDoor = true) =>
  exportAccount.handler(fakeRequest(user, ledger, frontDoor))

const unpack = async (response: Response) => {
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()))
  const json = (name: string): unknown => JSON.parse(strFromU8(files[name] ?? new Uint8Array()))
  return { json, names: Object.keys(files) }
}

describe('downloading a copy of the account', () => {
  beforeAll(() => {
    vi.stubEnv('SIGNUP_SECRET', SECRET)
  })

  afterAll(() => {
    vi.unstubAllEnvs()
  })

  it('answers a ZIP with one file per kind of record, the version history and a readme', async () => {
    const response = await download(member)
    const { names } = await unpack(response)

    expect(response.headers.get('Content-Type')).toBe('application/zip')
    expect(names).toContain('account.json')
    expect(names).toContain('records/api-keys.json')
    expect(names).toContain('versions/policies.json')
    expect(names).toContain('files.json')
    expect(names).toContain('README.txt')
    expect(names.filter((name) => name.startsWith('records/'))).toHaveLength(
      TENANT_COLLECTION_SLUGS.length,
    )
    expect(names.filter((name) => name.startsWith('versions/'))).toHaveLength(3)
  })

  it('adds spreadsheet and Markdown copies of the member’s ledger beside the JSON', async () => {
    const ledger: readonly Row[] = [
      ...baseLedger,
      { collection: 'holdings', owner: STRANGER, id: 21, name: 'Not hers' },
      { collection: 'research', owner: MEMBER, id: 40, company: 'Banca Transilvania' },
      { collection: 'research', owner: STRANGER, id: 41, company: 'Not hers either' },
    ]
    const files = unzipSync(new Uint8Array(await (await download(member, ledger)).arrayBuffer()))
    const text = (name: string): string => strFromU8(files[name] ?? new Uint8Array())

    expect(text('holdings.csv')).toContain('20,Ana holding,')
    expect(text('holdings.csv')).not.toContain('Not hers')
    expect(text('accounts.csv')).toContain('10,Ana broker,')
    expect(text('snapshots.csv')).toContain('date,currency,net worth')
    expect(text('research/40-banca-transilvania.md')).toMatch(/^# Banca Transilvania/)
    expect(Object.keys(files).filter((name) => name.startsWith('research/'))).toHaveLength(1)
  })

  it('holds the member’s own rows and version history, and nobody else’s', async () => {
    const { json } = await unpack(await download(member))

    expect(json('records/accounts.json')).toEqual([{ owner: MEMBER, id: 10, name: 'Ana broker' }])
    expect(json('versions/holdings.json')).toEqual([{ owner: MEMBER, id: 30, parent: 20 }])
    expect(json('versions/research.json')).toEqual([])
  })

  it('pages through a long version history and still writes one complete list', async () => {
    const history = Array.from({ length: 600 }, (_, index) => ({
      collection: 'versions:research',
      owner: MEMBER,
      id: 1000 + index,
    }))

    const { json } = await unpack(await download(member, [...baseLedger, ...history]))

    const versions = json('versions/research.json') as readonly { id: number }[]
    expect(versions).toHaveLength(600)
    expect(versions.at(0)?.id).toBe(1000)
    expect(versions.at(-1)?.id).toBe(1599)
  })

  it('carries the sign-in record without the API key or the sessions', async () => {
    const { json } = await unpack(await download(member))

    expect(json('account.json')).toEqual({
      id: MEMBER,
      email: 'ana@e2e.invalid',
      name: 'Ana',
      role: 'member',
      status: 'active',
      plan: 'free',
      verified: true,
      createdAt: '2026-09-01T08:00:00.000Z',
      updatedAt: '2026-10-01T08:00:00.000Z',
    })
  })

  it('refuses a request with no session', async () => {
    expect((await download(null)).status).toBe(401)
  })

  it('refuses a personal API key and the machine identity', async () => {
    const keyed = { ...member, _strategy: 'personal-api-key' }
    const agent = { id: 1, role: 'agent', status: 'active' }

    expect((await download(keyed)).status).toBe(403)
    expect((await download(agent)).status).toBe(403)
  })

  it('refuses a session that did not come through the web app', async () => {
    expect((await download(member, baseLedger, false)).status).toBe(403)
  })
})

describe('a download the browser abandons', () => {
  beforeAll(() => {
    vi.stubEnv('SIGNUP_SECRET', SECRET)
  })

  afterAll(() => {
    vi.unstubAllEnvs()
  })

  it('is logged as a cancellation, not as a failed export', async () => {
    const logged: { level: string; msg: unknown }[] = []
    const req = fakeRequest(member, baseLedger, true)
    const record = (level: string) => (entry: { msg: unknown }) => {
      logged.push({ level, msg: entry.msg })
    }
    Object.assign(req.payload, { logger: { error: record('error'), info: record('info') } })

    const response = await exportAccount.handler(req)
    await response.body?.cancel('tab closed')
    await vi.waitFor(() => {
      expect(logged).toEqual([{ level: 'info', msg: 'an account export was cancelled' }])
    })
  })
})
