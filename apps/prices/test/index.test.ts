import { MARKET_LATEST_PATH, STRICT_TRANSPORT } from '@portfolio/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordHeartbeat, STALE_AFTER_MS } from '../src/heartbeat'
import worker from '../src/index'
import { createFakeBucket, createFakeMailer } from './fakes/bindings'

afterEach(() => {
  vi.unstubAllGlobals()
})

const TOKEN = 'test-refresh-token-not-a-real-secret'

const ADMIN_TOKEN = 'test-admin-token-not-a-real-secret'

const ORIGIN = 'https://portfolio-prices.example.workers.dev'

const unreachableCms = {
  fetch: () => Promise.reject(new Error('the CMS binding is unreachable in this test')),
} as unknown as Fetcher

const envWith = (overrides: Record<string, unknown> = {}): Env =>
  ({
    CMS: unreachableCms,
    AGENT_API_KEY: 'agent-key',
    REFRESH_TOKEN: TOKEN,
    ADMIN_TOKEN,
    ...overrides,
  }) as unknown as Env

type WorkerRequest = Parameters<typeof worker.fetch>[0]

const requestFor = (
  method: string,
  path: string,
  token?: string,
  header = 'x-refresh-token',
): WorkerRequest =>
  new Request(`${ORIGIN}${path}`, {
    method,
    ...(token === undefined ? {} : { headers: { [header]: token } }),
  }) as WorkerRequest

const get = (path: string, token?: string): WorkerRequest => requestFor('GET', path, token)

const post = (path: string, token?: string): WorkerRequest => requestFor('POST', path, token)

const adminGet = (path: string, token?: string): WorkerRequest =>
  requestFor('GET', path, token, 'x-admin-token')

const adminPost = (path: string, token?: string): WorkerRequest =>
  requestFor('POST', path, token, 'x-admin-token')

const contextKeeping = (waits: Promise<unknown>[]): ExecutionContext =>
  ({
    waitUntil: (promise: Promise<unknown>) => {
      waits.push(promise)
    },
    passThroughOnException: () => undefined,
  }) as unknown as ExecutionContext

const call = async (request: WorkerRequest, env: Env): Promise<Response> =>
  worker.fetch(request, env, contextKeeping([]))

describe('GET /', () => {
  it('tells an anonymous caller only that the service is alive', async () => {
    const response = await call(get('/'), envWith())
    const body = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(200)
    expect(Object.keys(body).sort()).toEqual(['service', 'status', 'time'])
    expect(body['status']).toBe('ok')
  })

  it('leaks neither the base currency nor the last run', async () => {
    const body = (await (await call(get('/'), envWith())).json()) as Record<string, unknown>

    expect(body).not.toHaveProperty('baseCurrency')
    expect(body).not.toHaveProperty('lastRun')
    expect(body).not.toHaveProperty('lastRunError')
  })

  it('says the same little thing on /health', async () => {
    const body = (await (await call(get('/health'), envWith())).json()) as Record<string, unknown>

    expect(Object.keys(body).sort()).toEqual(['service', 'status', 'time'])
  })

  it('names the commit the deploy stamped on /version', async () => {
    const response = await call(get('/version'), envWith({ DEPLOYED_COMMIT: 'abc1234' }))

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('Strict-Transport-Security')).toBe(STRICT_TRANSPORT)
    expect(await response.json()).toEqual({ commit: 'abc1234' })
  })

  it('answers /version with a null commit when the deploy did not stamp one', async () => {
    expect(await (await call(get('/version'), envWith())).json()).toEqual({ commit: null })
  })

  it('opens the last run up to a caller holding the admin token', async () => {
    const body = (await (await call(adminGet('/', ADMIN_TOKEN), envWith())).json()) as Record<
      string,
      unknown
    >

    expect(body).toHaveProperty('lastRun')
    expect(body).toHaveProperty('lastRunError')
  })

  it('stays minimal for a caller holding only the refresh token', async () => {
    const body = (await (await call(get('/', TOKEN), envWith())).json()) as Record<string, unknown>

    expect(body).not.toHaveProperty('lastRun')
  })

  it('stays minimal for a wrong token', async () => {
    const body = (await (await call(adminGet('/', 'wrong'), envWith())).json()) as Record<
      string,
      unknown
    >

    expect(body).not.toHaveProperty('lastRun')
  })

  it('stays minimal when the admin secret was never installed', async () => {
    const env = envWith({ ADMIN_TOKEN: undefined })
    const body = (await (await call(adminGet('/', ''), env)).json()) as Record<string, unknown>

    expect(body).not.toHaveProperty('lastRun')
  })
})

describe('/refresh', () => {
  it('refuses a GET even with a valid token', async () => {
    const response = await call(get('/refresh', TOKEN), envWith())

    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('POST')
  })

  it('rejects a POST carrying no token', async () => {
    const response = await call(post('/refresh'), envWith())

    expect(response.status).toBe(401)
  })

  it('rejects a POST carrying only the admin token', async () => {
    const response = await call(adminPost('/refresh', ADMIN_TOKEN), envWith())

    expect(response.status).toBe(401)
  })

  it('rejects a POST carrying the wrong token', async () => {
    const response = await call(post('/refresh', 'wrong'), envWith())

    expect(response.status).toBe(401)
  })

  it('rejects a token that only prefixes the real one', async () => {
    const response = await call(post('/refresh', TOKEN.slice(0, -1)), envWith())

    expect(response.status).toBe(401)
  })

  it('rejects every token when the secret is not installed', async () => {
    const env = envWith({ REFRESH_TOKEN: undefined })

    expect((await call(post('/refresh', ''), env)).status).toBe(401)
    expect((await call(post('/refresh', 'anything'), env)).status).toBe(401)
  })

  it('rejects every token when the secret is installed empty', async () => {
    const env = envWith({ REFRESH_TOKEN: '' })

    expect((await call(post('/refresh', ''), env)).status).toBe(401)
  })

  it('runs and reports a bad gateway when the CMS cannot be reached', async () => {
    const response = await call(post('/refresh', TOKEN), envWith())
    const body = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(502)
    expect(body['error']).toBe('refresh_failed')
  })

  it('hands the run to waitUntil, so a caller that leaves does not cancel it', async () => {
    const waits: Promise<unknown>[] = []

    await worker.fetch(post('/refresh', TOKEN), envWith(), contextKeeping(waits))

    expect(waits).toHaveLength(1)
    await expect(waits[0]).resolves.toBeUndefined()
  })

  const memberPost = (body: string): WorkerRequest =>
    new Request(`${ORIGIN}/refresh`, {
      method: 'POST',
      headers: { 'x-refresh-token': TOKEN, 'content-type': 'application/json' },
      body,
    }) as WorkerRequest

  it.each(['{"owner":0}', '{"owner":"7"}', '{"owner":1.5}', 'not json', '{}'])(
    'refuses a refresh scoped to %s',
    async (body) => {
      const response = await call(memberPost(body), envWith())

      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ error: 'bad_owner' })
    },
  )

  it('answers a member at once while a fleet run is still going', async () => {
    let release = (): void => undefined
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const hanging = {
      fetch: async () => {
        await held

        throw new Error('the CMS binding is unreachable in this test')
      },
    } as unknown as Fetcher
    const waits: Promise<unknown>[] = []
    const env = envWith({ CMS: hanging })
    const fleet = worker.fetch(post('/refresh', TOKEN), env, contextKeeping(waits))
    const member = await call(memberPost('{"owner":7}'), env)

    expect(member.status).toBe(202)
    expect(await member.json()).toMatchObject({ status: 'running' })

    release()
    expect((await fleet).status).toBe(502)
    await Promise.all(waits)
  })

  it('returns HTTP 207 when held symbols are deferred by scheduling caps', async () => {
    const symbols = Array.from(
      { length: 101 },
      (_, index) => `DEF${String(index).padStart(3, '0')}`,
    )
    const nowIso = new Date().toISOString()
    const tradeUnix = Math.floor(Date.now() / 1000)

    vi.stubGlobal('fetch', (input: unknown) => {
      if (String(input).startsWith('https://query1.finance.yahoo.com/')) {
        return Promise.resolve(
          Response.json({
            chart: {
              result: [
                {
                  meta: {
                    currency: 'USD',
                    regularMarketTime: tradeUnix,
                    regularMarketPrice: 10,
                  },
                },
              ],
            },
          }),
        )
      }

      return Promise.resolve(new Response('not found', { status: 404 }))
    })

    const cms: Pick<Fetcher, 'fetch'> = {
      fetch: (input, init) => {
        const url = new URL(typeof input === 'string' ? input : input.toString())

        if (init?.method === 'POST' || init?.method === 'PATCH') {
          const body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>
          const bulkIds = url.searchParams.get('where[id][in]')

          if (init.method === 'PATCH' && bulkIds !== null) {
            return Promise.resolve(
              Response.json({
                docs: bulkIds
                  .split(',')
                  .filter(Boolean)
                  .map((id) => ({ id: Number(id), ...body })),
                errors: [],
              }),
            )
          }

          return Promise.resolve(Response.json({ doc: { id: 1, ...body } }))
        }

        if (url.pathname === '/api/user-settings') {
          return Promise.resolve(
            Response.json({
              docs: [
                {
                  id: 1,
                  owner: { id: 1, email: 'a@example.invalid', status: 'active' },
                  baseCurrency: 'USD',
                  priceStaleAfterMinutes: 120,
                  fxStaleAfterHours: 36,
                  manualValueStaleAfterDays: 180,
                },
              ],
            }),
          )
        }

        if (url.pathname === '/api/holdings') {
          return Promise.resolve(
            Response.json({
              docs: symbols.map((symbol, index) => ({
                id: index + 1,
                owner: 1,
                kind: 'stock',
                valuation: 'price-feed',
                symbol,
                quantity: 1,
                closedAt: null,
              })),
            }),
          )
        }

        if (url.pathname === MARKET_LATEST_PATH) {
          return Promise.resolve(
            Response.json({
              prices: symbols.map((symbol, index) => ({
                id: index + 1,
                symbol,
                price: 10,
                currency: 'USD',
                source: 'yahoo',
                fetchedAt: nowIso,
                checkedAt: nowIso,
              })),
              fxRates: [],
            }),
          )
        }

        return Promise.resolve(Response.json({ docs: [] }))
      },
    }

    const { bucket } = createFakeBucket()
    const response = await call(post('/refresh', TOKEN), envWith({ CMS: cms, OPS: bucket }))
    const summary = (await response.json()) as {
      deferredHeldCount: number
      errors: readonly string[]
    }

    expect(summary.deferredHeldCount).toBe(1)
    expect(summary.errors).toEqual([])
    expect(response.status).toBe(207)
  })

  it('names the missing secret rather than failing obscurely', async () => {
    const env = envWith({ AGENT_API_KEY: undefined })
    const response = await call(post('/refresh', TOKEN), env)
    const body = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(502)
    expect(String(body['message'])).toContain('AGENT_API_KEY')
  })
})

describe('/watchdog', () => {
  beforeEach(async () => {
    await caches.default.delete(new Request(`${ORIGIN}/watchdog`))
  })

  const backupFetcher = (lastRunAt: string | null): Fetcher =>
    ({
      fetch: () =>
        Promise.resolve(
          Response.json({
            service: 'portfolio-backup',
            status: lastRunAt === null ? 'unknown' : 'ok',
            jobs: [{ job: 'backup', status: lastRunAt === null ? 'unknown' : 'ok', lastRunAt }],
          }),
        ),
    }) as unknown as Fetcher

  const beatLocalJobs = async (bucket: R2Bucket): Promise<void> => {
    await recordHeartbeat(bucket, 'refresh', new Date())
    await recordHeartbeat(bucket, 'housekeeping', new Date())
    await recordHeartbeat(bucket, 'report', new Date())
  }

  it('fails the check before any run has completed', async () => {
    const { bucket } = createFakeBucket()
    const response = await call(
      get('/watchdog?case=empty'),
      envWith({ OPS: bucket, BACKUP: backupFetcher(null) }),
    )
    const body = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(503)
    expect(body['status']).toBe('unknown')
  })

  it('passes the check once every cron job has left a heartbeat, without a token', async () => {
    const { bucket } = createFakeBucket()

    await beatLocalJobs(bucket)

    const response = await call(
      get('/watchdog?case=beaten'),
      envWith({ OPS: bucket, BACKUP: backupFetcher(new Date().toISOString()) }),
    )
    const body = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(200)
    expect(body['status']).toBe('ok')
    expect(body).not.toHaveProperty('lastRun')
  })

  it('passes the check before the first weekly report, and shows the report as unknown', async () => {
    const { bucket } = createFakeBucket()

    await recordHeartbeat(bucket, 'refresh', new Date())
    await recordHeartbeat(bucket, 'housekeeping', new Date())

    const response = await call(
      get('/watchdog?case=no-report'),
      envWith({ OPS: bucket, BACKUP: backupFetcher(new Date().toISOString()) }),
    )
    const body = (await response.json()) as { jobs: { job: string; status: string }[] }

    expect(response.status).toBe(200)
    expect(body.jobs.find((job) => job.job === 'report')?.status).toBe('unknown')
    expect(body.jobs.find((job) => job.job === 'housekeeping')?.status).toBe('ok')
  })

  it('returns 200 ok on first deploy before housekeeping has run once, showing housekeeping as unknown', async () => {
    const { bucket } = createFakeBucket()

    await recordHeartbeat(bucket, 'refresh', new Date())
    await recordHeartbeat(bucket, 'report', new Date())

    const response = await call(
      get('/watchdog?case=no-housekeeping'),
      envWith({ OPS: bucket, BACKUP: backupFetcher(new Date().toISOString()) }),
    )
    const body = (await response.json()) as {
      status: string
      jobs: { job: string; status: string }[]
    }

    expect(response.status).toBe(200)
    expect(body.status).toBe('ok')
    expect(body.jobs.find((job) => job.job === 'housekeeping')?.status).toBe('unknown')
  })

  it('returns 503 stale once a housekeeping heartbeat exists and goes past 26h', async () => {
    const { bucket } = createFakeBucket()
    const staleAt = new Date(Date.now() - STALE_AFTER_MS.housekeeping - 60_000)

    await recordHeartbeat(bucket, 'refresh', new Date())
    await recordHeartbeat(bucket, 'housekeeping', staleAt)
    await recordHeartbeat(bucket, 'report', new Date())

    const response = await call(
      get('/watchdog?case=stale-housekeeping'),
      envWith({ OPS: bucket, BACKUP: backupFetcher(new Date().toISOString()) }),
    )
    const body = (await response.json()) as {
      status: string
      jobs: { job: string; status: string }[]
    }

    expect(response.status).toBe(503)
    expect(body.status).toBe('stale')
    expect(body.jobs.find((job) => job.job === 'housekeeping')?.status).toBe('stale')
  })

  it('fails the check when only the price refresh is beating', async () => {
    const { bucket } = createFakeBucket()

    await recordHeartbeat(bucket, 'refresh', new Date())

    const response = await call(
      get('/watchdog?case=refresh-only'),
      envWith({ OPS: bucket, BACKUP: backupFetcher(null) }),
    )

    expect(response.status).toBe(503)
  })

  it('answers a repeat check from cache rather than billing another R2 read', async () => {
    const { bucket } = createFakeBucket()

    await beatLocalJobs(bucket)

    const env = envWith({ OPS: bucket, BACKUP: backupFetcher(new Date().toISOString()) })
    const path = '/watchdog?case=cached'
    const first = await call(get(path), env)

    expect(first.headers.get('cache-control')).toBe('public, max-age=60')

    const reads = bucket.get
    let after = 0

    Object.assign(bucket, {
      get: (key: string) => {
        after += 1

        return reads.call(bucket, key)
      },
    })

    expect((await call(get(path), env)).status).toBe(200)
    expect(after).toBe(0)
  })

  it('normalizes query parameters so ?a=1 and ?b=2 hit the same edge cache entry', async () => {
    const { bucket } = createFakeBucket()

    await beatLocalJobs(bucket)

    const env = envWith({ OPS: bucket, BACKUP: backupFetcher(new Date().toISOString()) })
    const first = await call(get('/watchdog?a=1'), env)

    expect(first.status).toBe(200)

    const reads = bucket.get
    let after = 0

    Object.assign(bucket, {
      get: (key: string) => {
        after += 1

        return reads.call(bucket, key)
      },
    })

    const second = await call(get('/watchdog?b=2'), env)

    expect(second.status).toBe(200)
    expect(after).toBe(0)
  })
})

describe('/backup', () => {
  it('is no longer served by portfolio-prices (moved to portfolio-backup)', async () => {
    expect((await call(adminGet('/backup', ADMIN_TOKEN), envWith())).status).toBe(404)
    expect((await call(adminPost('/backup', ADMIN_TOKEN), envWith())).status).toBe(404)
  })
})

describe('/housekeeping', () => {
  it('refuses a caller holding only the refresh token', async () => {
    expect((await call(post('/housekeeping', TOKEN), envWith())).status).toBe(401)
  })

  it('stamps the housekeeping heartbeat and clears prior failure alerts when all chores succeed', async () => {
    const { bucket, objects } = createFakeBucket([
      [
        'state/alerts.json',
        {
          body: JSON.stringify({
            'housekeeping-failed': {
              firstSeenAt: '2026-08-01T03:07:00.000Z',
              lastNotifiedAt: '2026-08-01T03:07:00.000Z',
              occurrences: 1,
            },
          }),
          uploaded: new Date(),
        },
      ],
    ])
    const mailer = createFakeMailer()
    const cms = {
      fetch: () => Promise.resolve(Response.json({ ok: true })),
    } as unknown as Fetcher
    const response = await call(
      adminPost('/housekeeping', ADMIN_TOKEN),
      envWith({
        CMS: cms,
        OPS: bucket,
        EMAIL: mailer.binding,
        ALERT_FROM: 'alerts@example.invalid',
        ALERT_TO: 'owner@example.invalid',
      }),
    )

    expect(response.status).toBe(200)
    expect(objects.has('state/last-run/housekeeping.json')).toBe(true)
    expect(mailer.sent.map((mail) => mail.subject)).toEqual([
      '[portofoliu] recovered — housekeeping-failed',
    ])
  })

  it('returns 207 on partial chore failure and 502 when all chores fail without stamping the heartbeat', async () => {
    const { bucket, objects } = createFakeBucket()
    const mailer = createFakeMailer()
    const partialCms = {
      fetch: (url: string) =>
        Promise.resolve(
          new URL(url).pathname === '/api/market/thin'
            ? new Response('db down', { status: 503 })
            : Response.json({ ok: true }),
        ),
    } as unknown as Fetcher
    const partial = await call(
      adminPost('/housekeeping', ADMIN_TOKEN),
      envWith({
        CMS: partialCms,
        OPS: bucket,
        EMAIL: mailer.binding,
        ALERT_FROM: 'alerts@example.invalid',
        ALERT_TO: 'owner@example.invalid',
      }),
    )

    expect(partial.status).toBe(207)
    expect(objects.has('state/last-run/housekeeping.json')).toBe(false)
    expect(mailer.sent.map((mail) => mail.subject)).toEqual([
      '[portofoliu] daily housekeeping failed',
    ])

    const allFail = await call(
      adminPost('/housekeeping', ADMIN_TOKEN),
      envWith({
        CMS: unreachableCms,
        OPS: bucket,
        EMAIL: mailer.binding,
        ALERT_FROM: 'alerts@example.invalid',
        ALERT_TO: 'owner@example.invalid',
      }),
    )

    expect(allFail.status).toBe(502)
    expect(objects.has('state/last-run/housekeeping.json')).toBe(false)
  })
})

describe('routing', () => {
  it('answers 404 with the path it did not recognise', async () => {
    const response = await call(get('/nope'), envWith())
    const body = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(404)
    expect(body['path']).toBe('/nope')
  })
})
