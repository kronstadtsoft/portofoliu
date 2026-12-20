import { describe, expect, it } from 'vitest'
import type { AlertBook } from '../src/alertPolicy'
import { reportRunFailure, reviewRun } from '../src/alerts'
import { storePrices } from '../src/stages'
import { createFakeBucket, createFakeMailer, type FakeMailer } from './fakes/bindings'
import { fakeCms } from './fakes/cms'
import { cleanRun, degradedRun, NOW } from './fixtures/runs'

const HOUR_MS = 60 * 60_000

const envWith = (bucket: R2Bucket, mailer: FakeMailer): { env: Env; mailer: FakeMailer } => ({
  env: {
    OPS: bucket,
    EMAIL: mailer.binding,
    ALERT_FROM: 'alerts@example.invalid',
    ALERT_TO: 'owner@example.invalid',
  } as unknown as Env,
  mailer,
})

const seededBook = (book: AlertBook): Map<string, { body: string; uploaded: Date }> =>
  new Map([['state/alerts.json', { body: JSON.stringify(book), uploaded: NOW }]])

const bookIn = (objects: Map<string, { body: string }>): AlertBook =>
  JSON.parse(objects.get('state/alerts.json')?.body ?? '{}') as AlertBook

const refusingEnv = (bucket: R2Bucket): { env: Env; attempts: () => number } => {
  let tried = 0

  const env = {
    OPS: bucket,
    EMAIL: {
      send: () => {
        tried += 1

        return Promise.reject(new Error('email is not onboarded'))
      },
    },
    ALERT_FROM: 'alerts@example.invalid',
    ALERT_TO: 'owner@example.invalid',
  } as unknown as Env

  return { env, attempts: () => tried }
}

describe('reviewRun', () => {
  it('is silent on the first degraded run of a spell', async () => {
    const { bucket, objects } = createFakeBucket()
    const { env, mailer } = envWith(bucket, createFakeMailer())

    await reviewRun(env, degradedRun)

    expect(mailer.sent).toHaveLength(0)
    expect(objects.get('state/alerts.json')).toBeDefined()
  })

  it('writes once the spell has outlived the grace window', async () => {
    const { bucket } = createFakeBucket(
      seededBook({
        'run-degraded': {
          firstSeenAt: new Date(NOW.getTime() - 3 * HOUR_MS).toISOString(),
          lastNotifiedAt: null,
          occurrences: 8,
        },
      }),
    )
    const { env, mailer } = envWith(bucket, createFakeMailer())

    await reviewRun(env, degradedRun)

    expect(mailer.sent).toHaveLength(1)
    expect(mailer.sent[0]?.subject).toContain('degraded')
    expect(mailer.sent[0]?.text).toContain('1 of 2 held symbols')
  })

  it('counts skipped snapshots as unreadable, and names the never-resolved symbols', async () => {
    const { bucket } = createFakeBucket(
      seededBook({
        'run-degraded': {
          firstSeenAt: new Date(NOW.getTime() - 3 * HOUR_MS).toISOString(),
          lastNotifiedAt: null,
          occurrences: 8,
        },
      }),
    )
    const { env, mailer } = envWith(bucket, createFakeMailer())

    await reviewRun(env, { ...degradedRun, snapshotsSkipped: 1, symbolsNeverResolved: 2 })

    const text = mailer.sent.at(0)?.text ?? ''

    expect(text).toContain('0 kept, 1 unreadable')
    expect(text).toContain('2 never resolved (not an alert condition)')
  })

  it('names every held symbol no source priced, with every source attempt', async () => {
    const { bucket } = createFakeBucket(
      seededBook({
        'run-degraded': {
          firstSeenAt: new Date(NOW.getTime() - 3 * HOUR_MS).toISOString(),
          lastNotifiedAt: null,
          occurrences: 8,
        },
      }),
    )
    const { env, mailer } = envWith(bucket, createFakeMailer())

    await reviewRun(env, {
      ...degradedRun,
      symbolsNeverResolved: 1,
      unpricedHeld: [
        ...degradedRun.unpricedHeld,
        { symbol: 'NOPE', reason: 'manual: no source claims NOPE', neverPriced: true },
      ],
    })

    const lines = (mailer.sent.at(0)?.text ?? '').split('\n')

    expect(lines).toContain('held symbols no source could price, with every source attempt:')
    expect(lines).toContain(
      '  - VOD.L: yahoo: http: yahoo answered 429 | cnbc: http: cnbc answered 503',
    )
    expect(lines).toContain('  - NOPE (never priced): manual: no source claims NOPE')
  })

  it('gives a reason for a held symbol whose chain tried no source', async () => {
    const { bucket } = createFakeBucket(
      seededBook({
        'run-degraded': {
          firstSeenAt: new Date(NOW.getTime() - 3 * HOUR_MS).toISOString(),
          lastNotifiedAt: null,
          occurrences: 8,
        },
      }),
    )
    const { env, mailer } = envWith(bucket, createFakeMailer())
    const stored = {
      id: 3,
      symbol: 'XYZ',
      price: 12,
      currency: 'EUR' as const,
      source: 'yahoo' as const,
      fetchedAt: '2026-07-31T20:00:00.000Z',
      checkedAt: '2026-07-31T20:15:00.000Z',
    }
    const stage = await storePrices(
      fakeCms().client,
      [{ symbol: 'XYZ', quote: null, source: null, attempts: [] }],
      new Map([['XYZ', stored]]),
      NOW,
      new Set(['XYZ']),
      new Map(),
    )

    await reviewRun(env, { ...degradedRun, unpricedHeld: stage.unpricedHeld })

    expect((mailer.sent.at(0)?.text ?? '').split('\n')).toContain(
      '  - XYZ: no source supports this symbol',
    )
  })

  it('shows where the run spent its time', async () => {
    const { bucket } = createFakeBucket(
      seededBook({
        'run-degraded': {
          firstSeenAt: new Date(NOW.getTime() - 3 * HOUR_MS).toISOString(),
          lastNotifiedAt: null,
          occurrences: 8,
        },
      }),
    )
    const { env, mailer } = envWith(bucket, createFakeMailer())

    await reviewRun(env, degradedRun)

    expect((mailer.sent.at(0)?.text ?? '').split('\n')).toContain(
      'stage timings: gather 120 ms, quotes 430 ms, fx 210 ms, tenants 95 ms, fetch log 45 ms',
    )
  })

  it('says so once when the run comes back clean, then goes quiet', async () => {
    const { bucket } = createFakeBucket(
      seededBook({
        'run-degraded': {
          firstSeenAt: new Date(NOW.getTime() - 3 * HOUR_MS).toISOString(),
          lastNotifiedAt: new Date(NOW.getTime() - HOUR_MS).toISOString(),
          occurrences: 12,
        },
      }),
    )
    const { env, mailer } = envWith(bucket, createFakeMailer())

    await reviewRun(env, cleanRun)
    await reviewRun(env, cleanRun)

    expect(mailer.sent).toHaveLength(1)
    expect(mailer.sent[0]?.subject).toContain('recovered')
  })

  it('never mails on a clean run that followed a clean run', async () => {
    const { bucket } = createFakeBucket()
    const { env, mailer } = envWith(bucket, createFakeMailer())

    await reviewRun(env, cleanRun)
    await reviewRun(env, cleanRun)

    expect(mailer.sent).toHaveLength(0)
  })

  it('never mails about one aborted run that the next tick recovers from', async () => {
    const { bucket } = createFakeBucket()
    const { env, mailer } = envWith(bucket, createFakeMailer())

    await reportRunFailure(env, 'the CMS is unreachable')
    await reviewRun(env, cleanRun)

    expect(mailer.sent).toHaveLength(0)
  })

  it('mails on a second abort even when clean runs came between the two', async () => {
    const { bucket } = createFakeBucket()
    const { env, mailer } = envWith(bucket, createFakeMailer())

    await reportRunFailure(env, 'the CMS is unreachable')
    await reviewRun(env, cleanRun)
    await reviewRun(env, cleanRun)
    await reportRunFailure(env, 'the CMS is unreachable')

    expect(mailer.sent.map((mail) => mail.subject)).toEqual([
      expect.stringContaining('the price cron aborted'),
    ])
  })

  it('mails once the second aborted run in a row lands', async () => {
    const { bucket } = createFakeBucket()
    const { env, mailer } = envWith(bucket, createFakeMailer())

    await reportRunFailure(env, 'the CMS is unreachable')
    await reportRunFailure(env, 'the CMS is unreachable')

    expect(mailer.sent.map((mail) => mail.subject)).toEqual([
      expect.stringContaining('the price cron aborted'),
    ])
  })

  it('alerts on flapping 3-degraded / 1-clean cycles and recovers once the rolling window clears', async () => {
    const { bucket } = createFakeBucket()
    const { env, mailer } = envWith(bucket, createFakeMailer())

    await reviewRun(env, degradedRun)
    await reviewRun(env, degradedRun)
    await reviewRun(env, degradedRun)
    await reviewRun(env, cleanRun)
    expect(mailer.sent).toHaveLength(0)

    await reviewRun(env, degradedRun)
    expect(mailer.sent.map((mail) => mail.subject)).toEqual([
      '[portofoliu] the price cron is running degraded',
    ])

    // Clean ticks while 4 of the last 8 ticks remain degraded do not prematurely send recovery.
    await reviewRun(env, cleanRun)
    await reviewRun(env, cleanRun)
    await reviewRun(env, cleanRun)
    expect(mailer.sent).toHaveLength(1)

    // Once the rolling window drops below the flapping threshold with >=2 clean ticks, recover once.
    await reviewRun(env, cleanRun)
    expect(mailer.sent.map((mail) => mail.subject)).toEqual([
      '[portofoliu] the price cron is running degraded',
      '[portofoliu] recovered — run-degraded',
    ])
  })
})

describe('delivery failures', () => {
  const primedRunFailure = () =>
    createFakeBucket(
      seededBook({
        'run-failed': {
          firstSeenAt: new Date(NOW.getTime() - HOUR_MS).toISOString(),
          lastNotifiedAt: null,
          occurrences: 1,
        },
      }),
    )

  it('never lets a broken mail binding take the run down with it', async () => {
    const { bucket } = primedRunFailure()
    const env = {
      OPS: bucket,
      EMAIL: { send: () => Promise.reject(new Error('email is not onboarded')) },
      ALERT_FROM: 'alerts@example.invalid',
      ALERT_TO: 'owner@example.invalid',
    } as unknown as Env

    await expect(reportRunFailure(env, 'the CMS is unreachable')).resolves.toBeUndefined()
  })

  it('never lets a missing ALERT_TO take the run down with it', async () => {
    const { bucket } = primedRunFailure()
    const { env } = envWith(bucket, createFakeMailer())
    const without = { ...env, ALERT_TO: undefined } as unknown as Env

    await expect(reportRunFailure(without, 'the CMS is unreachable')).resolves.toBeUndefined()
  })

  it('does not write down a delivery that never happened', async () => {
    const { bucket, objects } = primedRunFailure()
    const { env, attempts } = refusingEnv(bucket)

    await reportRunFailure(env, 'the CMS is unreachable')

    const record = bookIn(objects)['run-failed']

    expect(attempts()).toBe(1)
    expect(record?.lastNotifiedAt).toBeNull()
  })

  it('keeps counting the occurrences a failed send could not report', async () => {
    const { bucket, objects } = primedRunFailure()
    const { env } = refusingEnv(bucket)

    await reportRunFailure(env, 'the CMS is unreachable')
    await reportRunFailure(env, 'the CMS is unreachable')

    expect(bookIn(objects)['run-failed']?.occurrences).toBe(3)
  })

  it('tries again on the next tick instead of falling silent for the repeat window', async () => {
    const { bucket } = primedRunFailure()
    const { env, attempts } = refusingEnv(bucket)

    await reportRunFailure(env, 'the CMS is unreachable')
    await reportRunFailure(env, 'the CMS is unreachable')

    expect(attempts()).toBe(2)
  })

  it('does stamp the delivery once one goes out', async () => {
    const { bucket, objects } = primedRunFailure()
    const { env, mailer } = envWith(bucket, createFakeMailer())

    await reportRunFailure(env, 'the CMS is unreachable')
    await reportRunFailure(env, 'the CMS is unreachable')

    expect(mailer.sent).toHaveLength(1)
    expect(bookIn(objects)['run-failed']?.lastNotifiedAt).not.toBeNull()
  })
})
