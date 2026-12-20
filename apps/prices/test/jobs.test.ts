import { describe, expect, it } from 'vitest'
import worker from '../src/index'
import { CRON_JOBS } from '../src/jobs'
import wranglerSource from '../wrangler.jsonc?raw'
import { createFakeBucket, createFakeMailer, type FakeMailer } from './fakes/bindings'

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

const alertingEnv = (): { env: Env; mailer: FakeMailer } => {
  const { bucket } = createFakeBucket()
  const mailer = createFakeMailer()

  return {
    env: {
      OPS: bucket,
      EMAIL: mailer.binding,
      ALERT_FROM: 'alerts@example.invalid',
      ALERT_TO: 'owner@example.invalid',
    } as unknown as Env,
    mailer,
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

describe('scheduled', () => {
  it('asks the CMS for the daily chores on the 03:07 UTC cron without running a D1 backup', async () => {
    const { env, mailer } = alertingEnv()
    const asked: string[] = []
    const cms = {
      fetch: (url: string) => {
        asked.push(new URL(url).pathname)
        return Promise.resolve(new Response('{"errors":[]}', { status: 503 }))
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
    ])
    expect(mailer.sent).toHaveLength(0)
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
