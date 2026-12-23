import { afterEach, describe, expect, it, vi } from 'vitest'
import { backupDatabase, listBackups } from '../src/backup'
import { createFakeBucket, type FakeBucket } from './fakes/bindings'

const ACCOUNT = 'account-id-not-a-real-one'

const DATABASE = 'database-id-not-a-real-one'

const TOKEN = 'cf-api-token-not-a-real-secret'

const SIGNED_URL = 'https://example.invalid/signed/portfolio-db.sql'

const DUMP = 'PRAGMA defer_foreign_keys=TRUE;\nCREATE TABLE `users` (`id` integer);\n'

const envFor = (bucket: R2Bucket, ledger: R2Bucket = createFakeBucket().bucket): Env =>
  ({
    BACKUPS: bucket,
    ERASURE_LEDGER: ledger,
    CF_ACCOUNT_ID: ACCOUNT,
    CF_API_TOKEN: TOKEN,
    D1_DATABASE_ID: DATABASE,
  }) as unknown as Env

const completed = {
  success: true,
  errors: [],
  result: {
    at_bookmark: 'bookmark-1',
    status: 'complete',
    result: { filename: 'portfolio-db.sql', signed_url: SIGNED_URL },
  },
}

interface Call {
  readonly url: string
  readonly init: RequestInit | undefined
}

const stubFetch = (
  respond: (call: Call) => Response,
): { calls: Call[]; bucketOf: () => FakeBucket } => {
  const calls: Call[] = []
  const bucket = createFakeBucket()

  vi.stubGlobal('fetch', (input: unknown, init?: RequestInit) => {
    const call = { url: String(input), init }

    calls.push(call)

    return Promise.resolve(respond(call))
  })

  return { calls, bucketOf: () => bucket }
}

const respondNormally = (call: Call): Response =>
  call.url === SIGNED_URL ? new Response(DUMP) : Response.json(completed)

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('backupDatabase', () => {
  it('exports through the D1 REST endpoint and lands the dump in R2', async () => {
    const { calls, bucketOf } = stubFetch(respondNormally)
    const { bucket, objects } = bucketOf()
    const summary = await backupDatabase(envFor(bucket))

    expect(summary.polls).toBe(1)
    expect(summary.bytes).toBe(DUMP.length)
    expect(summary.key).toMatch(/^d1\/portfolio-db\/portfolio-db-\d{8}T\d{6}Z\.sql$/)
    expect(objects.get(summary.key)?.body).toBe(DUMP)
    expect(calls[0]?.url).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${DATABASE}/export`,
    )
  })

  it('authenticates with the API token and asks for a polling export', async () => {
    const { calls, bucketOf } = stubFetch(respondNormally)

    await backupDatabase(envFor(bucketOf().bucket))

    const headers = calls[0]?.init?.headers as Record<string, string> | undefined

    expect(headers?.['authorization']).toBe(`Bearer ${TOKEN}`)
    expect(String(calls[0]?.init?.body)).toContain('polling')
  })

  it('polls until the job hands over a signed URL', async () => {
    let seen = 0
    const { bucketOf } = stubFetch((call) => {
      if (call.url === SIGNED_URL) {
        return new Response(DUMP)
      }

      seen += 1

      return seen === 1
        ? Response.json({ success: true, result: { at_bookmark: 'bookmark-1', status: 'active' } })
        : Response.json(completed)
    })

    const summary = await backupDatabase(envFor(bucketOf().bucket))

    expect(summary.polls).toBe(2)
  }, 10_000)

  it('surfaces an API error envelope rather than storing nothing quietly', async () => {
    const { bucketOf } = stubFetch(() =>
      Response.json({ success: false, errors: [{ code: 7403, message: 'insufficient scope' }] }),
    )
    const { bucket, objects } = bucketOf()

    await expect(backupDatabase(envFor(bucket))).rejects.toThrow('insufficient scope')
    expect(objects.size).toBe(0)
  })

  it('reports the HTTP status when the export endpoint refuses outright', async () => {
    const { bucketOf } = stubFetch(() => new Response('forbidden', { status: 403 }))

    await expect(backupDatabase(envFor(bucketOf().bucket))).rejects.toThrow('403')
  })

  it('refuses to keep a zero-byte dump', async () => {
    const { bucketOf } = stubFetch((call) =>
      call.url === SIGNED_URL ? new Response('') : Response.json(completed),
    )
    const { bucket, objects, deleted } = bucketOf()

    await expect(backupDatabase(envFor(bucket))).rejects.toThrow('zero bytes')
    expect(objects.size).toBe(0)
    expect(deleted).toHaveLength(1)
  })

  it('refuses a dump that stopped short of the length it declared', async () => {
    const { bucketOf } = stubFetch((call) =>
      call.url === SIGNED_URL
        ? new Response(DUMP, { headers: { 'content-length': String(DUMP.length * 2) } })
        : Response.json(completed),
    )
    const { bucket, objects, deleted } = bucketOf()

    await expect(backupDatabase(envFor(bucket))).rejects.toThrow(/declared/)
    expect(objects.size).toBe(0)
    expect(deleted).toHaveLength(1)
  })

  it('keeps a dump whose length matches what was declared', async () => {
    const { bucketOf } = stubFetch((call) =>
      call.url === SIGNED_URL
        ? new Response(DUMP, { headers: { 'content-length': String(DUMP.length) } })
        : Response.json(completed),
    )
    const { bucket, deleted } = bucketOf()

    await expect(backupDatabase(envFor(bucket))).resolves.toBeDefined()
    expect(deleted).toHaveLength(0)
  })

  it('keeps a dump the signed URL declared no length for, and says so', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { bucketOf } = stubFetch(respondNormally)
    const { bucket, deleted } = bucketOf()

    await expect(backupDatabase(envFor(bucket))).resolves.toBeDefined()
    expect(deleted).toHaveLength(0)
    expect(warned.mock.calls.flat().join('\n')).toContain('declared no length')
  })

  it('names the missing secret rather than failing obscurely', async () => {
    const { bucketOf } = stubFetch(respondNormally)
    const env = { ...envFor(bucketOf().bucket), CF_API_TOKEN: undefined } as unknown as Env

    await expect(backupDatabase(env)).rejects.toThrow('CF_API_TOKEN')
  })

  it('prunes the dedicated ERASURE_LEDGER bucket without touching dumps in BACKUPS', async () => {
    const { bucketOf } = stubFetch(respondNormally)
    const { bucket: backups, objects: backupObjects } = bucketOf()
    const { bucket: ledger, objects: ledgerObjects } = createFakeBucket([
      [
        'erasures/42/2020-01-01T00:00:00.000Z',
        { body: '', uploaded: new Date('2020-01-02T00:00:00.000Z') },
      ],
    ])
    const summary = await backupDatabase(envFor(backups, ledger))

    expect(backupObjects.has(summary.key)).toBe(true)
    expect(ledgerObjects.size).toBe(0)
    expect(summary.erasureLedger.deleted).toEqual(['erasures/42/2020-01-01T00:00:00.000Z'])
  })
})

describe('listBackups', () => {
  it('answers newest first and ignores the alert state living beside them', async () => {
    const { bucket, objects } = createFakeBucket()

    objects.set('d1/portfolio-db/portfolio-db-20260701T030700Z.sql', {
      body: 'older',
      uploaded: new Date('2026-07-01T03:07:00.000Z'),
    })
    objects.set('d1/portfolio-db/portfolio-db-20260801T030700Z.sql', {
      body: 'newer',
      uploaded: new Date('2026-08-01T03:07:00.000Z'),
    })
    objects.set('state/alerts.json', { body: '{}', uploaded: new Date() })

    const listed = await listBackups(bucket)

    expect(listed.map((entry) => entry.key)).toEqual([
      'd1/portfolio-db/portfolio-db-20260801T030700Z.sql',
      'd1/portfolio-db/portfolio-db-20260701T030700Z.sql',
    ])
  })
})
