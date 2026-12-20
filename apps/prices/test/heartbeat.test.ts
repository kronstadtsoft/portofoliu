import { describe, expect, it } from 'vitest'
import {
  heartbeatKey,
  JOB_NAMES,
  judge,
  judgeJob,
  readWatchdog,
  recordHeartbeat,
  STALE_AFTER_MS,
} from '../src/heartbeat'
import { createFakeBucket } from './fakes/bindings'

const NOW = new Date('2026-08-01T03:07:00.000Z')

const ago = (ms: number): string => new Date(NOW.getTime() - ms).toISOString()

const fresh = new Map([
  ['refresh', ago(0)],
  ['backup', ago(0)],
  ['housekeeping', ago(0)],
  ['report', ago(0)],
] as const)

describe('judgeJob', () => {
  it('is unknown before the job has ever completed', () => {
    const verdict = judgeJob('refresh', null, NOW)

    expect(verdict.status).toBe('unknown')
    expect(verdict.lastRunAt).toBeNull()
  })

  it('is ok while the job is landing inside its window', () => {
    expect(judgeJob('refresh', ago(STALE_AFTER_MS.refresh - 1000), NOW).status).toBe('ok')
  })

  it('goes stale once enough ticks have been missed', () => {
    const verdict = judgeJob('refresh', ago(STALE_AFTER_MS.refresh + 1000), NOW)

    expect(verdict.status).toBe('stale')
    expect(verdict.ageSeconds).toBeGreaterThan(verdict.staleAfterSeconds)
  })

  it('treats an unreadable heartbeat as unknown rather than as fresh', () => {
    expect(judgeJob('refresh', 'not a date', NOW).status).toBe('unknown')
  })

  it('gives the nightly backup a budget of its own, wider than the refresh', () => {
    expect(STALE_AFTER_MS.backup).toBeGreaterThan(STALE_AFTER_MS.refresh)
    expect(judgeJob('backup', ago(2 * 60 * 60 * 1000), NOW).status).toBe('ok')
    expect(judgeJob('backup', ago(STALE_AFTER_MS.backup + 1000), NOW).status).toBe('stale')
  })

  it('lets the weekly report go a week and a day before it is stale', () => {
    const day = 24 * 60 * 60 * 1000

    expect(judgeJob('report', ago(7 * day + 6 * 60 * 60 * 1000), NOW).status).toBe('ok')
    expect(judgeJob('report', ago(8 * day + 1000), NOW).status).toBe('stale')
  })

  it('does not judge the backup by the refresh budget', () => {
    expect(judgeJob('refresh', ago(3 * 60 * 60 * 1000), NOW).status).toBe('stale')
  })
})

describe('judge', () => {
  it('watches every job the worker schedules', () => {
    expect(judge(fresh, NOW).jobs.map((job) => job.job)).toEqual([...JOB_NAMES])
  })

  it('is ok only while every job is inside its own window', () => {
    expect(judge(fresh, NOW).status).toBe('ok')
  })

  it('reports the worst status, so a dead backup cron cannot hide behind a live refresh', () => {
    const verdict = judge(new Map([['refresh', ago(0)]] as const), NOW)

    expect(verdict.status).toBe('unknown')
    expect(verdict.jobs.find((job) => job.job === 'refresh')?.status).toBe('ok')
  })

  it('lists the weekly report but does not fail the check on it', () => {
    const day = 24 * 60 * 60 * 1000
    const verdict = judge(
      new Map([
        ['refresh', ago(0)],
        ['backup', ago(0)],
        ['housekeeping', ago(0)],
        ['report', ago(9 * day)],
      ] as const),
      NOW,
    )

    expect(verdict.status).toBe('ok')
    expect(verdict.jobs.find((job) => job.job === 'report')?.status).toBe('stale')
  })

  it('treats missing housekeeping as first-deploy bootstrap grace while failing stale housekeeping past 26h', () => {
    const missing = judge(
      new Map([
        ['refresh', ago(0)],
        ['backup', ago(0)],
        ['report', ago(0)],
      ] as const),
      NOW,
    )
    const stale = judge(
      new Map([
        ['refresh', ago(0)],
        ['backup', ago(0)],
        ['housekeeping', ago(STALE_AFTER_MS.housekeeping + 1000)],
        ['report', ago(0)],
      ] as const),
      NOW,
    )

    expect(missing.status).toBe('ok')
    expect(missing.jobs.find((job) => job.job === 'housekeeping')?.status).toBe('unknown')
    expect(stale.status).toBe('stale')
    expect(stale.jobs.find((job) => job.job === 'housekeeping')?.status).toBe('stale')
  })

  it('prefers a stale job to an unknown one, because stale is the actionable one', () => {
    const verdict = judge(new Map([['backup', ago(STALE_AFTER_MS.backup + 1000)]] as const), NOW)

    expect(verdict.status).toBe('stale')
  })

  it('carries no portfolio data at all', () => {
    const verdict = judge(fresh, NOW)

    expect(Object.keys(verdict).sort()).toEqual(['jobs', 'service', 'status'])
    expect(Object.keys(verdict.jobs[0] ?? {}).sort()).toEqual([
      'ageSeconds',
      'job',
      'lastRunAt',
      'staleAfterSeconds',
      'status',
    ])
  })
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

describe('the heartbeat round trip', () => {
  it('reads back local heartbeats from OPS and the backup heartbeat from the backup worker', async () => {
    const { bucket, objects } = createFakeBucket()

    await recordHeartbeat(bucket, 'refresh', NOW)
    await recordHeartbeat(bucket, 'housekeeping', NOW)
    await recordHeartbeat(bucket, 'report', NOW)

    const verdict = await readWatchdog(bucket, NOW, backupFetcher(NOW.toISOString()))

    expect(verdict.status).toBe('ok')
    expect(verdict.jobs.every((job) => job.lastRunAt === NOW.toISOString())).toBe(true)
    expect([...objects.keys()].sort()).toEqual(
      [heartbeatKey('refresh'), heartbeatKey('housekeeping'), heartbeatKey('report')].sort(),
    )
  })

  it('does not let one job stamp another job as alive', async () => {
    const { bucket } = createFakeBucket()

    await recordHeartbeat(bucket, 'refresh', NOW)

    const verdict = await readWatchdog(bucket, NOW, backupFetcher(null))

    expect(verdict.status).not.toBe('ok')
    expect(verdict.jobs.find((job) => job.job === 'backup')?.status).toBe('unknown')
  })

  it('fails closed when the backup worker binding is unreachable', async () => {
    const { bucket } = createFakeBucket()
    const failingBackup = {
      fetch: () => Promise.reject(new Error('backup worker down')),
    } as unknown as Fetcher

    await recordHeartbeat(bucket, 'refresh', NOW)

    const verdict = await readWatchdog(bucket, NOW, failingBackup)

    expect(verdict.status).toBe('unknown')
    expect(verdict.jobs.find((job) => job.job === 'backup')?.status).toBe('unknown')
  })

  it('is unknown against an empty bucket', async () => {
    const { bucket } = createFakeBucket()

    expect((await readWatchdog(bucket, NOW)).status).toBe('unknown')
  })
})
