import { MARKET_LATEST_PATH } from '@portfolio/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { retryKey } from '../src/alertRetry'
import { runRefresh } from '../src/run'
import { createFakeBucket, createFakeMailer, type FakeBucket } from './fakes/bindings'
import { YAHOO_CHART_FIXTURES } from './fixtures/yahoo'

const settingsRow = (owner: number) => ({
  id: owner,
  owner: { id: owner, email: `tenant${owner}@example.invalid`, status: 'active' },
  baseCurrency: 'EUR',
  priceStaleAfterMinutes: 120,
  fxStaleAfterHours: 36,
  manualValueStaleAfterDays: 180,
})

const SETTINGS = { docs: [settingsRow(1)] }

const TWO_TENANTS = { docs: [settingsRow(1), settingsRow(2)] }

interface Stub {
  readonly settings: unknown
  readonly research?: () => Response
  readonly holdings?: () => Response
}

const envWith = (stub: Stub): Env => {
  const cms: Pick<Fetcher, 'fetch'> = {
    fetch: (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString())

      if (url.pathname === '/api/snapshots' && init?.method === 'POST') {
        return Promise.resolve(
          Response.json({ doc: { id: 1, date: '', baseCurrency: 'EUR', totalValue: 0 } }),
        )
      }

      if (url.pathname === '/api/user-settings') {
        return Promise.resolve(Response.json(stub.settings))
      }

      if (url.pathname === '/api/research') {
        return Promise.resolve(stub.research?.() ?? Response.json({ docs: [] }))
      }

      if (url.pathname === '/api/holdings') {
        return Promise.resolve(stub.holdings?.() ?? Response.json({ docs: [] }))
      }

      if (url.pathname === '/api/snapshots') {
        return Promise.resolve(Response.json({ doc: null, docs: [] }))
      }

      return Promise.resolve(Response.json({ docs: [] }))
    },
  }

  return {
    CMS: cms as Fetcher,
    OPS: createFakeBucket().bucket,
    AGENT_API_KEY: 'agent-key',
    REFRESH_TOKEN: 'test-refresh-token-not-a-real-secret',
  } as unknown as Env
}

const refused = () => new Response('{"errors":[{"message":"unknown field"}]}', { status: 400 })

describe('runRefresh', () => {
  it('finishes the run and records the reason when the watched-research read fails', async () => {
    const summary = await runRefresh(envWith({ settings: SETTINGS, research: refused }), 'manual')

    expect(summary.symbols).toEqual([])
    expect(
      summary.errors.some((entry) => entry.startsWith('tenant 1: watched research lookup:')),
    ).toBe(true)
    expect(summary.trigger).toBe('manual')
  })

  it('serves every tenant, not only the first', async () => {
    const summary = await runRefresh(envWith({ settings: TWO_TENANTS }), 'manual')

    expect(summary.tenants).toBe(2)
    expect(summary.perTenant.map((tenant) => tenant.owner)).toEqual([1, 2])
    expect(summary.snapshotsWritten).toBe(2)
  })

  it('skips every tenant’s snapshot when the shared holdings read fails', async () => {
    const summary = await runRefresh(
      envWith({ settings: TWO_TENANTS, holdings: refused }),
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
  readonly holdings: (owner: number) => readonly unknown[]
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
  readonly writes: readonly Written[]
  readonly fxWrites: () => number
  readonly fxConfirms: () => readonly (string | null)[]
  readonly holdingsReads: () => number
  readonly settingsOwners: () => readonly (string | null)[]
}

const recordingEnv = (settings: unknown, ledger: Ledger): Recorded => {
  let fxWrites = 0
  let holdingsReads = 0
  const settingsOwners: (string | null)[] = []
  const fxConfirms: (string | null)[] = []
  const writes: Written[] = []

  const respond = (input: RequestInfo | URL, init?: RequestInit): Response => {
    const url = new URL(typeof input === 'string' ? input : input.toString())

    if (
      ledger.failAlertEvents === true &&
      url.pathname === '/api/alert-events' &&
      init?.method === 'POST'
    ) {
      return new Response('{"errors":[{"message":"D1 is unavailable"}]}', { status: 503 })
    }

    if (ledger.failMarket === true && url.pathname === MARKET_LATEST_PATH) {
      return new Response('{"errors":[{"message":"D1 is unavailable"}]}', { status: 503 })
    }

    if (init?.method === 'POST' || init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>

      writes.push({ method: init.method, path: url.pathname, body })
      fxWrites += url.pathname === '/api/fx-rates' ? 1 : 0

      if (init.method === 'PATCH' && url.pathname === '/api/fx-rates') {
        fxConfirms.push(url.searchParams.get('where[id][in]'))
      }

      const bulkIds = url.searchParams.get('where[id][in]')

      if (init.method === 'PATCH' && bulkIds !== null) {
        const docs = bulkIds
          .split(',')
          .filter((raw) => raw !== '')
          .map((raw) => ({ id: Number(raw), ...body }))

        return Response.json({ docs, errors: [] })
      }

      return Response.json({ doc: { id: 1, ...body } })
    }

    if (url.pathname === '/api/user-settings') {
      settingsOwners.push(url.searchParams.get('where[owner][equals]'))

      return Response.json(settings)
    }

    if (url.pathname === '/api/holdings') {
      holdingsReads += 1
      ledger.duringRun?.()

      const owners = (url.searchParams.get('where[owner][in]') ?? '').split(',').map(Number)

      return Response.json({ docs: owners.flatMap(ledger.holdings) })
    }

    return Response.json(
      url.pathname === MARKET_LATEST_PATH
        ? { prices: ledger.prices ?? [], fxRates: ledger.fxRates ?? [] }
        : { docs: [] },
    )
  }

  const cms: Pick<Fetcher, 'fetch'> = {
    fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise.resolve(respond(input, init)),
  }

  return {
    env: {
      CMS: cms as Fetcher,
      OPS: (ledger.bucket ?? createFakeBucket()).bucket,
      EMAIL: createFakeMailer().binding,
      MEMBER_MAIL_FROM: 'no-reply@portofoliu.app',
      AGENT_API_KEY: 'agent-key',
      REFRESH_TOKEN: 'test-refresh-token-not-a-real-secret',
    } as unknown as Env,
    writes,
    fxWrites: () => fxWrites,
    fxConfirms: () => fxConfirms,
    holdingsReads: () => holdingsReads,
    settingsOwners: () => settingsOwners,
  }
}

const appleHolding = (owner: number) => [
  {
    id: owner,
    owner,
    kind: 'stock',
    valuation: 'price-feed',
    symbol: 'AAPL',
    quantity: owner * 100,
    closedAt: null,
  },
]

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

const tenantsOf = (...owners: readonly number[]) => ({ docs: owners.map(settingsRow) })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('runRefresh across tenants', () => {
  it('reads two tenants’ holdings in one query and values each tenant on their own rows', async () => {
    stubProviders()
    const recorded = recordingEnv(tenantsOf(1, 2), { holdings: appleHolding })
    const summary = await runRefresh(recorded.env, 'manual')

    expect(recorded.holdingsReads()).toBe(1)
    expect(summary.perTenant.map((tenant) => tenant.heldSymbols)).toEqual([['AAPL'], ['AAPL']])
    expect(summary.perTenant[0]?.totalValue).toBeCloseTo(24_712.8, 6)
    expect(summary.perTenant[1]?.totalValue).toBeCloseTo(49_425.6, 6)
  })

  it('asks the fx provider once for two tenants that share a base currency', async () => {
    const providers = stubProviders()
    const recorded = recordingEnv(tenantsOf(1, 2), { holdings: appleHolding })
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
        { docs: [settingsRow(1), { ...settingsRow(2), fxStaleAfterHours: 8 }] },
        { holdings: appleHolding, fxRates: [stored] },
      )
      const summary = await runRefresh(recorded.env, 'manual')

      expect(recorded.fxConfirms()).toEqual(confirmed)
      expect(summary).toMatchObject({ fxConfirmed: confirmed.length, fxWritten: 0 })
    },
  )

  it('reads holdings once for six tenants', async () => {
    stubProviders()
    const recorded = recordingEnv(tenantsOf(1, 2, 3, 4, 5, 6), { holdings: () => [] })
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
    const recorded = recordingEnv(tenantsOf(1, 2), { holdings: () => [], bucket })
    const summary = await runRefresh(recorded.env, 'manual')

    expect(recorded.writes.filter((write) => write.path.startsWith('/api/alert'))).toEqual([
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
    const recorded = recordingEnv(tenantsOf(1, 2), {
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
    const recorded = recordingEnv(tenantsOf(1), { holdings: appleHolding, failMarket: true })

    await expect(runRefresh(recorded.env, 'manual')).rejects.toThrow(/stored market lookup/)
    expect(providers.quoteCalls()).toEqual([])
    expect(recorded.writes).toEqual([])
  })

  it('names the stage a run threw in', async () => {
    const recorded = recordingEnv({ docs: [] }, { holdings: () => [] })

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
    const recorded = recordingEnv(tenantsOf(2), { holdings: appleHolding })
    const summary = await runRefresh(recorded.env, 'member', 20_000, 2)

    expect(recorded.settingsOwners()).toEqual(['2'])
    expect(summary.perTenant.map((tenant) => tenant.owner)).toEqual([2])
    expect(
      recorded.writes.filter((write) => write.path === '/api/snapshots').map((w) => w.body),
    ).toEqual([expect.objectContaining({ owner: 2 })])
  })

  it('reuses a quote checked under two minutes ago instead of asking upstream', async () => {
    const providers = stubProviders()
    const recorded = recordingEnv(tenantsOf(1), {
      holdings: appleHolding,
      prices: [storedApple(new Date(Date.now() - 60_000).toISOString())],
      fxRates: [usdRate],
    })
    const summary = await runRefresh(recorded.env, 'member', 20_000, 1)

    expect(providers.quoteCalls()).toEqual([])
    expect(recorded.writes.filter((write) => write.path === '/api/prices')).toEqual([])
    expect(summary.perTenant[0]?.totalValue).toBeCloseTo(16_000, 6)
  })

  it('asks upstream again once the stored quote is two minutes old', async () => {
    const providers = stubProviders()
    const recorded = recordingEnv(tenantsOf(1), {
      holdings: appleHolding,
      prices: [storedApple(new Date(Date.now() - 120_000).toISOString())],
      fxRates: [usdRate],
    })

    await runRefresh(recorded.env, 'member', 20_000, 1)

    expect(providers.quoteCalls()).toHaveLength(1)
  })

  it('reuses an answer from a minute ago that left the stored row untouched', async () => {
    const providers = stubProviders()
    const recorded = recordingEnv(tenantsOf(1), {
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
    const recorded = recordingEnv(tenantsOf(1), {
      holdings: () => [],
      bucket,
      duringRun: () => bucket.objects.delete(retryKey(2)),
    })

    await runRefresh(recorded.env, 'member', 20_000, 1)

    expect([...bucket.objects.keys()]).toEqual([])
  })

  it('still asks upstream for a fresh quote on a fleet run', async () => {
    const providers = stubProviders()
    const recorded = recordingEnv(tenantsOf(1), {
      holdings: appleHolding,
      prices: [storedApple(new Date().toISOString())],
      fxRates: [usdRate],
    })

    await runRefresh(recorded.env, 'manual')

    expect(providers.quoteCalls()).toHaveLength(1)
  })
})
