import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { retryKey } from '../src/alertRetry'
import { BACKOFF_KEY } from '../src/quoteBackoff'
import { runRefresh } from '../src/run'
import { createFakeBucket, type FakeBucket } from './fakes/bindings'
import {
  askedOwners,
  type CmsRequest,
  cmsBinding,
  feedRow,
  LATEST_MARKET,
  type Row,
  refreshEnv,
  settingsRow,
} from './fakes/cmsFetch'
import { YAHOO_CHART_FIXTURES } from './fixtures/yahoo'

const tenants = (...owners: readonly number[]) =>
  owners.map((owner) => settingsRow(owner, { baseCurrency: 'EUR' }))

const unavailable = () =>
  new Response('{"errors":[{"message":"D1 is unavailable"}]}', { status: 503 })

const refused = () => new Response('{"errors":[{"message":"unknown field"}]}', { status: 400 })

describe('runRefresh', () => {
  it('finishes the run and records the reason when the watched-research read fails', async () => {
    const summary = await runRefresh(
      refreshEnv({ 'GET /api/user-settings': tenants(1), 'GET /api/research': refused }),
      'manual',
    )

    expect(summary.symbols).toEqual([])
    expect(
      summary.errors.some((entry) => entry.startsWith('tenant 1: watched research lookup:')),
    ).toBe(true)
    expect(summary.trigger).toBe('manual')
  })

  it('serves every tenant, not only the first', async () => {
    const summary = await runRefresh(
      refreshEnv({ 'GET /api/user-settings': tenants(1, 2) }),
      'manual',
    )

    expect(summary.tenants).toBe(2)
    expect(summary.perTenant.map((tenant) => tenant.owner)).toEqual([1, 2])
    expect(summary.snapshotsWritten).toBe(2)
  })

  it('skips every tenant’s snapshot when the shared holdings read fails', async () => {
    const summary = await runRefresh(
      refreshEnv({ 'GET /api/user-settings': tenants(1, 2), 'GET /api/holdings': refused }),
      'manual',
    )

    expect(summary.perTenant.map((tenant) => tenant.snapshotAction)).toEqual([
      'skipped-unreadable',
      'skipped-unreadable',
    ])
    expect(summary.snapshotsWritten).toBe(0)
    expect(
      summary.errors
        .filter((entry) => / holdings lookup: /.test(entry))
        .map((entry) => entry.split(':')[0]),
    ).toEqual(['tenant 1', 'tenant 2'])
  })
})

interface Ledger {
  readonly holdings: (owner: number) => readonly Row[]
  readonly research?: (owner: number) => readonly Row[]
  readonly fxRates?: readonly unknown[]
  readonly prices?: readonly unknown[]
  readonly bucket?: FakeBucket
  readonly failAlertEvents?: boolean
  readonly failMarket?: boolean
  readonly duringRun?: () => void
}

interface Written {
  readonly method: string
  readonly path: string
  readonly body: unknown
}

interface Recorded {
  readonly env: Env
  readonly writes: () => readonly Written[]
  readonly fxWrites: () => number
  readonly fxConfirms: () => readonly (string | null)[]
  readonly holdingsReads: () => number
  readonly settingsOwners: () => readonly (string | null)[]
}

const recordingEnv = (settings: readonly Row[], ledger: Ledger): Recorded => {
  const log: CmsRequest[] = []
  const sent = (method: string, path: string): readonly CmsRequest[] =>
    log.filter((request) => request.method === method && request.url.pathname === path)
  const writes = () =>
    log
      .filter(({ method }) => method === 'POST' || method === 'PATCH')
      .map(({ method, url, body }) => ({ method, path: url.pathname, body }))

  const cms = cmsBinding(
    {
      'GET /api/user-settings': settings,
      'GET /api/holdings': (request) => {
        ledger.duringRun?.()

        return askedOwners(request).flatMap(ledger.holdings)
      },
      ...(ledger.research === undefined
        ? {}
        : {
            'GET /api/research': (request) => {
              const rowsFor = ledger.research
              return rowsFor === undefined ? [] : askedOwners(request).flatMap(rowsFor)
            },
          }),
      [LATEST_MARKET]: () =>
        ledger.failMarket === true
          ? unavailable()
          : Response.json({ prices: ledger.prices ?? [], fxRates: ledger.fxRates ?? [] }),
      ...(ledger.failAlertEvents === true ? { 'POST /api/alert-events': unavailable } : {}),
    },
    log,
  )

  return {
    env: refreshEnv({}, { CMS: cms, OPS: (ledger.bucket ?? createFakeBucket()).bucket }),
    writes,
    fxWrites: () => writes().filter(({ path }) => path === '/api/fx-rates').length,
    fxConfirms: () =>
      sent('PATCH', '/api/fx-rates').map(({ url }) => url.searchParams.get('where[id][in]')),
    holdingsReads: () => sent('GET', '/api/holdings').length,
    settingsOwners: () =>
      sent('GET', '/api/user-settings').map(({ url }) =>
        url.searchParams.get('where[owner][equals]'),
      ),
  }
}

const appleHolding = (owner: number) => [feedRow(owner, owner, 'AAPL', owner * 100)]

const stubProviders = (): {
  readonly fxCalls: () => readonly string[]
  readonly quoteCalls: () => readonly string[]
} => {
  const fxCalls: string[] = []
  const quoteCalls: string[] = []

  vi.stubGlobal('fetch', (input: unknown) => {
    const url = String(input)

    if (url.startsWith('https://api.frankfurter.dev/')) {
      fxCalls.push(url)

      return Promise.resolve(
        Response.json({ amount: 1, base: 'EUR', date: '2026-07-31', rates: { USD: 1.25 } }),
      )
    }

    if (url.startsWith('https://query1.finance.yahoo.com/v8/finance/chart/AAPL')) {
      quoteCalls.push(url)

      return Promise.resolve(Response.json(YAHOO_CHART_FIXTURES.aapl))
    }

    return Promise.resolve(new Response('not stubbed', { status: 404 }))
  })

  return { fxCalls: () => fxCalls, quoteCalls: () => quoteCalls }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('runRefresh across tenants', () => {
  it('reads two tenants’ holdings in one query and values each tenant on their own rows', async () => {
    stubProviders()
    const recorded = recordingEnv(tenants(1, 2), { holdings: appleHolding })
    const summary = await runRefresh(recorded.env, 'manual')

    expect(recorded.holdingsReads()).toBe(1)
    expect(summary.perTenant.map((tenant) => tenant.heldSymbols)).toEqual([['AAPL'], ['AAPL']])
    expect(summary.perTenant[0]?.totalValue).toBeCloseTo(24_712.8, 6)
    expect(summary.perTenant[1]?.totalValue).toBeCloseTo(49_425.6, 6)
  })

  it('asks the fx provider once for two tenants that share a base currency', async () => {
    const providers = stubProviders()
    const recorded = recordingEnv(tenants(1, 2), { holdings: appleHolding })
    const summary = await runRefresh(recorded.env, 'manual')

    expect(providers.fxCalls()).toEqual([
      'https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD',
    ])
    expect(recorded.fxWrites()).toBe(1)
    expect(summary.fxWritten).toBe(1)
    expect(summary.perTenant.map((tenant) => tenant.unvaluedCount)).toEqual([0, 0])
    expect(summary.errors).toEqual([])
  })

  it.each([
    { hours: 3, confirmed: ['9'] },
    { hours: 1, confirmed: [] },
  ])(
    'confirms a rate checked $hours h ago by the strictest threshold among the tenants on its base',
    async ({ hours, confirmed }) => {
      stubProviders()
      const stored = {
        id: 9,
        base: 'EUR',
        quote: 'USD',
        rate: 1.25,
        source: 'frankfurter',
        fetchedAt: '2026-07-31T00:00:00.000Z',
        checkedAt: new Date(Date.now() - hours * 60 * 60 * 1000).toISOString(),
      }
      const recorded = recordingEnv(
        [...tenants(1), settingsRow(2, { baseCurrency: 'EUR', fxStaleAfterHours: 8 })],
        { holdings: appleHolding, fxRates: [stored] },
      )
      const summary = await runRefresh(recorded.env, 'manual')

      expect(recorded.fxConfirms()).toEqual(confirmed)
      expect(summary).toMatchObject({ fxConfirmed: confirmed.length, fxWritten: 0 })
    },
  )

  it('reads holdings once for six tenants', async () => {
    stubProviders()
    const recorded = recordingEnv(tenants(1, 2, 3, 4, 5, 6), { holdings: () => [] })
    const summary = await runRefresh(recorded.env, 'manual')

    expect(recorded.holdingsReads()).toBe(1)
    expect(summary.snapshotsWritten).toBe(6)
  })

  it('retries a crossing a run could not record, and forgets one whose member left', async () => {
    stubProviders()
    const owed = (owner: number, alert: number) => ({
      owner,
      alert,
      firedAt: '2026-08-05T12:00:00.000Z',
      message: 'AAPL crossed above 200.00 at 210.00 USD',
      price: 210,
      currency: 'USD',
      link: `/holdings/${alert}/edit`,
    })
    const bucket = createFakeBucket([
      [retryKey(1), { body: JSON.stringify([owed(1, 5)]), uploaded: new Date() }],
      [retryKey(99), { body: JSON.stringify([owed(99, 6)]), uploaded: new Date() }],
    ])
    const recorded = recordingEnv(tenants(1, 2), { holdings: () => [], bucket })
    const summary = await runRefresh(recorded.env, 'manual')

    expect(recorded.writes().filter((write) => write.path.startsWith('/api/alert'))).toEqual([
      {
        method: 'POST',
        path: '/api/alert-events',
        body: {
          owner: 1,
          alert: 5,
          firedAt: '2026-08-05T12:00:00.000Z',
          message: 'AAPL crossed above 200.00 at 210.00 USD',
          price: 210,
          currency: 'USD',
        },
      },
      { method: 'PATCH', path: '/api/alerts/5', body: { lastFiredAt: '2026-08-05T12:00:00.000Z' } },
    ])
    expect(summary.perTenant.map((tenant) => tenant.alertsFired)).toEqual([1, 0])
    expect([...bucket.objects.keys()]).toEqual([])
  })

  it('keeps a crossing for the next run when its event cannot be written', async () => {
    stubProviders()
    const firing = {
      owner: 2,
      alert: 7,
      firedAt: '2026-08-05T12:00:00.000Z',
      message: 'AAPL crossed below 150.00 at 140.00 USD',
      price: 140,
      currency: 'USD',
      link: '/research/3',
    }
    const bucket = createFakeBucket([
      [retryKey(2), { body: JSON.stringify([firing]), uploaded: new Date() }],
    ])
    const recorded = recordingEnv(tenants(1, 2), {
      holdings: () => [],
      bucket,
      failAlertEvents: true,
    })
    const summary = await runRefresh(recorded.env, 'manual')

    expect(JSON.parse(bucket.objects.get(retryKey(2))?.body ?? '[]')).toEqual([firing])
    expect(summary.errors.some((entry) => entry.startsWith('tenant 2: alert 7 event write'))).toBe(
      true,
    )
  })

  it('stores no price, rate or snapshot when the stored market cannot be read', async () => {
    const providers = stubProviders()
    const recorded = recordingEnv(tenants(1), { holdings: appleHolding, failMarket: true })

    await expect(runRefresh(recorded.env, 'manual')).rejects.toThrow(/stored market lookup/)
    expect(providers.quoteCalls()).toEqual([])
    expect(recorded.writes()).toEqual([])
  })

  it('names the stage a run threw in', async () => {
    const recorded = recordingEnv([], { holdings: () => [] })

    await expect(runRefresh(recorded.env, 'manual')).rejects.toThrow(
      /^no active member has a readable user-settings row — check the owner status and that the agent can read users \(threw in gather; gather \d+ ms, quotes 0 ms, fx 0 ms, tenants 0 ms, fetch log 0 ms\)$/,
    )
  })
})

const storedApple = (checkedAt: string) => ({
  id: 7,
  symbol: 'AAPL',
  price: 200,
  currency: 'USD',
  source: 'yahoo',
  fetchedAt: '2026-07-31T00:00:00.000Z',
  checkedAt,
})

const usdRate = {
  id: 3,
  base: 'EUR',
  quote: 'USD',
  rate: 1.25,
  source: 'frankfurter',
  fetchedAt: new Date().toISOString(),
  checkedAt: new Date().toISOString(),
}

describe('runRefresh for one member', () => {
  let hour = 0

  beforeEach(() => {
    hour += 1
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2027-01-04T00:00:00.000Z') + hour * 3_600_000)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('reads only that member’s settings and writes only their snapshot', async () => {
    stubProviders()
    const recorded = recordingEnv(tenants(2), { holdings: appleHolding })
    const summary = await runRefresh(recorded.env, 'member', 20_000, 2)

    expect(recorded.settingsOwners()).toEqual(['2'])
    expect(summary.perTenant.map((tenant) => tenant.owner)).toEqual([2])
    expect(
      recorded
        .writes()
        .filter((write) => write.path === '/api/snapshots')
        .map((w) => w.body),
    ).toEqual([expect.objectContaining({ owner: 2 })])
  })

  it('reuses a quote checked under two minutes ago instead of asking upstream', async () => {
    const providers = stubProviders()
    const recorded = recordingEnv(tenants(1), {
      holdings: appleHolding,
      prices: [storedApple(new Date(Date.now() - 60_000).toISOString())],
      fxRates: [usdRate],
    })
    const summary = await runRefresh(recorded.env, 'member', 20_000, 1)

    expect(providers.quoteCalls()).toEqual([])
    expect(recorded.writes().filter((write) => write.path === '/api/prices')).toEqual([])
    expect(summary.perTenant[0]?.totalValue).toBeCloseTo(16_000, 6)
  })

  it('asks upstream again once the stored quote is two minutes old', async () => {
    const providers = stubProviders()
    const recorded = recordingEnv(tenants(1), {
      holdings: appleHolding,
      prices: [storedApple(new Date(Date.now() - 120_000).toISOString())],
      fxRates: [usdRate],
    })

    await runRefresh(recorded.env, 'member', 20_000, 1)

    expect(providers.quoteCalls()).toHaveLength(1)
  })

  it('reuses an answer from a minute ago that left the stored row untouched', async () => {
    const providers = stubProviders()
    const recorded = recordingEnv(tenants(1), {
      holdings: appleHolding,
      prices: [storedApple(new Date(Date.now() - 600_000).toISOString())],
      fxRates: [usdRate],
    })

    await runRefresh(recorded.env, 'member', 20_000, 1)
    vi.setSystemTime(Date.now() + 60_000)
    await runRefresh(recorded.env, 'member', 20_000, 1)

    expect(providers.quoteCalls()).toHaveLength(1)
  })

  it('leaves another member’s owed crossings as they stand when they change meanwhile', async () => {
    stubProviders()
    const firing = {
      owner: 2,
      alert: 7,
      firedAt: '2026-08-05T12:00:00.000Z',
      message: 'AAPL crossed below 150.00 at 140.00 USD',
      price: 140,
      currency: 'USD',
      link: '/research/3',
    }
    const bucket = createFakeBucket([
      [retryKey(2), { body: JSON.stringify([firing]), uploaded: new Date() }],
    ])
    const recorded = recordingEnv(tenants(1), {
      holdings: () => [],
      bucket,
      duringRun: () => bucket.objects.delete(retryKey(2)),
    })

    await runRefresh(recorded.env, 'member', 20_000, 1)

    expect([...bucket.objects.keys()]).toEqual([])
  })

  it('still asks upstream for a fresh quote on a fleet run', async () => {
    const providers = stubProviders()
    const recorded = recordingEnv(tenants(1), {
      holdings: appleHolding,
      prices: [storedApple(new Date().toISOString())],
      fxRates: [usdRate],
    })

    await runRefresh(recorded.env, 'manual')

    expect(providers.quoteCalls()).toHaveLength(1)
  })

  it('leaves fleet quote backoff untouched on a member refresh, while fleet runs still record it', async () => {
    stubProviders()
    const watchedMiss = (owner: number) => [
      { id: 50 + owner, owner, quoteSymbol: 'MISS.DE', status: 'watchlist' },
    ]
    const memberBucket = createFakeBucket()
    const memberRun = recordingEnv(tenants(1), {
      holdings: () => [],
      research: watchedMiss,
      bucket: memberBucket,
    })

    const memberSummary = await runRefresh(memberRun.env, 'member', 20_000, 1)

    expect(memberSummary.watchedFailed).toBe(1)
    expect(memberBucket.objects.has(BACKOFF_KEY)).toBe(false)

    const fleetBucket = createFakeBucket()
    const fleetRun = recordingEnv(tenants(1), {
      holdings: () => [],
      research: watchedMiss,
      bucket: fleetBucket,
    })

    await runRefresh(fleetRun.env, 'cron')

    expect(fleetBucket.objects.has(BACKOFF_KEY)).toBe(true)
    expect(JSON.parse(fleetBucket.objects.get(BACKOFF_KEY)?.body ?? '{}')).toMatchObject({
      'MISS.DE': { consecutiveFailures: 1 },
    })
  })

  it('honours existing backoff read-only on a member refresh without clearing resolved entries', async () => {
    const providers = stubProviders()
    const retryAfter = new Date(Date.now() + 60 * 60_000).toISOString()
    const initialBody = JSON.stringify({
      'MISS.DE': { consecutiveFailures: 3, retryAfter },
      AAPL: { consecutiveFailures: 3, retryAfter },
    })
    const bucket = createFakeBucket([[BACKOFF_KEY, { body: initialBody, uploaded: new Date() }]])
    const recorded = recordingEnv(tenants(1), {
      holdings: appleHolding,
      research: (owner) => [{ id: 50 + owner, owner, quoteSymbol: 'MISS.DE', status: 'watchlist' }],
      bucket,
      fxRates: [usdRate],
    })

    const summary = await runRefresh(recorded.env, 'member', 20_000, 1)

    expect(summary.symbols).toEqual(['AAPL'])
    expect(providers.quoteCalls()).toHaveLength(1)
    expect(bucket.objects.get(BACKOFF_KEY)?.body).toBe(initialBody)
  })
})
