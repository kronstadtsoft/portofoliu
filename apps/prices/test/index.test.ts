import { beforeEach, describe, expect, it } from 'vitest'
import { JOB_NAMES, recordHeartbeat } from '../src/heartbeat'
import worker from '../src/index'
import { createFakeBucket } from './fakes/bindings'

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

  const beatEveryJob = async (bucket: R2Bucket): Promise<void> => {
    for (const job of JOB_NAMES) {
      await recordHeartbeat(bucket, job, new Date())
    }
  }

  it('fails the check before any run has completed', async () => {
    const { bucket } = createFakeBucket()
    const response = await call(get('/watchdog?case=empty'), envWith({ BACKUPS: bucket }))
    const body = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(503)
    expect(body['status']).toBe('unknown')
  })

  it('passes the check once every cron job has left a heartbeat, without a token', async () => {
    const { bucket } = createFakeBucket()

    await beatEveryJob(bucket)

    const response = await call(get('/watchdog?case=beaten'), envWith({ BACKUPS: bucket }))
    const body = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(200)
    expect(body['status']).toBe('ok')
    expect(body).not.toHaveProperty('lastRun')
  })

  it('passes the check before the first weekly report, and shows the report as unknown', async () => {
    const { bucket } = createFakeBucket()

    await recordHeartbeat(bucket, 'refresh', new Date())
    await recordHeartbeat(bucket, 'backup', new Date())

    const response = await call(get('/watchdog?case=no-report'), envWith({ BACKUPS: bucket }))
    const body = (await response.json()) as { jobs: { job: string; status: string }[] }

    expect(response.status).toBe(200)
    expect(body.jobs.find((job) => job.job === 'report')?.status).toBe('unknown')
  })

  it('fails the check when only the price refresh is beating', async () => {
    const { bucket } = createFakeBucket()

    await recordHeartbeat(bucket, 'refresh', new Date())

    const response = await call(get('/watchdog?case=refresh-only'), envWith({ BACKUPS: bucket }))

    expect(response.status).toBe(503)
  })

  it('answers a repeat check from cache rather than billing another R2 read', async () => {
    const { bucket } = createFakeBucket()

    await beatEveryJob(bucket)

    const env = envWith({ BACKUPS: bucket })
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

    await beatEveryJob(bucket)

    const env = envWith({ BACKUPS: bucket })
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
  it('refuses an anonymous listing', async () => {
    expect((await call(get('/backup'), envWith())).status).toBe(401)
  })

  it('refuses an anonymous run', async () => {
    expect((await call(post('/backup'), envWith())).status).toBe(401)
  })

  it('refuses a caller holding only the refresh token', async () => {
    expect((await call(get('/backup', TOKEN), envWith())).status).toBe(401)
    expect((await call(post('/backup', TOKEN), envWith())).status).toBe(401)
  })

  it('lists what is in the bucket for a caller holding the admin token', async () => {
    const { bucket } = createFakeBucket()
    const response = await call(adminGet('/backup', ADMIN_TOKEN), envWith({ BACKUPS: bucket }))
    const body = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(200)
    expect(body['backups']).toEqual([])
  })

  it('refuses a method it does not implement', async () => {
    const response = await call(
      requestFor('DELETE', '/backup', ADMIN_TOKEN, 'x-admin-token'),
      envWith(),
    )

    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('GET, POST')
  })
})

describe('/housekeeping', () => {
  it('refuses a caller holding only the refresh token', async () => {
    expect((await call(post('/housekeeping', TOKEN), envWith())).status).toBe(401)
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
