import { MARKET_LATEST_PATH, type NetWorthPrice } from '@portfolio/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  type AlertCursor,
  alertCursorKey,
  cursorKey,
  keepCursors,
  settleCursors,
} from '../src/alertCursor'
import { keepRetries, retryKey } from '../src/alertRetry'
import { evaluateAlerts } from '../src/alertsEval'
import type { PriceDoc } from '../src/cmsTypes'
import { runRefresh } from '../src/run'
import { createFakeBucket, createFakeMailer } from './fakes/bindings'
import { alertDoc, fakeCms, holdingDoc, researchDoc } from './fakes/cms'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const settingsRow = (owner: number) => ({
  id: owner,
  owner: { id: owner, email: `member${owner}@example.invalid`, status: 'active' },
  baseCurrency: 'USD',
  priceStaleAfterMinutes: 120,
  fxStaleAfterHours: 36,
  manualValueStaleAfterDays: 180,
})

const yahooQuoteResponse = (
  price: number,
  unixSeconds: number,
  splits?: Record<string, { date: number; numerator: number; denominator: number }>,
) =>
  Response.json({
    chart: {
      result: [
        {
          meta: {
            regularMarketPrice: price,
            currency: 'USD',
            regularMarketTime: unixSeconds,
          },
          ...(splits === undefined ? {} : { events: { splits } }),
        },
      ],
    },
  })

describe('cross-tenant alert observation cursor', () => {
  it('fires Member B crosses-above alert on fleet cron after Member A refresh moved AAPL 90 -> 105, and does not double-fire', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })

    const t0 = Date.parse('2026-08-05T10:00:00.000Z')
    const t1 = Date.parse('2026-08-05T10:05:00.000Z')
    const t2 = Date.parse('2026-08-05T10:15:00.000Z')
    const t3 = Date.parse('2026-08-05T10:30:00.000Z')

    let livePrice = 90
    let liveUnix = Math.floor(t0 / 1000)

    vi.stubGlobal('fetch', (input: unknown) => {
      const url = String(input)

      if (url.includes('/v8/finance/chart/AAPL')) {
        return Promise.resolve(yahooQuoteResponse(livePrice, liveUnix))
      }

      return Promise.resolve(new Response('not found', { status: 404 }))
    })

    let storedPrice: PriceDoc = {
      id: 10,
      symbol: 'AAPL',
      price: 90,
      currency: 'USD',
      source: 'yahoo',
      fetchedAt: new Date(t0).toISOString(),
      checkedAt: new Date(t0).toISOString(),
    }
    const alertEvents: Array<Record<string, unknown>> = []
    const bucket = createFakeBucket()
    const mailer = createFakeMailer()
    let nextId = 100

    const cms: Pick<Fetcher, 'fetch'> = {
      fetch: (input, init) => {
        const url = new URL(typeof input === 'string' ? input : input.toString())
        const method = init?.method ?? 'GET'

        if (method === 'POST' && url.pathname === '/api/prices') {
          const body = JSON.parse(String(init?.body)) as Omit<PriceDoc, 'id'>
          storedPrice = { id: nextId++, ...body }

          return Promise.resolve(Response.json({ doc: storedPrice }, { status: 201 }))
        }

        if (method === 'PATCH' && url.pathname === '/api/prices') {
          const body = JSON.parse(String(init?.body)) as { checkedAt: string }
          storedPrice = { ...storedPrice, checkedAt: body.checkedAt }

          return Promise.resolve(Response.json({ docs: [storedPrice], errors: [] }))
        }

        if (method === 'POST' && url.pathname === '/api/alert-events') {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>
          alertEvents.push(body)

          return Promise.resolve(Response.json({ doc: { id: nextId++, ...body } }, { status: 201 }))
        }

        if (method === 'POST' || method === 'PATCH') {
          return Promise.resolve(
            Response.json({ doc: { id: nextId++, ...JSON.parse(String(init?.body ?? '{}')) } }),
          )
        }

        if (url.pathname === '/api/user-settings') {
          const onlyOwner = url.searchParams.get('where[owner][equals]')
          const docs =
            onlyOwner === null ? [settingsRow(1), settingsRow(2)] : [settingsRow(Number(onlyOwner))]

          return Promise.resolve(Response.json({ docs }))
        }

        if (url.pathname === '/api/holdings') {
          const owners = (url.searchParams.get('where[owner][in]') ?? '').split(',').map(Number)
          const docs = owners.map((owner) => ({
            id: owner,
            owner,
            kind: 'stock',
            valuation: 'price-feed',
            lifecycle: 'active',
            symbol: 'AAPL',
            quantity: 10,
            closedAt: null,
          }))

          return Promise.resolve(Response.json({ docs }))
        }

        if (url.pathname === '/api/alerts') {
          const owners = (url.searchParams.get('where[owner][in]') ?? '').split(',').map(Number)
          const docs = owners.includes(2)
            ? [
                {
                  id: 20,
                  owner: 2,
                  holding: 2,
                  research: null,
                  rule: 'crosses-above',
                  threshold: 100,
                  currency: 'USD',
                  lastFiredAt: null,
                  cooldownHours: 0,
                  active: true,
                },
              ]
            : []

          return Promise.resolve(Response.json({ docs }))
        }

        if (url.pathname === MARKET_LATEST_PATH) {
          return Promise.resolve(Response.json({ prices: [storedPrice], fxRates: [] }))
        }

        return Promise.resolve(Response.json({ docs: [] }))
      },
    }

    const env = {
      CMS: cms as Fetcher,
      OPS: bucket.bucket,
      EMAIL: mailer.binding,
      MEMBER_MAIL_FROM: 'no-reply@portofoliu.app',
      AGENT_API_KEY: 'agent-key',
      REFRESH_TOKEN: 'test-refresh-token-not-a-real-secret',
    } as unknown as Env

    // Tick 0: fleet cron observes AAPL at 90 USD -> records Member B's cursor at 90 USD.
    vi.setSystemTime(t0)
    await runRefresh(env, 'cron')
    expect(alertEvents).toHaveLength(0)
    expect(JSON.parse(bucket.objects.get(cursorKey(2))?.body ?? '{}')).toEqual({
      [alertCursorKey(20)]: {
        symbol: 'AAPL',
        price: 90,
        currency: 'USD',
        fetchedAt: new Date(t0).toISOString(),
      },
    })

    // Member A triggers a member refresh while AAPL jumps to 105 USD.
    livePrice = 105
    liveUnix = Math.floor(t1 / 1000)
    vi.setSystemTime(t1)
    await runRefresh(env, 'member', 20_000, 1)
    expect(storedPrice.price).toBe(105)
    expect(alertEvents).toHaveLength(0)
    // Member B's cursor is untouched by Member A's refresh.
    expect(JSON.parse(bucket.objects.get(cursorKey(2))?.body ?? '{}')).toEqual({
      [alertCursorKey(20)]: {
        symbol: 'AAPL',
        price: 90,
        currency: 'USD',
        fetchedAt: new Date(t0).toISOString(),
      },
    })

    // Tick 1: fleet cron runs; AAPL is unchanged at 105 USD (t1), yet Member B's cursor is 90 USD (t0).
    vi.setSystemTime(t2)
    await runRefresh(env, 'cron')
    expect(alertEvents).toHaveLength(1)
    expect(alertEvents[0]).toMatchObject({
      owner: 2,
      alert: 20,
      price: 105,
      currency: 'USD',
      message: 'AAPL crossed above 100.00 at 105.00 USD',
    })
    expect(JSON.parse(bucket.objects.get(cursorKey(2))?.body ?? '{}')).toEqual({
      [alertCursorKey(20)]: {
        symbol: 'AAPL',
        price: 105,
        currency: 'USD',
        fetchedAt: new Date(t1).toISOString(),
      },
    })

    // Tick 2: subsequent fleet cron with cooldownHours: 0 must NOT double-fire.
    vi.setSystemTime(t3)
    await runRefresh(env, 'cron')
    expect(alertEvents).toHaveLength(1)
  })

  it('suppresses false split alerts between tenant cursor and current price while advancing cursor past the split', async () => {
    const cms = fakeCms()
    const mailer = createFakeMailer()
    const env = { EMAIL: mailer.binding, MEMBER_MAIL_FROM: 'no-reply@portofoliu.app' } as Env
    const current: NetWorthPrice = {
      symbol: 'NVDA',
      price: 120,
      currency: 'USD',
      fetchedAt: '2026-08-03T20:00:00.000Z',
      checkedAt: '2026-08-03T20:05:00.000Z',
      source: 'yahoo',
    }
    const result = await evaluateAlerts(env, {
      cms: cms.client,
      owner: 2,
      ownerEmail: 'b@example.invalid',
      alerts: [
        alertDoc({
          id: 9,
          research: 1,
          rule: 'crosses-below',
          threshold: 500,
          currency: 'USD',
        }),
      ],
      research: new Map([[1, researchDoc({ id: 1, quoteSymbol: 'NVDA' })]]),
      holdings: new Map(),
      prices: new Map([['NVDA', current]]),
      previous: new Map([
        [
          'NVDA',
          {
            id: 5,
            symbol: 'NVDA',
            price: 120,
            currency: 'USD',
            source: 'yahoo',
            fetchedAt: '2026-08-03T20:00:00.000Z',
            checkedAt: '2026-08-03T20:00:00.000Z',
          },
        ],
      ]),
      closes: new Map(),
      cursors: new Map([
        [
          alertCursorKey(9),
          { symbol: 'NVDA', price: 1200, currency: 'USD', fetchedAt: '2026-08-02T20:00:00.000Z' },
        ],
      ]),
      splits: new Map([['NVDA', '2026-08-03T13:30:00.000Z']]),
      retries: [],
      now: new Date('2026-08-03T20:05:00.000Z'),
    })

    expect(result.fired).toBe(0)
    expect(cms.events).toEqual([])
    expect(result.cursors.get(alertCursorKey(9))).toEqual({
      symbol: 'NVDA',
      price: 120,
      currency: 'USD',
      fetchedAt: '2026-08-03T20:00:00.000Z',
    })
  })

  it('ignores alerts on delisted holdings and preserves prior cursors for symbols unavailable this run', async () => {
    const cms = fakeCms()
    const mailer = createFakeMailer()
    const env = { EMAIL: mailer.binding, MEMBER_MAIL_FROM: 'no-reply@portofoliu.app' } as Env
    const prior = {
      symbol: 'UNAVAIL',
      price: 95,
      currency: 'USD' as const,
      fetchedAt: '2026-08-01T10:00:00.000Z',
    }
    const result = await evaluateAlerts(env, {
      cms: cms.client,
      owner: 3,
      ownerEmail: 'c@example.invalid',
      alerts: [
        alertDoc({
          id: 1,
          research: null,
          holding: 10,
          rule: 'crosses-above',
          threshold: 50,
          currency: 'USD',
        }),
        alertDoc({
          id: 2,
          research: 2,
          holding: null,
          rule: 'crosses-above',
          threshold: 100,
          currency: 'USD',
        }),
      ],
      holdings: new Map([
        [10, holdingDoc({ id: 10, symbol: 'OLD', valuation: 'price-feed', lifecycle: 'delisted' })],
      ]),
      research: new Map([[2, researchDoc({ id: 2, quoteSymbol: 'UNAVAIL' })]]),
      prices: new Map([
        [
          'OLD',
          {
            symbol: 'OLD',
            price: 120,
            currency: 'USD',
            fetchedAt: '2026-08-02T10:00:00.000Z',
            checkedAt: '2026-08-02T10:00:00.000Z',
            source: 'yahoo',
          },
        ],
      ]),
      previous: new Map([
        [
          'OLD',
          {
            id: 1,
            symbol: 'OLD',
            price: 40,
            currency: 'USD',
            source: 'yahoo',
            fetchedAt: '2026-08-01T10:00:00.000Z',
            checkedAt: '2026-08-01T10:00:00.000Z',
          },
        ],
      ]),
      closes: new Map(),
      cursors: new Map([[alertCursorKey(2), prior]]),
      retries: [],
      now: new Date('2026-08-02T10:05:00.000Z'),
    })

    expect(result.evaluated).toBe(0)
    expect(result.fired).toBe(0)
    expect(result.cursors.has(alertCursorKey(1))).toBe(false)
    expect(result.cursors.get(alertCursorKey(2))).toEqual(prior)
  })

  it('cleans up erased-account cursor objects on fleet runs while leaving untouched members alone', async () => {
    const { bucket, objects } = createFakeBucket([
      [
        cursorKey(1),
        {
          body: JSON.stringify({
            AAPL: { price: 100, currency: 'USD', fetchedAt: '2026-08-01T00:00:00.000Z' },
          }),
          uploaded: new Date(),
        },
      ],
      [
        cursorKey(99),
        {
          body: JSON.stringify({
            MSFT: { price: 200, currency: 'USD', fetchedAt: '2026-08-01T00:00:00.000Z' },
          }),
          uploaded: new Date(),
        },
      ],
    ])
    const errors: string[] = []
    const before = await settleCursors(bucket, null, errors)
    const after = new Map([
      [
        1,
        new Map([
          ['AAPL', { price: 100, currency: 'USD' as const, fetchedAt: '2026-08-01T00:00:00.000Z' }],
        ]),
      ],
    ])

    await keepCursors(bucket, before, after, errors)

    expect(errors).toEqual([])
    expect(objects.has(cursorKey(1))).toBe(true)
    expect(objects.has(cursorKey(99))).toBe(false)
  })

  it('isolates one failed owner R2 read so other owners stay readable and the unreadable owner is never overwritten or deleted', async () => {
    const { bucket, objects } = createFakeBucket([
      [
        cursorKey(1),
        {
          body: JSON.stringify({
            AAPL: { price: 100, currency: 'USD', fetchedAt: '2026-08-01T00:00:00.000Z' },
          }),
          uploaded: new Date(),
        },
      ],
      [
        cursorKey(2),
        {
          body: JSON.stringify({
            MSFT: { price: 250, currency: 'USD', fetchedAt: '2026-08-01T00:00:00.000Z' },
          }),
          uploaded: new Date(),
        },
      ],
    ])
    const baseGet = bucket.get.bind(bucket)
    const flakyBucket: R2Bucket = {
      ...bucket,
      get: (key: string) =>
        key === cursorKey(2) ? Promise.reject(new Error('R2 transient read error')) : baseGet(key),
    } as unknown as R2Bucket

    const errors: string[] = []
    const read = await settleCursors(flakyBucket, null, errors)

    expect(read.listFailed).toBe(false)
    expect(read.cursors.get(1)?.get('AAPL')?.price).toBe(100)
    expect(read.cursors.has(2)).toBe(false)
    expect([...read.unreadableOwners]).toEqual([2])
    expect(errors).toHaveLength(1)

    // Updating owner 1 and omitting/changing owner 2 must NOT overwrite or delete owner 2's R2 object.
    const next = new Map([
      [
        1,
        new Map([
          ['AAPL', { price: 110, currency: 'USD' as const, fetchedAt: '2026-08-01T01:00:00.000Z' }],
        ]),
      ],
      [
        2,
        new Map([
          ['MSFT', { price: 999, currency: 'USD' as const, fetchedAt: '2026-08-01T01:00:00.000Z' }],
        ]),
      ],
    ])

    await keepCursors(flakyBucket, read, next, errors)

    expect(JSON.parse(objects.get(cursorKey(1))?.body ?? '{}')).toEqual({
      AAPL: { price: 110, currency: 'USD', fetchedAt: '2026-08-01T01:00:00.000Z' },
    })
    expect(JSON.parse(objects.get(cursorKey(2))?.body ?? '{}')).toEqual({
      MSFT: { price: 250, currency: 'USD', fetchedAt: '2026-08-01T00:00:00.000Z' },
    })
  })

  it('preserves research cursors when research lookup failed and preserves day-move cursors when closes failed', async () => {
    const cms = fakeCms()
    const mailer = createFakeMailer()
    const env = { EMAIL: mailer.binding, MEMBER_MAIL_FROM: 'no-reply@portofoliu.app' } as Env
    const priorResearch = {
      symbol: 'ASML.AS',
      price: 800,
      currency: 'EUR' as const,
      fetchedAt: '2026-08-04T12:00:00.000Z',
    }
    const priorHolding = {
      symbol: 'AAPL',
      price: 101,
      currency: 'USD' as const,
      fetchedAt: '2026-08-05T10:00:00.000Z',
    }
    const currentHolding: NetWorthPrice = {
      symbol: 'AAPL',
      price: 110,
      currency: 'USD',
      fetchedAt: '2026-08-05T11:00:00.000Z',
      checkedAt: '2026-08-05T11:00:00.000Z',
      source: 'yahoo',
    }
    const alerts = [
      alertDoc({
        id: 1,
        research: 5,
        holding: null,
        rule: 'crosses-below',
        threshold: 750,
        currency: 'EUR',
      }),
      alertDoc({ id: 2, research: null, holding: 10, rule: 'day-move-exceeds-pct', threshold: 5 }),
    ]
    const holdings = new Map([[10, holdingDoc({ id: 10, symbol: 'AAPL' })]])

    // Tick 1: BOTH research and closes lookups failed -> research cursor and AAPL day-move cursor preserved!
    const failedDeps = await evaluateAlerts(env, {
      cms: cms.client,
      owner: 1,
      ownerEmail: 'a@example.invalid',
      alerts,
      research: new Map(),
      holdings,
      prices: new Map([['AAPL', currentHolding]]),
      previous: new Map(),
      closes: new Map(),
      researchReadable: false,
      closesReadable: false,
      cursors: new Map<string, AlertCursor>([
        [alertCursorKey(1), priorResearch],
        [alertCursorKey(2), priorHolding],
      ]),
      retries: [],
      now: new Date('2026-08-05T11:00:00.000Z'),
    })

    expect(failedDeps.fired).toBe(0)
    expect(failedDeps.cursors.get(alertCursorKey(1))).toEqual(priorResearch)
    expect(failedDeps.cursors.get(alertCursorKey(2))).toEqual(priorHolding)

    // Tick 2: closes become readable -> the 10% day move fires instead of being lost!
    const nextTick = await evaluateAlerts(env, {
      cms: cms.client,
      owner: 1,
      ownerEmail: 'a@example.invalid',
      alerts,
      research: new Map([[5, researchDoc({ id: 5, quoteSymbol: 'ASML.AS' })]]),
      holdings,
      prices: new Map([['AAPL', currentHolding]]),
      previous: new Map(),
      closes: new Map([
        [
          'AAPL',
          {
            id: 1,
            symbol: 'AAPL',
            price: 100,
            currency: 'USD',
            source: 'yahoo',
            fetchedAt: '2026-08-04T20:00:00.000Z',
            checkedAt: '2026-08-04T20:00:00.000Z',
          },
        ],
      ]),
      cursors: failedDeps.cursors,
      retries: [],
      now: new Date('2026-08-05T11:15:00.000Z'),
    })

    expect(nextTick.fired).toBe(1)
    expect(cms.events[0]?.message).toContain('+10.0%')
    expect(nextTick.cursors.get(alertCursorKey(2))?.price).toBe(110)
  })

  it('preserves an owner cursor when persisting their pending alert retries fails', async () => {
    const { bucket, objects } = createFakeBucket([
      [
        cursorKey(2),
        {
          body: JSON.stringify({
            [alertCursorKey(20)]: {
              symbol: 'AAPL',
              price: 90,
              currency: 'USD',
              fetchedAt: '2026-08-05T10:00:00.000Z',
            },
          }),
          uploaded: new Date(),
        },
      ],
    ])
    const basePut = bucket.put.bind(bucket)
    const retryFailingBucket: R2Bucket = {
      ...bucket,
      put: (key: string, value: string, options?: R2PutOptions) =>
        key.startsWith('state/alert-retries/')
          ? Promise.reject(new Error('R2 retry write failed'))
          : basePut(key, value, options),
    } as unknown as R2Bucket

    vi.stubGlobal('fetch', (input: unknown) => {
      if (String(input).includes('/v8/finance/chart/AAPL')) {
        return Promise.resolve(
          yahooQuoteResponse(105, Math.floor(Date.parse('2026-08-05T10:15:00.000Z') / 1000)),
        )
      }

      return Promise.resolve(new Response('not found', { status: 404 }))
    })

    const cms: Pick<Fetcher, 'fetch'> = {
      fetch: (input, init) => {
        const url = new URL(typeof input === 'string' ? input : input.toString())
        const method = init?.method ?? 'GET'

        if (method === 'POST' && url.pathname === '/api/alert-events') {
          return Promise.resolve(new Response('D1 down', { status: 503 }))
        }

        if (method === 'POST' || method === 'PATCH') {
          return Promise.resolve(
            Response.json({ doc: { id: 99, ...JSON.parse(String(init?.body ?? '{}')) } }),
          )
        }

        if (url.pathname === '/api/user-settings') {
          return Promise.resolve(Response.json({ docs: [settingsRow(2)] }))
        }

        if (url.pathname === '/api/holdings') {
          return Promise.resolve(
            Response.json({
              docs: [
                {
                  id: 2,
                  owner: 2,
                  kind: 'stock',
                  valuation: 'price-feed',
                  lifecycle: 'active',
                  symbol: 'AAPL',
                  quantity: 10,
                  closedAt: null,
                },
              ],
            }),
          )
        }

        if (url.pathname === '/api/alerts') {
          return Promise.resolve(
            Response.json({
              docs: [
                {
                  id: 20,
                  owner: 2,
                  holding: 2,
                  research: null,
                  rule: 'crosses-above',
                  threshold: 100,
                  currency: 'USD',
                  lastFiredAt: null,
                  cooldownHours: 0,
                  active: true,
                },
              ],
            }),
          )
        }

        if (url.pathname === MARKET_LATEST_PATH) {
          return Promise.resolve(
            Response.json({
              prices: [
                {
                  id: 10,
                  symbol: 'AAPL',
                  price: 90,
                  currency: 'USD',
                  source: 'yahoo',
                  fetchedAt: '2026-08-05T10:00:00.000Z',
                  checkedAt: '2026-08-05T10:00:00.000Z',
                },
              ],
              fxRates: [],
            }),
          )
        }

        return Promise.resolve(Response.json({ docs: [] }))
      },
    }

    const env = {
      CMS: cms as Fetcher,
      OPS: retryFailingBucket,
      EMAIL: createFakeMailer().binding,
      MEMBER_MAIL_FROM: 'no-reply@portofoliu.app',
      AGENT_API_KEY: 'agent-key',
      REFRESH_TOKEN: 'test-refresh-token-not-a-real-secret',
    } as unknown as Env

    const summary = await runRefresh(env, 'cron')

    expect(summary.errors.some((entry) => entry.includes('alert retry write'))).toBe(true)
    // Because keepRetries failed for owner 2, their cursor stays at 90 USD so the crossing is not lost.
    expect(JSON.parse(objects.get(cursorKey(2))?.body ?? '{}')).toEqual({
      [alertCursorKey(20)]: {
        symbol: 'AAPL',
        price: 90,
        currency: 'USD',
        fetchedAt: '2026-08-05T10:00:00.000Z',
      },
    })
  })

  it('refuses to overwrite unread retry objects when R2 listing fails', async () => {
    const existing = [
      {
        owner: 2,
        alert: 10,
        firedAt: '2026-08-05T09:00:00.000Z',
        message: 'earlier crossing',
        price: 101,
        currency: 'USD' as const,
        link: '/holdings/2',
      },
    ]
    const { bucket, objects } = createFakeBucket([
      [retryKey(2), { body: JSON.stringify(existing), uploaded: new Date() }],
    ])
    const errors: string[] = []

    const failed = await keepRetries(
      bucket,
      { entries: new Map(), unreadableOwners: new Set(), listFailed: true },
      [
        {
          owner: 2,
          alert: 20,
          firedAt: '2026-08-05T10:00:00.000Z',
          message: 'newer crossing',
          price: 105,
          currency: 'USD',
          link: '/holdings/2',
        },
      ],
      errors,
    )

    expect(failed.has(2)).toBe(true)
    expect(JSON.parse(objects.get(retryKey(2))?.body ?? '[]')).toEqual(existing)
  })

  it('isolates per-alert cursors when research lookup fails: shared research alert holds at 90 while unrelated holding 90->105->95 still fires crosses-below 100', async () => {
    const cms = fakeCms()
    const env = {
      EMAIL: createFakeMailer().binding,
      MEMBER_MAIL_FROM: 'no-reply@portofoliu.app',
    } as unknown as Env
    const priorAapl: AlertCursor = {
      symbol: 'AAPL',
      price: 90,
      currency: 'USD',
      fetchedAt: '2026-08-05T10:00:00.000Z',
    }
    const priorMsft: AlertCursor = {
      symbol: 'MSFT',
      price: 90,
      currency: 'USD',
      fetchedAt: '2026-08-05T10:00:00.000Z',
    }
    const aapl105 = {
      symbol: 'AAPL',
      price: 105,
      currency: 'USD' as const,
      fetchedAt: '2026-08-05T10:15:00.000Z',
      checkedAt: '2026-08-05T10:15:00.000Z',
      source: 'yahoo' as const,
    }
    const msft105 = {
      symbol: 'MSFT',
      price: 105,
      currency: 'USD' as const,
      fetchedAt: '2026-08-05T10:15:00.000Z',
      checkedAt: '2026-08-05T10:15:00.000Z',
      source: 'yahoo' as const,
    }
    const msft95 = {
      symbol: 'MSFT',
      price: 95,
      currency: 'USD' as const,
      fetchedAt: '2026-08-05T10:30:00.000Z',
      checkedAt: '2026-08-05T10:30:00.000Z',
      source: 'yahoo' as const,
    }
    const alerts = [
      alertDoc({
        id: 1,
        research: null,
        holding: 10,
        rule: 'crosses-above',
        threshold: 200,
        currency: 'USD',
      }),
      alertDoc({
        id: 2,
        research: 5,
        holding: null,
        rule: 'crosses-above',
        threshold: 100,
        currency: 'USD',
      }),
      alertDoc({
        id: 3,
        research: null,
        holding: 11,
        rule: 'crosses-below',
        threshold: 100,
        currency: 'USD',
      }),
    ]
    const holdings = new Map([
      [10, holdingDoc({ id: 10, symbol: 'AAPL' })],
      [11, holdingDoc({ id: 11, symbol: 'MSFT' })],
    ])

    // Tick 1: research lookup failed while AAPL and MSFT both moved 90 -> 105.
    // Holding alerts (1 & 3) advance independently to 105; research alert (2) holds at 90!
    const failedResearch = await evaluateAlerts(env, {
      cms: cms.client,
      owner: 1,
      ownerEmail: 'a@example.invalid',
      alerts,
      research: new Map(),
      holdings,
      prices: new Map([
        ['AAPL', aapl105],
        ['MSFT', msft105],
      ]),
      previous: new Map(),
      closes: new Map(),
      researchReadable: false,
      closesReadable: true,
      cursors: new Map([
        [alertCursorKey(1), priorAapl],
        [alertCursorKey(2), priorAapl],
        [alertCursorKey(3), priorMsft],
      ]),
      retries: [],
      now: new Date('2026-08-05T10:15:00.000Z'),
    })

    expect(failedResearch.cursors.get(alertCursorKey(1))?.price).toBe(105)
    expect(failedResearch.cursors.get(alertCursorKey(2))).toEqual(priorAapl)
    expect(failedResearch.cursors.get(alertCursorKey(3))?.price).toBe(105)

    // Tick 2: research lookup recovers AND MSFT drops 105 -> 95.
    // BOTH the recovered AAPL research alert (2) AND MSFT crosses-below 100 (3) fire!
    const recovered = await evaluateAlerts(env, {
      cms: cms.client,
      owner: 1,
      ownerEmail: 'a@example.invalid',
      alerts,
      research: new Map([[5, researchDoc({ id: 5, quoteSymbol: 'AAPL' })]]),
      holdings,
      prices: new Map([
        ['AAPL', aapl105],
        ['MSFT', msft95],
      ]),
      previous: new Map(),
      closes: new Map(),
      researchReadable: true,
      closesReadable: true,
      cursors: failedResearch.cursors,
      retries: [],
      now: new Date('2026-08-05T10:30:00.000Z'),
    })

    expect(recovered.fired).toBe(2)
    expect(cms.events.map((event) => event.alert)).toEqual([2, 3])
    expect(recovered.cursors.get(alertCursorKey(2))?.price).toBe(105)
    expect(recovered.cursors.get(alertCursorKey(3))?.price).toBe(95)
  })

  it('persists the pre-crossing baseline cursor on a first crossing when both event write and retry write fail', async () => {
    const { bucket, objects } = createFakeBucket()
    const basePut = bucket.put.bind(bucket)
    const retryFailingBucket: R2Bucket = {
      ...bucket,
      put: (key: string, value: string, options?: R2PutOptions) =>
        key.startsWith('state/alert-retries/')
          ? Promise.reject(new Error('R2 retry write failed'))
          : basePut(key, value, options),
    } as unknown as R2Bucket

    vi.stubGlobal('fetch', (input: unknown) => {
      if (String(input).includes('/v8/finance/chart/AAPL')) {
        return Promise.resolve(
          yahooQuoteResponse(105, Math.floor(Date.parse('2026-08-05T10:15:00.000Z') / 1000)),
        )
      }

      return Promise.resolve(new Response('not found', { status: 404 }))
    })

    const cms: Pick<Fetcher, 'fetch'> = {
      fetch: (input, init) => {
        const url = new URL(typeof input === 'string' ? input : input.toString())
        const method = init?.method ?? 'GET'

        if (method === 'POST' && url.pathname === '/api/alert-events') {
          return Promise.resolve(new Response('D1 down', { status: 503 }))
        }

        if (method === 'POST' || method === 'PATCH') {
          return Promise.resolve(
            Response.json({ doc: { id: 99, ...JSON.parse(String(init?.body ?? '{}')) } }),
          )
        }

        if (url.pathname === '/api/user-settings') {
          return Promise.resolve(Response.json({ docs: [settingsRow(2)] }))
        }

        if (url.pathname === '/api/holdings') {
          return Promise.resolve(
            Response.json({
              docs: [
                {
                  id: 2,
                  owner: 2,
                  kind: 'stock',
                  valuation: 'price-feed',
                  lifecycle: 'active',
                  symbol: 'AAPL',
                  quantity: 10,
                  closedAt: null,
                },
              ],
            }),
          )
        }

        if (url.pathname === '/api/alerts') {
          return Promise.resolve(
            Response.json({
              docs: [
                {
                  id: 20,
                  owner: 2,
                  holding: 2,
                  research: null,
                  rule: 'crosses-above',
                  threshold: 100,
                  currency: 'USD',
                  lastFiredAt: null,
                  cooldownHours: 0,
                  active: true,
                },
              ],
            }),
          )
        }

        if (url.pathname === MARKET_LATEST_PATH) {
          return Promise.resolve(
            Response.json({
              prices: [
                {
                  id: 10,
                  symbol: 'AAPL',
                  price: 90,
                  currency: 'USD',
                  source: 'yahoo',
                  fetchedAt: '2026-08-05T10:00:00.000Z',
                  checkedAt: '2026-08-05T10:00:00.000Z',
                },
              ],
              fxRates: [],
            }),
          )
        }

        return Promise.resolve(Response.json({ docs: [] }))
      },
    }

    const env = {
      CMS: cms as Fetcher,
      OPS: retryFailingBucket,
      EMAIL: createFakeMailer().binding,
      MEMBER_MAIL_FROM: 'no-reply@portofoliu.app',
      AGENT_API_KEY: 'agent-key',
      REFRESH_TOKEN: 'test-refresh-token-not-a-real-secret',
    } as unknown as Env

    await runRefresh(env, 'cron')

    // Even with NO prior cursor, the pre-crossing baseline (90 USD) is persisted so the next run fires!
    expect(JSON.parse(objects.get(cursorKey(2))?.body ?? '{}')).toEqual({
      [alertCursorKey(20)]: {
        symbol: 'AAPL',
        price: 90,
        currency: 'USD',
        fetchedAt: '2026-08-05T10:00:00.000Z',
      },
    })
  })

  it('migrates legacy symbol-keyed R2 cursors without dropping crossings and avoids numeric symbol collisions', async () => {
    const cms = fakeCms()
    const env = {
      EMAIL: createFakeMailer().binding,
      MEMBER_MAIL_FROM: 'no-reply@portofoliu.app',
    } as unknown as Env
    // Legacy R2 payload had bare symbol keys (no `symbol` field), including a numeric ticker "1234"
    // that matches an unrelated alert's numeric ID.
    const { bucket } = createFakeBucket([
      [
        cursorKey(2),
        {
          body: JSON.stringify({
            AAPL: { price: 90, currency: 'USD', fetchedAt: '2026-08-05T10:00:00.000Z' },
            '1234': { price: 50, currency: 'USD', fetchedAt: '2026-08-05T10:00:00.000Z' },
          }),
          uploaded: new Date(),
        },
      ],
    ])
    const errors: string[] = []
    const settled = await settleCursors(bucket, 2, errors)

    expect(errors).toEqual([])

    const aapl105: NetWorthPrice = {
      symbol: 'AAPL',
      price: 105,
      currency: 'USD',
      fetchedAt: '2026-08-05T10:15:00.000Z',
      checkedAt: '2026-08-05T10:15:00.000Z',
      source: 'yahoo',
    }
    const msft120: NetWorthPrice = {
      symbol: 'MSFT',
      price: 120,
      currency: 'USD',
      fetchedAt: '2026-08-05T10:15:00.000Z',
      checkedAt: '2026-08-05T10:15:00.000Z',
      source: 'yahoo',
    }
    const result = await evaluateAlerts(env, {
      cms: cms.client,
      owner: 2,
      ownerEmail: 'member2@example.invalid',
      alerts: [
        alertDoc({
          id: 20,
          research: null,
          holding: 10,
          rule: 'crosses-above',
          threshold: 100,
          currency: 'USD',
        }),
        alertDoc({
          id: 1234,
          research: null,
          holding: 11,
          rule: 'crosses-above',
          threshold: 100,
          currency: 'USD',
        }),
      ],
      research: new Map(),
      holdings: new Map([
        [10, holdingDoc({ id: 10, symbol: 'AAPL' })],
        [11, holdingDoc({ id: 11, symbol: 'MSFT' })],
      ]),
      prices: new Map([
        ['AAPL', aapl105],
        ['MSFT', msft120],
      ]),
      // Shared CMS price for AAPL is already 105 (updated by another tenant before deploy).
      previous: new Map([
        [
          'AAPL',
          {
            id: 1,
            symbol: 'AAPL',
            price: 105,
            currency: 'USD',
            source: 'yahoo',
            fetchedAt: '2026-08-05T10:15:00.000Z',
            checkedAt: '2026-08-05T10:15:00.000Z',
          },
        ],
      ]),
      closes: new Map(),
      cursors: settled.cursors.get(2) ?? new Map(),
      retries: [],
      now: new Date('2026-08-05T10:15:00.000Z'),
    })

    // AAPL alert 20 fires from the legacy AAPL=90 baseline, while MSFT alert 1234 does NOT falsely
    // collide with legacy numeric symbol "1234"=50.
    expect(result.fired).toBe(1)
    expect(cms.events).toHaveLength(1)
    expect(cms.events[0]?.alert).toBe(20)
    // Next cursors migrate cleanly to namespaced `alert:<id>` keys and drop legacy bare symbol keys.
    expect(result.cursors.has('AAPL')).toBe(false)
    expect(result.cursors.has('1234')).toBe(false)
    expect(result.cursors.get(alertCursorKey(20))).toEqual({
      symbol: 'AAPL',
      price: 105,
      currency: 'USD',
      fetchedAt: '2026-08-05T10:15:00.000Z',
    })
    expect(result.cursors.get(alertCursorKey(1234))).toEqual({
      symbol: 'MSFT',
      price: 120,
      currency: 'USD',
      fetchedAt: '2026-08-05T10:15:00.000Z',
    })
  })

  it('rolls back only affected alert IDs when retry persistence fails so unrelated holding 90->105->95 still fires crosses-below 100', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-08-05T10:15:00.000Z'))

    const state: { failRetryWrite: boolean; failAlertEvent: boolean; msftPrice: number } = {
      failRetryWrite: true,
      failAlertEvent: true,
      msftPrice: 105,
    }
    let liveUnix = Math.floor(Date.parse('2026-08-05T10:15:00.000Z') / 1000)

    const { bucket: baseBucket, objects } = createFakeBucket([
      [
        cursorKey(2),
        {
          body: JSON.stringify({
            [alertCursorKey(20)]: {
              symbol: 'AAPL',
              price: 90,
              currency: 'USD',
              fetchedAt: '2026-08-05T10:00:00.000Z',
            },
            [alertCursorKey(21)]: {
              symbol: 'MSFT',
              price: 90,
              currency: 'USD',
              fetchedAt: '2026-08-05T10:00:00.000Z',
            },
          }),
          uploaded: new Date(),
        },
      ],
    ])
    const conditionalBucket = {
      ...baseBucket,
      put: (key: string, value: unknown) => {
        if (state.failRetryWrite && key.startsWith('state/alert-retries/')) {
          return Promise.reject(new Error('R2 retry write failed'))
        }

        return baseBucket.put(key, value as Parameters<R2Bucket['put']>[1])
      },
    } as unknown as R2Bucket

    vi.stubGlobal('fetch', (input: unknown) => {
      const url = String(input)

      if (url.includes('/v8/finance/chart/AAPL')) {
        return Promise.resolve(yahooQuoteResponse(105, liveUnix))
      }

      if (url.includes('/v8/finance/chart/MSFT')) {
        return Promise.resolve(yahooQuoteResponse(state.msftPrice, liveUnix))
      }

      return Promise.resolve(new Response('not found', { status: 404 }))
    })

    const alertEvents: Array<Record<string, unknown>> = []
    let storedAapl: PriceDoc = {
      id: 10,
      symbol: 'AAPL',
      price: 90,
      currency: 'USD',
      source: 'yahoo',
      fetchedAt: '2026-08-05T10:00:00.000Z',
      checkedAt: '2026-08-05T10:00:00.000Z',
    }
    let storedMsft: PriceDoc = {
      id: 11,
      symbol: 'MSFT',
      price: 90,
      currency: 'USD',
      source: 'yahoo',
      fetchedAt: '2026-08-05T10:00:00.000Z',
      checkedAt: '2026-08-05T10:00:00.000Z',
    }
    let nextId = 200

    const cms: Pick<Fetcher, 'fetch'> = {
      fetch: (input, init) => {
        const url = new URL(typeof input === 'string' ? input : input.toString())
        const method = init?.method ?? 'GET'

        if (method === 'POST' && url.pathname === '/api/prices') {
          const body = JSON.parse(String(init?.body)) as Omit<PriceDoc, 'id'>
          const row = { id: nextId++, ...body }

          if (row.symbol === 'AAPL') {
            storedAapl = row
          } else if (row.symbol === 'MSFT') {
            storedMsft = row
          }

          return Promise.resolve(Response.json({ doc: row }, { status: 201 }))
        }

        if (method === 'PATCH' && url.pathname === '/api/prices') {
          const body = JSON.parse(String(init?.body)) as { checkedAt: string }
          storedAapl = { ...storedAapl, checkedAt: body.checkedAt }

          return Promise.resolve(Response.json({ docs: [storedAapl], errors: [] }))
        }

        if (method === 'POST' && url.pathname === '/api/alert-events') {
          if (state.failAlertEvent) {
            return Promise.resolve(new Response('D1 down', { status: 503 }))
          }

          const body = JSON.parse(String(init?.body)) as Record<string, unknown>
          alertEvents.push(body)

          return Promise.resolve(Response.json({ doc: { id: nextId++, ...body } }, { status: 201 }))
        }

        if (method === 'POST' || method === 'PATCH') {
          return Promise.resolve(
            Response.json({ doc: { id: nextId++, ...JSON.parse(String(init?.body ?? '{}')) } }),
          )
        }

        if (url.pathname === '/api/user-settings') {
          return Promise.resolve(Response.json({ docs: [settingsRow(2)] }))
        }

        if (url.pathname === '/api/holdings') {
          return Promise.resolve(
            Response.json({
              docs: [
                {
                  id: 2,
                  owner: 2,
                  kind: 'stock',
                  valuation: 'price-feed',
                  lifecycle: 'active',
                  symbol: 'AAPL',
                  quantity: 10,
                  closedAt: null,
                },
                {
                  id: 3,
                  owner: 2,
                  kind: 'stock',
                  valuation: 'price-feed',
                  lifecycle: 'active',
                  symbol: 'MSFT',
                  quantity: 10,
                  closedAt: null,
                },
              ],
            }),
          )
        }

        if (url.pathname === '/api/alerts') {
          return Promise.resolve(
            Response.json({
              docs: [
                {
                  id: 20,
                  owner: 2,
                  holding: 2,
                  research: null,
                  rule: 'crosses-above',
                  threshold: 100,
                  currency: 'USD',
                  lastFiredAt: null,
                  cooldownHours: 0,
                  active: true,
                },
                {
                  id: 21,
                  owner: 2,
                  holding: 3,
                  research: null,
                  rule: 'crosses-below',
                  threshold: 100,
                  currency: 'USD',
                  lastFiredAt: null,
                  cooldownHours: 0,
                  active: true,
                },
              ],
            }),
          )
        }

        if (url.pathname === MARKET_LATEST_PATH) {
          return Promise.resolve(
            Response.json({
              prices: [storedAapl, storedMsft],
              fxRates: [],
            }),
          )
        }

        return Promise.resolve(Response.json({ docs: [] }))
      },
    }

    const env = {
      CMS: cms as Fetcher,
      OPS: conditionalBucket,
      EMAIL: createFakeMailer().binding,
      MEMBER_MAIL_FROM: 'no-reply@portofoliu.app',
      AGENT_API_KEY: 'agent-key',
      REFRESH_TOKEN: 'test-refresh-token-not-a-real-secret',
    } as unknown as Env

    // Tick 1: AAPL 90 -> 105 fires alert 20, but CMS alert write + R2 retry write both fail.
    // MSFT 90 -> 105 does NOT fire alert 21, and its cursor MUST still advance to 105.
    await runRefresh(env, 'cron')

    expect(JSON.parse(objects.get(cursorKey(2))?.body ?? '{}')).toEqual({
      [alertCursorKey(20)]: {
        symbol: 'AAPL',
        price: 90,
        currency: 'USD',
        fetchedAt: '2026-08-05T10:00:00.000Z',
      },
      [alertCursorKey(21)]: {
        symbol: 'MSFT',
        price: 105,
        currency: 'USD',
        fetchedAt: '2026-08-05T10:15:00.000Z',
      },
    })

    // Tick 2: CMS & R2 recover; AAPL remains 105, MSFT drops 105 -> 95.
    // Both alert 20 (crosses-above 100) AND alert 21 (crosses-below 100) fire!
    state.failRetryWrite = false
    state.failAlertEvent = false
    state.msftPrice = 95
    vi.setSystemTime(Date.parse('2026-08-05T10:30:00.000Z'))
    liveUnix = Math.floor(Date.parse('2026-08-05T10:30:00.000Z') / 1000)

    await runRefresh(env, 'cron')

    expect(alertEvents.map((event) => Number(event['alert'])).sort((a, b) => a - b)).toEqual([
      20, 21,
    ])
  })
})
