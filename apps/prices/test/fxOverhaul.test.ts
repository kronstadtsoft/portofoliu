import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FxRateDoc, PriceDoc, UserSettingsDoc } from '../src/cmsTypes'
import { fetchFxRates } from '../src/fx'
import { settleSharedFx, storeFxRates } from '../src/fxStage'
import { buildWeeklyReport } from '../src/report'
import { runTenant, type SharedPrices, type TenantWork } from '../src/tenantRun'
import { fakeCms, holdingDoc, OWNER, SNAPSHOT_DATE } from './fakes/cms'

const RUN_AT = new Date('2026-11-15T12:00:00.000Z')

const RUN_ISO = RUN_AT.toISOString()

const FRIDAY_ECB = '2026-11-13T00:00:00.000Z'

const SATURDAY_ER = '2026-11-14T00:00:00.000Z'

const LEGACY_FRIDAY_ER = '2026-11-13T00:02:31.000Z'

const OLD_CHECKED_AT = '2026-11-13T18:00:00.000Z'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('November EUR/USD er-api vs frankfurter resolution', () => {
  it('lets frankfurter confirm a same-day legacy er-api row across a 0.58% spread', async () => {
    const cms = fakeCms()
    const stored: FxRateDoc = {
      id: 10,
      base: 'EUR',
      quote: 'USD',
      rate: 1.0581,
      source: 'er-api',
      fetchedAt: LEGACY_FRIDAY_ER,
      checkedAt: OLD_CHECKED_AT,
    }
    const result = await storeFxRates(
      cms.client,
      'EUR',
      {
        source: 'frankfurter',
        rates: [{ base: 'EUR', quote: 'USD', rate: 1.052, at: FRIDAY_ECB, source: 'frankfurter' }],
        attempts: [{ source: 'frankfurter', ok: true, message: '1 of 1 rates' }],
      },
      new Map([['USD', stored]]),
      RUN_AT,
      540,
    )

    expect(cms.fxRates).toHaveLength(0)
    expect(cms.confirmed).toEqual([{ collection: 'fx-rates', ids: [10], checkedAt: RUN_ISO }])
    expect(result.confirmed).toBe(1)
    expect(result.logs).toEqual([])
    expect(result.errors).toEqual([])
  })

  it('prevents a Saturday er-api fallback write from trapping frankfurter in a weekend not-confirmed loop', async () => {
    const cms = fakeCms()
    const saturdayEr: FxRateDoc = {
      id: 11,
      base: 'EUR',
      quote: 'USD',
      rate: 1.0581,
      source: 'er-api',
      fetchedAt: SATURDAY_ER,
      checkedAt: '2026-11-14T01:00:00.000Z',
    }
    const result = await storeFxRates(
      cms.client,
      'EUR',
      {
        source: 'frankfurter',
        rates: [{ base: 'EUR', quote: 'USD', rate: 1.052, at: FRIDAY_ECB, source: 'frankfurter' }],
        attempts: [{ source: 'frankfurter', ok: true, message: '1 of 1 rates' }],
      },
      new Map([['USD', saturdayEr]]),
      RUN_AT,
      540,
    )

    expect(cms.confirmed).toEqual([{ collection: 'fx-rates', ids: [11], checkedAt: RUN_ISO }])
    expect(result.confirmed).toBe(1)
    expect(result.logs).toEqual([])
  })

  it('does not let er-api overwrite a same-day frankfurter row', async () => {
    const cms = fakeCms()
    const fridayFrankfurter: FxRateDoc = {
      id: 12,
      base: 'EUR',
      quote: 'USD',
      rate: 1.052,
      source: 'frankfurter',
      fetchedAt: FRIDAY_ECB,
      checkedAt: OLD_CHECKED_AT,
    }
    const result = await storeFxRates(
      cms.client,
      'EUR',
      {
        source: 'er-api',
        rates: [{ base: 'EUR', quote: 'USD', rate: 1.0581, at: FRIDAY_ECB, source: 'er-api' }],
        attempts: [{ source: 'er-api', ok: true, message: '1 of 1 rates' }],
      },
      new Map([['USD', fridayFrankfurter]]),
      RUN_AT,
      540,
    )

    expect(cms.fxRates).toHaveLength(0)
    expect(cms.confirmed).toEqual([{ collection: 'fx-rates', ids: [12], checkedAt: RUN_ISO }])
    expect(result.written).toBe(0)
    expect(result.confirmed).toBe(1)
    expect(result.logs).toEqual([])
  })

  it('keeps strict 0.5% tolerance when the same provider disagrees with itself', async () => {
    const cms = fakeCms()
    const fridayFrankfurter: FxRateDoc = {
      id: 13,
      base: 'EUR',
      quote: 'USD',
      rate: 1.052,
      source: 'frankfurter',
      fetchedAt: FRIDAY_ECB,
      checkedAt: OLD_CHECKED_AT,
    }
    const result = await storeFxRates(
      cms.client,
      'EUR',
      {
        source: 'frankfurter',
        rates: [{ base: 'EUR', quote: 'USD', rate: 1.061, at: FRIDAY_ECB, source: 'frankfurter' }],
        attempts: [{ source: 'frankfurter', ok: true, message: '1 of 1 rates' }],
      },
      new Map([['USD', fridayFrankfurter]]),
      RUN_AT,
      540,
    )

    expect(cms.confirmed).toEqual([])
    expect(result.confirmed).toBe(0)
    expect(result.logs[0]?.message).toContain('not confirmed —')
  })
})

describe('mixed-provider FX coverage', () => {
  it('fills missing currencies from er-api when frankfurter returns only a subset and persists each true source', async () => {
    vi.stubGlobal('fetch', (input: unknown) => {
      const url = String(input)

      if (url.startsWith('https://api.frankfurter.dev/')) {
        return Promise.resolve(
          Response.json({
            amount: 1,
            base: 'EUR',
            date: '2026-11-13',
            rates: { USD: 1.052, GBP: 0.831 },
          }),
        )
      }

      if (url.startsWith('https://open.er-api.com/')) {
        return Promise.resolve(
          Response.json({
            result: 'success',
            time_last_update_unix: Math.floor(Date.parse('2026-11-13T00:02:31.000Z') / 1000),
            base_code: 'EUR',
            rates: { USD: 1.058, GBP: 0.835, RON: 4.976 },
          }),
        )
      }

      return Promise.resolve(new Response('not found', { status: 404 }))
    })

    const outcome = await fetchFxRates('EUR', ['USD', 'GBP', 'RON'])

    expect(outcome.rates).toEqual([
      { base: 'EUR', quote: 'USD', rate: 1.052, at: FRIDAY_ECB, source: 'frankfurter' },
      { base: 'EUR', quote: 'GBP', rate: 0.831, at: FRIDAY_ECB, source: 'frankfurter' },
      { base: 'EUR', quote: 'RON', rate: 4.976, at: FRIDAY_ECB, source: 'er-api' },
    ])
    expect(outcome.attempts).toEqual([
      { source: 'frankfurter', ok: true, message: '2 of 3 rates' },
      { source: 'er-api', ok: true, message: '1 of 1 rates' },
    ])

    const cms = fakeCms()
    const stage = await storeFxRates(cms.client, 'EUR', outcome, new Map(), RUN_AT, 540)

    expect(stage.written).toBe(3)
    expect(cms.fxRates.map((row) => [row.quote, row.source, row.rate])).toEqual([
      ['USD', 'frankfurter', 1.052],
      ['GBP', 'frankfurter', 0.831],
      ['RON', 'er-api', 4.976],
    ])
  })

  it('logs an FX <base> failure row when frankfurter returns a subset and er-api fails for the rest', async () => {
    vi.stubGlobal('fetch', (input: unknown) => {
      const url = String(input)

      if (url.startsWith('https://api.frankfurter.dev/')) {
        return Promise.resolve(
          Response.json({
            amount: 1,
            base: 'EUR',
            date: '2026-11-13',
            rates: { USD: 1.052, GBP: 0.831 },
          }),
        )
      }

      if (url.startsWith('https://open.er-api.com/')) {
        return Promise.resolve(new Response('unavailable', { status: 503 }))
      }

      return Promise.resolve(new Response('not found', { status: 404 }))
    })

    const cms = fakeCms()
    const result = await settleSharedFx(
      cms.client,
      new Map([['EUR', ['USD', 'GBP', 'RON']]]),
      [],
      new AbortController().signal,
      RUN_AT,
      new Map([['EUR', 540]]),
    )

    expect(result.written).toBe(2)
    expect(result.errors).toEqual([
      expect.stringContaining('incomplete fx coverage for EUR (missing RON)'),
    ])
    expect(result.logs).toEqual([
      {
        symbol: 'FX EUR',
        source: 'er-api',
        ok: false,
        message: 'er-api: http: er-api answered 503',
        at: RUN_ISO,
      },
    ])

    const report = buildWeeklyReport(
      result.logs.map((entry) => ({
        symbol: entry.symbol,
        source: entry.source,
        message: entry.message,
        at: entry.at,
      })),
      {},
      { from: FRIDAY_ECB, to: RUN_ISO },
      RUN_AT,
    )

    expect(report.fx).toEqual([
      expect.objectContaining({
        symbol: 'FX EUR',
        rows: 1,
        bySource: { 'er-api': { 'http 503': 1 } },
      }),
    ])
  })
})

describe('full FX set triangulation in tenantRun', () => {
  it('values a tenant who switched baseCurrency to USD using stored EUR-based rates when USD fetch is skipped', async () => {
    const cms = fakeCms()
    const storedFx: readonly FxRateDoc[] = [
      {
        id: 1,
        base: 'EUR',
        quote: 'USD',
        rate: 1.2,
        source: 'frankfurter',
        fetchedAt: FRIDAY_ECB,
        checkedAt: RUN_ISO,
      },
      {
        id: 2,
        base: 'EUR',
        quote: 'RON',
        rate: 5,
        source: 'frankfurter',
        fetchedAt: FRIDAY_ECB,
        checkedAt: RUN_ISO,
      },
    ]
    const aborted = AbortSignal.abort(new Error('deadline passed'))
    const fx = await settleSharedFx(
      cms.client,
      new Map([['USD', ['EUR', 'RON']]]),
      storedFx,
      aborted,
      RUN_AT,
      new Map([['USD', 540]]),
    )

    const settings: UserSettingsDoc = {
      owner: OWNER,
      ownerEmail: null,
      emailLanguage: 'en',
      baseCurrency: 'USD',
      priceStaleAfterMinutes: 120,
      fxStaleAfterHours: 36,
      manualValueStaleAfterDays: 180,
      targets: null,
      driftPoints: null,
    }
    const work: TenantWork = {
      settings,
      holdings: [
        holdingDoc({ id: 1, symbol: 'ASML.AS', quantity: 1 }),
        holdingDoc({ id: 2, symbol: 'TLV.RO', quantity: 100 }),
      ],
      research: [],
      alerts: [],
      heldSymbols: ['ASML.AS', 'TLV.RO'],
      watchedSymbols: [],
      priceable: true,
      errors: [],
    }
    const shared: SharedPrices = {
      prices: [
        {
          symbol: 'ASML.AS',
          price: 1000,
          currency: 'EUR',
          fetchedAt: RUN_ISO,
          checkedAt: RUN_ISO,
          source: 'yahoo',
        },
        {
          symbol: 'TLV.RO',
          price: 50,
          currency: 'RON',
          fetchedAt: RUN_ISO,
          checkedAt: RUN_ISO,
          source: 'yahoo',
        },
      ],
      fresh: new Map(),
      previous: new Map<string, PriceDoc>(),
      closes: new Map<string, PriceDoc>(),
      unresolved: new Set(),
      neverResolved: new Set(),
      fxRates: fx.rates,
      startedAt: RUN_AT,
      snapshotDate: SNAPSHOT_DATE,
    }

    const outcome = await runTenant({} as Env, cms.client, work, shared)

    // 1000 EUR -> 1200 USD (direct EUR>USD = 1.2) + 5000 RON -> 1000 EUR -> 1200 USD (cross via EUR)
    expect(outcome.summary.unvaluedCount).toBe(0)
    expect(outcome.summary.totalValue).toBeCloseTo(2400, 6)
  })

  it('propagates deadline AbortSignal into fetchFxRates and stops before falling back to secondary providers', async () => {
    const controller = new AbortController()
    const calledUrls: string[] = []

    vi.stubGlobal('fetch', (input: unknown, init?: RequestInit) => {
      calledUrls.push(String(input))
      controller.abort(new Error('run deadline fired'))

      return Promise.reject(init?.signal?.reason ?? new Error('aborted'))
    })

    const outcome = await fetchFxRates('EUR', ['USD', 'RON'], controller.signal)

    expect(calledUrls).toHaveLength(1)
    expect(calledUrls[0]).toContain('frankfurter')
    expect(outcome.rates).toEqual([])
  })
})
