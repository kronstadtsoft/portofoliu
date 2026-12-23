import { STRICT_TRANSPORT } from '@portfolio/shared'
import { beforeEach, describe, expect, it } from 'vitest'
import { recordBackupHeartbeat } from '../src/heartbeat'
import worker, { BACKUP_CRON } from '../src/index'
import wranglerSource from '../wrangler.jsonc?raw'
import { createFakeBucket, createFakeMailer } from './fakes/bindings'

const ADMIN_TOKEN = 'test-admin-token-not-a-real-secret'

const ORIGIN = 'https://backup.example.invalid'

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

type WorkerRequest = Parameters<typeof worker.fetch>[0]

const call = async (request: WorkerRequest, env: Env): Promise<Response> =>
  worker.fetch(request, env)

const req = (method: string, path: string, token?: string): WorkerRequest =>
  new Request(`${ORIGIN}${path}`, {
    method,
    ...(token === undefined ? {} : { headers: { 'x-admin-token': token } }),
  }) as WorkerRequest

const envWith = (overrides: Record<string, unknown> = {}): Env =>
  ({
    BACKUPS: createFakeBucket().bucket,
    ERASURE_LEDGER: createFakeBucket().bucket,
    ADMIN_TOKEN,
    ...overrides,
  }) as unknown as Env

describe('portfolio-backup HTTP surface', () => {
  beforeEach(async () => {
    await caches.default.delete(new Request(`${ORIGIN}/watchdog`))
  })

  it('answers anonymous /health and /version', async () => {
    const health = await call(req('GET', '/health'), envWith())
    const version = await call(req('GET', '/version'), envWith({ DEPLOYED_COMMIT: 'abc1234' }))

    expect(health.status).toBe(200)
    expect(await health.json()).toMatchObject({ service: 'portfolio-backup', status: 'ok' })
    expect(version.status).toBe(200)
    expect(version.headers.get('Strict-Transport-Security')).toBe(STRICT_TRANSPORT)
    expect(await version.json()).toEqual({ commit: 'abc1234' })
  })

  it('refuses /backup without a matching X-Admin-Token', async () => {
    expect((await call(req('GET', '/backup'), envWith())).status).toBe(401)
    expect((await call(req('POST', '/backup', 'wrong'), envWith())).status).toBe(401)
    expect(
      (
        await call(
          new Request(`${ORIGIN}/backup`, {
            method: 'GET',
            headers: { 'x-refresh-token': ADMIN_TOKEN },
          }) as WorkerRequest,
          envWith(),
        )
      ).status,
    ).toBe(401)
  })

  it('lists dumps, newest first, on GET /backup with X-Admin-Token and rejects DELETE', async () => {
    const dump = (day: string, body: string): [string, { body: string; uploaded: Date }] => [
      `d1/portfolio-db/${day}.sql`,
      { body, uploaded: new Date(`${day}T03:00:00.000Z`) },
    ]
    const { bucket } = createFakeBucket([dump('2026-12-01', 'old'), dump('2026-12-02', 'newer')])
    const listed = await call(req('GET', '/backup', ADMIN_TOKEN), envWith({ BACKUPS: bucket }))
    const refused = await call(req('DELETE', '/backup', ADMIN_TOKEN), envWith({ BACKUPS: bucket }))

    expect(listed.status).toBe(200)
    expect(await listed.json()).toEqual({
      service: 'portfolio-backup',
      backups: [
        {
          key: 'd1/portfolio-db/2026-12-02.sql',
          bytes: 5,
          uploaded: '2026-12-02T03:00:00.000Z',
        },
        {
          key: 'd1/portfolio-db/2026-12-01.sql',
          bytes: 3,
          uploaded: '2026-12-01T03:00:00.000Z',
        },
      ],
    })
    expect(refused.status).toBe(405)
    expect(refused.headers.get('allow')).toBe('GET, POST')
  })

  it('reports 503 unknown before any backup beat, then 200 ok after a beat', async () => {
    const { bucket } = createFakeBucket()
    const before = await call(req('GET', '/watchdog'), envWith({ BACKUPS: bucket }))

    expect(before.status).toBe(503)

    await caches.default.delete(new Request(`${ORIGIN}/watchdog`))
    await recordBackupHeartbeat(bucket, new Date())

    const after = await call(req('GET', '/watchdog'), envWith({ BACKUPS: bucket }))
    const body = (await after.json()) as { status: string; jobs: { job: string; status: string }[] }

    expect(after.status).toBe(200)
    expect(body.status).toBe('ok')
    expect(body.jobs[0]).toMatchObject({ job: 'backup', status: 'ok' })
  })
})

describe('portfolio-backup cron dispatch', () => {
  it('matches the cron declared in wrangler.jsonc', () => {
    expect(declaredCrons).toEqual([BACKUP_CRON])
  })

  it('alerts on scheduled backup failure without letting a missing ALERT_TO mask the error', async () => {
    const { bucket } = createFakeBucket()
    const mailer = createFakeMailer()
    const tasks: Promise<unknown>[] = []

    await worker.scheduled(
      { cron: BACKUP_CRON, scheduledTime: Date.now() } as unknown as Parameters<
        typeof worker.scheduled
      >[0],
      envWith({
        BACKUPS: bucket,
        EMAIL: mailer.binding,
        ALERT_FROM: 'alerts@example.invalid',
        ALERT_TO: 'owner@example.invalid',
      }),
      {
        waitUntil: (task: Promise<unknown>) => tasks.push(task),
        passThroughOnException: () => undefined,
      } as unknown as ExecutionContext,
    )

    expect(tasks).toHaveLength(1)
    await expect(tasks[0]).rejects.toThrow('CF_ACCOUNT_ID')
    expect(mailer.sent[0]?.subject).toContain('backup')
  })
})
