import { describe, expect, it } from 'vitest'
import worker from '../src/index'
import { readLatestReport, writeWeeklyReport } from '../src/weeklyReport'
import { createFakeBucket } from './fakes/bindings'

const REFRESH_TOKEN = 'test-refresh-token-not-a-real-secret'

const ADMIN_TOKEN = 'test-admin-token-not-a-real-secret'

const NOW = new Date('2026-10-19T06:11:00.000Z')

const ALERT_BOOK = {
  'run-failed': {
    firstSeenAt: '2026-10-18T07:00:28.000Z',
    lastNotifiedAt: null,
    occurrences: 2,
  },
}

const PAGES: readonly (readonly Record<string, unknown>[])[] = [
  [
    {
      symbol: 'RUN cron',
      source: 'prices',
      ok: false,
      message: 'the run aborted — The operation was aborted due to timeout',
      at: '2026-10-18T07:00:28.116Z',
    },
  ],
  [
    {
      symbol: 'R2708B.RO',
      source: 'scrape',
      ok: false,
      message: 'yahoo: http: yahoo answered 404 | scrape: http: bvb.ro answered 525',
      at: '2026-10-13T19:00:20.432Z',
    },
  ],
]

const logCms = (asked: URLSearchParams[]): Fetcher =>
  ({
    fetch: (input: string) => {
      const url = new URL(input)
      const page = Number(url.searchParams.get('page'))

      asked.push(url.searchParams)

      return Promise.resolve(
        Response.json({ docs: PAGES[page - 1] ?? [], hasNextPage: page < PAGES.length }),
      )
    },
  }) as unknown as Fetcher

const reportEnv = (bucket: R2Bucket, asked: URLSearchParams[] = []): Env =>
  ({
    BACKUPS: bucket,
    CMS: logCms(asked),
    AGENT_API_KEY: 'agent-key',
    REFRESH_TOKEN,
    ADMIN_TOKEN,
  }) as unknown as Env

const seededBucket = () =>
  createFakeBucket([['state/alerts.json', { body: JSON.stringify(ALERT_BOOK), uploaded: NOW }]])

const call = async (
  method: string,
  token?: string,
  env?: Env,
  header = 'x-admin-token',
): Promise<Response> =>
  worker.fetch(
    new Request('https://portfolio-prices.example.workers.dev/report', {
      method,
      ...(token === undefined ? {} : { headers: { [header]: token } }),
    }) as Parameters<typeof worker.fetch>[0],
    env ?? reportEnv(createFakeBucket().bucket),
    { waitUntil: () => undefined, passThroughOnException: () => undefined } as never,
  )

describe('writeWeeklyReport', () => {
  it('asks the CMS only for the failures of the last seven days, page by page', async () => {
    const asked: URLSearchParams[] = []

    await writeWeeklyReport(reportEnv(seededBucket().bucket, asked), NOW)

    expect(asked.map((search) => search.get('page'))).toEqual(['1', '2'])
    expect(asked[0]?.get('where[ok][equals]')).toBe('false')
    expect(asked[0]?.get('where[at][greater_than_equal]')).toBe('2026-10-12T06:11:00.000Z')
  })

  it('stores the report under the date it was made, with the alert book in it', async () => {
    const { bucket, objects } = seededBucket()
    const { key } = await writeWeeklyReport(reportEnv(bucket), NOW)
    const stored = JSON.parse(objects.get(key)?.body ?? '{}') as Record<string, unknown>

    expect(key).toBe('reports/weekly/2026-10-19.json')
    expect(stored['window']).toEqual({
      from: '2026-10-12T06:11:00.000Z',
      to: '2026-10-19T06:11:00.000Z',
    })
    expect(stored['failedRows']).toBe(2)
    expect(stored['alerts']).toEqual(ALERT_BOOK)
  })

  it('refuses to run without the agent key', async () => {
    const env = {
      ...reportEnv(createFakeBucket().bucket),
      AGENT_API_KEY: undefined,
    } as unknown as Env

    await expect(writeWeeklyReport(env, NOW)).rejects.toThrow('AGENT_API_KEY')
  })
})

describe('readLatestReport', () => {
  it('returns the newest report in the bucket', async () => {
    const { bucket } = createFakeBucket([
      ['reports/weekly/2026-10-19.json', { body: '{"week":"newest"}', uploaded: NOW }],
      ['reports/weekly/2026-10-05.json', { body: '{"week":"oldest"}', uploaded: NOW }],
      ['reports/weekly/2026-10-12.json', { body: '{"week":"middle"}', uploaded: NOW }],
      ['state/alerts.json', { body: '{}', uploaded: NOW }],
    ])

    expect(await readLatestReport(bucket)).toBe('{"week":"newest"}')
  })

  it('is null before the first report', async () => {
    expect(await readLatestReport(createFakeBucket().bucket)).toBeNull()
  })
})

describe('/report', () => {
  it('refuses a caller without the admin token or with only the refresh token', async () => {
    expect((await call('GET')).status).toBe(401)
    expect((await call('POST', 'wrong')).status).toBe(401)
    expect((await call('GET', REFRESH_TOKEN, undefined, 'x-refresh-token')).status).toBe(401)
    expect((await call('POST', REFRESH_TOKEN, undefined, 'x-refresh-token')).status).toBe(401)
  })

  it('answers 404 before the first report', async () => {
    const response = await call('GET', ADMIN_TOKEN)

    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ service: 'portfolio-prices', error: 'no_report' })
  })

  it('builds a report on POST, beats its heartbeat, and serves it on the next GET', async () => {
    const { bucket, objects } = seededBucket()
    const env = reportEnv(bucket)
    const made = await call('POST', ADMIN_TOKEN, env)
    const served = await call('GET', ADMIN_TOKEN, env)
    const body = (await served.json()) as Record<string, unknown>

    expect(made.status).toBe(200)
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('application/json')
    expect(body['failedRows']).toBe(2)
    expect(objects.has('state/last-run/report.json')).toBe(true)
  })

  it('allows only GET and POST', async () => {
    const response = await call('DELETE', ADMIN_TOKEN)

    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('GET, POST')
  })
})
