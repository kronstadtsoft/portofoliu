import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../src/index'
import { CRON_JOBS } from '../src/jobs'
import wranglerSource from '../wrangler.jsonc?raw'
import { createFakeBucket, createFakeMailer, type FakeMailer } from './fakes/bindings'
import { yearsOfRates } from './fakes/frankfurter'

interface WranglerConfig {
  readonly triggers?: { readonly crons?: readonly string[] }
}

const withoutComments = (source: string): string =>
  source
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n')

const declaredCrons: readonly string[] =
  (JSON.parse(withoutComments(wranglerSource)) as WranglerConfig).triggers?.crons ?? []

const tick = async (
  cron: string,
  env: Env,
): Promise<{ readonly tasks: readonly Promise<unknown>[] }> => {
  const tasks: Promise<unknown>[] = []
  const controller = { cron, scheduledTime: Date.parse('2026-08-01T03:07:00.000Z') }
  const ctx = {
    waitUntil: (task: Promise<unknown>) => {
      tasks.push(task)
    },
    passThroughOnException: () => undefined,
  }

  await worker.scheduled(
    controller as unknown as Parameters<typeof worker.scheduled>[0],
    env,
    ctx as unknown as ExecutionContext,
  )

  return { tasks }
}

const alertingEnv = (): {
  env: Env
  mailer: FakeMailer
  objects: Map<string, { readonly body: string; readonly uploaded: Date }>
} => {
  const { bucket, objects } = createFakeBucket()
  const mailer = createFakeMailer()

  return {
    env: {
      OPS: bucket,
      EMAIL: mailer.binding,
      ALERT_FROM: 'alerts@example.invalid',
      ALERT_TO: 'owner@example.invalid',
    } as unknown as Env,
    mailer,
    objects,
  }
}

describe('the cron dispatch table', () => {
  it('reads the triggers it is checking against', () => {
    expect(declaredCrons.length).toBeGreaterThan(0)
  })

  it('has one entry for every cron declared in wrangler.jsonc, and no others', () => {
    expect(Object.keys(CRON_JOBS).sort()).toEqual([...declaredCrons].sort())
  })

  it('gives every cron a unique job name', () => {
    const named = Object.values(CRON_JOBS).map((job) => job.name)

    expect(named.sort()).toEqual(['housekeeping', 'refresh', 'report'])
    expect(new Set(named).size).toBe(named.length)
  })
})

const RATES = yearsOfRates({ USD: 1.1 })

describe('scheduled', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', () => Promise.resolve(Response.json(RATES)))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('asks the CMS for the daily chores on the 03:07 UTC cron and records the housekeeping heartbeat on success', async () => {
    const { env, mailer, objects } = alertingEnv()
    const asked: string[] = []
    const cms = {
      fetch: (url: string) => {
        asked.push(new URL(url).pathname)
        return Promise.resolve(Response.json({ deleted: 0 }))
      },
    }
    const { tasks } = await tick('7 3 * * *', {
      ...env,
      AGENT_API_KEY: 'agent-key',
      CMS: cms,
    } as unknown as Env)

    expect(tasks).toHaveLength(1)
    await expect(tasks[0]).resolves.toBeUndefined()
    expect(asked).toEqual([
      '/api/erasure-ledger/replay',
      '/api/price-fetch-log/prune',
      '/api/market/thin',
      '/api/account-retention/purge',
      '/api/api-keys/prune',
      '/api/market-history',
      '/api/market-history',
      '/api/holdings',
      '/api/price-history',
    ])
    expect(objects.has('state/last-run/housekeeping.json')).toBe(true)
    expect(mailer.sent).toHaveLength(0)
  })

  it('alerts and throws without stamping the heartbeat when a housekeeping chore fails with HTTP 503', async () => {
    const { env, mailer, objects } = alertingEnv()
    const cms = {
      fetch: (url: string) => {
        const path = new URL(url).pathname
        return Promise.resolve(
          path === '/api/market/thin'
            ? new Response('{"errors":["db unavailable"]}', { status: 503 })
            : Response.json({ ok: true }),
        )
      },
    }
    const { tasks } = await tick('7 3 * * *', {
      ...env,
      AGENT_API_KEY: 'agent-key',
      CMS: cms,
    } as unknown as Env)

    expect(tasks).toHaveLength(1)
    await expect(tasks[0]).rejects.toThrow(/market data thinning/)
    expect(objects.has('state/last-run/housekeeping.json')).toBe(false)
    expect(mailer.sent).toHaveLength(1)
    expect(mailer.sent[0]?.subject).toContain('daily housekeeping failed')
    expect(mailer.sent[0]?.text).toContain('market data thinning')
  })

  it('alerts and throws when a housekeeping chore answers HTTP 207 partial failure, and recovers on a clean run', async () => {
    const { env, mailer, objects } = alertingEnv()
    let replayStatus = 207
    const cms = {
      fetch: (url: string) => {
        const path = new URL(url).pathname
        if (path === '/api/erasure-ledger/replay' && replayStatus !== 200) {
          return Promise.resolve(Response.json({ failed: 1 }, { status: replayStatus }))
        }

        return Promise.resolve(Response.json({ ok: true }))
      },
    }
    const wiredEnv = { ...env, AGENT_API_KEY: 'agent-key', CMS: cms } as unknown as Env
    const failedTick = await tick('7 3 * * *', wiredEnv)

    await expect(failedTick.tasks[0]).rejects.toThrow(/erasure replay \(HTTP 207\)/)
    expect(objects.has('state/last-run/housekeeping.json')).toBe(false)
    expect(mailer.sent.map((mail) => mail.subject)).toEqual([
      '[portofoliu] daily housekeeping failed',
    ])

    replayStatus = 200
    const cleanTick = await tick('7 3 * * *', wiredEnv)

    await expect(cleanTick.tasks[0]).resolves.toBeUndefined()
    expect(objects.has('state/last-run/housekeeping.json')).toBe(true)
    expect(mailer.sent.map((mail) => mail.subject)).toEqual([
      '[portofoliu] daily housekeeping failed',
      '[portofoliu] recovered — housekeeping-failed',
    ])
  })

  it('stores the weekly report and its heartbeat on the Monday cron', async () => {
    const { bucket, objects } = createFakeBucket()
    const cms = {
      fetch: () => Promise.resolve(Response.json({ docs: [], hasNextPage: false })),
    }
    const { tasks } = await tick('11 6 * * 1', {
      OPS: bucket,
      AGENT_API_KEY: 'agent-key',
      CMS: cms,
    } as unknown as Env)

    expect(tasks).toHaveLength(1)
    await tasks[0]

    const keys = [...objects.keys()]

    expect(keys.filter((key) => key.startsWith('reports/weekly/'))).toHaveLength(1)
    expect(keys).toContain('state/last-run/report.json')
  })

  it('starts nothing at all for a cron no job claims', async () => {
    const { env, mailer } = alertingEnv()
    const { tasks } = await tick('0 4 * * *', env)

    expect(tasks).toHaveLength(0)
    expect(mailer.sent).toHaveLength(0)
  })
})
