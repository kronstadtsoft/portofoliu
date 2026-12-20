import type { NetWorthFxRate } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { decidePriceObservation } from '../src/admission'
import { splitFactorSince } from '../src/magnitude'
import { buildWeeklyReport } from '../src/report'
import { fakeCms } from './fakes/cms'
import {
  AFTER_THE_CLOSE,
  failed,
  known,
  quoted,
  RUN_CLOCK,
  store,
  TODAY,
  YESTERDAY,
} from './fixtures/stage'

const AT = new Date(RUN_CLOCK)

const EUR_USD_FX: readonly NetWorthFxRate[] = [
  {
    base: 'EUR',
    quote: 'USD',
    rate: 1.15,
    fetchedAt: YESTERDAY,
    checkedAt: AFTER_THE_CLOSE,
  },
]

describe('IEAG.AS and XAU currency-mismatch protection and recovery', () => {
  it('rejects IEAG.AS CNBC fallback switching EUR to 10.05 USD and keeps it out of fresh', async () => {
    const cms = fakeCms()
    const cnbcFallback = quoted(
      'IEAG.AS',
      10.05,
      TODAY,
      'USD',
      'cnbc',
      [],
      [
        {
          source: 'yahoo',
          ok: false,
          message: 'http: yahoo answered 429',
          kind: 'http',
          status: 429,
        },
        { source: 'cnbc', ok: true, message: '10.05 USD', kind: null, status: null },
      ],
    )
    const result = await store(
      cms,
      [cnbcFallback],
      [known('IEAG.AS', 104.89, YESTERDAY, 'EUR', AFTER_THE_CLOSE, 10, 'yahoo')],
      undefined,
      EUR_USD_FX,
    )

    expect(cms.prices).toHaveLength(0)
    expect(cms.confirmed).toEqual([])
    expect(result.written).toBe(0)
    expect(result.rejected).toBe(1)
    expect(result.resolved).toBe(0)
    expect(result.fresh.has('IEAG.AS')).toBe(false)
    expect(result.logs[0]?.message).toContain('currency-mismatch —')
    expect(result.errors[0]).toContain('currency-mismatch')
    expect(result.prices[0]).toMatchObject({ symbol: 'IEAG.AS', price: 104.89, currency: 'EUR' })
  })

  it('allows Yahoo primary to recover IEAG.AS (104.89 EUR) from a corrupted CNBC 10.05 USD row', async () => {
    for (const fxRates of [[], EUR_USD_FX]) {
      const cms = fakeCms()
      const yahooRecovery = quoted('IEAG.AS', 104.89, TODAY, 'EUR', 'yahoo')
      const corruptedIncumbent = known(
        'IEAG.AS',
        10.05,
        YESTERDAY,
        'USD',
        AFTER_THE_CLOSE,
        11,
        'cnbc',
      )
      const result = await store(cms, [yahooRecovery], [corruptedIncumbent], undefined, fxRates)

      expect(result.rejected).toBe(0)
      expect(result.written).toBe(1)
      expect(result.errors).toEqual([])
      expect(cms.prices).toEqual([
        expect.objectContaining({
          symbol: 'IEAG.AS',
          price: 104.89,
          currency: 'EUR',
          source: 'yahoo',
        }),
      ])
      expect(result.fresh.get('IEAG.AS')).toMatchObject({ price: 104.89, currency: 'EUR' })
    }
  })

  it('rejects XAU CNBC fallback switching USD to 12.11 CAD and allows gold-api recovery', async () => {
    const cms = fakeCms()
    const cnbcBogus = quoted(
      'XAU',
      12.11,
      TODAY,
      'CAD',
      'cnbc',
      [],
      [
        {
          source: 'yahoo',
          ok: false,
          message: 'no-price: missing',
          kind: 'no-price',
          status: null,
        },
        { source: 'gold-api', ok: false, message: 'http: 503', kind: 'http', status: 503 },
        { source: 'cnbc', ok: true, message: '12.11 CAD', kind: null, status: null },
      ],
    )
    const rejected = await store(
      cms,
      [cnbcBogus],
      [known('XAU', 3000, YESTERDAY, 'USD', AFTER_THE_CLOSE, 20, 'gold-api')],
    )

    expect(rejected.rejected).toBe(1)
    expect(rejected.fresh.has('XAU')).toBe(false)
    expect(cms.prices).toHaveLength(0)

    const recoveryCms = fakeCms()
    const goldRecovery = quoted(
      'XAU',
      3010,
      TODAY,
      'USD',
      'gold-api',
      [],
      [
        {
          source: 'yahoo',
          ok: false,
          message: 'no-price: missing',
          kind: 'no-price',
          status: null,
        },
        { source: 'gold-api', ok: true, message: '3010 USD', kind: null, status: null },
      ],
    )
    const recovered = await store(
      recoveryCms,
      [goldRecovery],
      [known('XAU', 12.11, YESTERDAY, 'CAD', AFTER_THE_CLOSE, 21, 'cnbc')],
    )

    expect(recovered.rejected).toBe(0)
    expect(recovered.written).toBe(1)
    expect(recovered.fresh.get('XAU')).toMatchObject({ price: 3010, currency: 'USD' })
  })

  it('allows Yahoo primary to recover from a same-currency poisoned CNBC fallback row', async () => {
    const cms = fakeCms()
    const yahooRecovery = quoted('AAPL', 210, TODAY, 'USD', 'yahoo')
    const poisonedCnbc = known('AAPL', 15, YESTERDAY, 'USD', AFTER_THE_CLOSE, 22, 'cnbc')
    const recovered = await store(cms, [yahooRecovery], [poisonedCnbc])

    expect(recovered.rejected).toBe(0)
    expect(recovered.written).toBe(1)
    expect(recovered.errors).toEqual([])
    expect(recovered.fresh.get('AAPL')).toMatchObject({ price: 210, currency: 'USD' })

    const normalCms = fakeCms()
    const normalRejected = await store(
      normalCms,
      [quoted('AAPL', 210, TODAY, 'USD', 'yahoo')],
      [known('AAPL', 15, YESTERDAY, 'USD', AFTER_THE_CLOSE, 23, 'yahoo')],
    )

    expect(normalRejected.rejected).toBe(1)
    expect(normalRejected.written).toBe(0)
    expect(normalRejected.logs[0]?.message).toContain('magnitude-anomaly —')
  })

  it('allows one-time RON -> EUR scrape recovery for BVB EUR Fidelis bonds within 5x nominal bounds', async () => {
    const eurRonFx: readonly NetWorthFxRate[] = [
      {
        base: 'EUR',
        quote: 'RON',
        rate: 5.05,
        fetchedAt: YESTERDAY,
        checkedAt: AFTER_THE_CLOSE,
      },
    ]

    for (const fxRates of [[], eurRonFx]) {
      const cms = fakeCms()
      const bondQuote = quoted('R2808AE.RO', 101.25, TODAY, 'EUR', 'scrape')
      const legacyRonRow = known(
        'R2808AE.RO',
        100.5,
        YESTERDAY,
        'RON',
        AFTER_THE_CLOSE,
        24,
        'scrape',
      )
      const result = await store(cms, [bondQuote], [legacyRonRow], undefined, fxRates)

      expect(result.rejected).toBe(0)
      expect(result.written).toBe(1)
      expect(result.errors).toEqual([])
      expect(result.fresh.get('R2808AE.RO')).toMatchObject({ price: 101.25, currency: 'EUR' })
    }

    const wildCms = fakeCms()
    const wildBond = await store(
      wildCms,
      [quoted('R2808AE.RO', 600, TODAY, 'EUR', 'scrape')],
      [known('R2808AE.RO', 100.5, YESTERDAY, 'RON', AFTER_THE_CLOSE, 25, 'scrape')],
      undefined,
      eurRonFx,
    )

    expect(wildBond.rejected).toBe(1)
    expect(wildBond.written).toBe(0)
    expect(wildBond.logs[0]?.message).toContain('magnitude-anomaly —')

    const equityCms = fakeCms()
    const equitySwitch = await store(
      equityCms,
      [quoted('TLV.RO', 28, TODAY, 'EUR', 'scrape')],
      [known('TLV.RO', 28, YESTERDAY, 'RON', AFTER_THE_CLOSE, 26, 'scrape')],
    )

    expect(equitySwitch.rejected).toBe(1)
    expect(equitySwitch.written).toBe(0)
    expect(equitySwitch.logs[0]?.message).toContain('currency-mismatch —')
  })
})

describe('gold-api 24x7 unchanged-price deduplication', () => {
  it('treats an identical gold-api price with a newer timestamp as unchanged inside the confirm window', async () => {
    const cms = fakeCms()
    const recent = known('XAU', 3000, YESTERDAY, 'USD', '2026-08-01T00:50:00.000Z', 30, 'gold-api')
    const result = await store(
      cms,
      [quoted('XAU', 3000, TODAY, 'USD', 'gold-api')],
      [recent],
      new Map([['XAU', 30]]),
    )

    expect(cms.prices).toHaveLength(0)
    expect(cms.confirmed).toEqual([])
    expect(result.written).toBe(0)
    expect(result.confirmed).toBe(0)
    expect(result.resolved).toBe(1)
    expect(result.fresh.get('XAU')).toMatchObject({
      price: 3000,
      checkedAt: '2026-08-01T00:50:00.000Z',
    })
  })

  it('confirms instead of inserting when gold-api ticks updatedAt past the confirm window with the same price', async () => {
    const cms = fakeCms()
    const due = known('XAU', 3000, YESTERDAY, 'USD', '2026-08-01T00:15:00.000Z', 30, 'gold-api')
    const result = await store(
      cms,
      [quoted('XAU', 3000, TODAY, 'USD', 'gold-api')],
      [due],
      new Map([['XAU', 30]]),
    )

    expect(cms.prices).toHaveLength(0)
    expect(cms.confirmed).toEqual([{ collection: 'prices', ids: [30], checkedAt: RUN_CLOCK }])
    expect(result.written).toBe(0)
    expect(result.confirmed).toBe(1)
    expect(result.resolved).toBe(1)
    expect(result.fresh.get('XAU')?.checkedAt).toBe(RUN_CLOCK)
  })

  it('inserts a new row when gold-api price actually changes', async () => {
    const cms = fakeCms()
    const due = known('XAU', 3000, YESTERDAY, 'USD', '2026-08-01T00:15:00.000Z', 30, 'gold-api')
    const result = await store(
      cms,
      [quoted('XAU', 3012.5, TODAY, 'USD', 'gold-api')],
      [due],
      new Map([['XAU', 30]]),
    )

    expect(cms.prices).toHaveLength(1)
    expect(cms.confirmed).toEqual([])
    expect(result.written).toBe(1)
    expect(result.fresh.get('XAU')?.price).toBe(3012.5)
  })
})

describe('invalid price, future timestamp, and multi-split guards', () => {
  it.each([0, -10, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects invalid price %s and never puts it in fresh',
    async (badPrice) => {
      const cms = fakeCms()
      const result = await store(
        cms,
        [quoted('AAPL', badPrice, TODAY)],
        [known('AAPL', 300, YESTERDAY)],
      )

      expect(cms.prices).toHaveLength(0)
      expect(cms.confirmed).toEqual([])
      expect(result.rejected).toBe(1)
      expect(result.fresh.has('AAPL')).toBe(false)
      expect(result.logs[0]?.message).toContain('invalid-price —')
      expect(result.errors[0]).toContain('invalid-price')
    },
  )

  it('rejects quotes timestamped more than 10 minutes in the future', async () => {
    const cms = fakeCms()
    const elevenMinFuture = '2026-08-01T01:11:00.000Z'
    const result = await store(
      cms,
      [quoted('AAPL', 305, elevenMinFuture)],
      [known('AAPL', 300, YESTERDAY)],
    )

    expect(cms.prices).toHaveLength(0)
    expect(result.rejected).toBe(1)
    expect(result.fresh.has('AAPL')).toBe(false)
    expect(result.logs[0]?.message).toContain('future-timestamp —')
    expect(result.errors[0]).toContain('future-timestamp')
  })

  it('accepts a quote within the 10-minute clock skew allowance', () => {
    const decision = decidePriceObservation({
      outcome: quoted('AAPL', 305, '2026-08-01T01:09:00.000Z'),
      known: known('AAPL', 300, YESTERDAY),
      at: AT,
      confirmWindow: 30,
    })

    expect(decision.kind).toBe('accepted')
  })

  it('multiplies multiple splits between fetchedAt and quote.at using Date.parse across timezone offsets', async () => {
    const splits = [
      { at: '2026-07-31T22:30:00+02:00', ratio: 3 }, // 20:30Z > 20:00Z (YESTERDAY)
      { at: '2026-08-01T00:00:00.000Z', ratio: 2 },
    ]
    const quote = quoted('NVDA', 100, TODAY, 'USD', 'yahoo', splits)

    expect(quote.quote).not.toBeNull()
    expect(splitFactorSince(quote.quote as NonNullable<typeof quote.quote>, YESTERDAY)).toBe(6)

    const cms = fakeCms()
    const result = await store(cms, [quote], [known('NVDA', 600, YESTERDAY)])

    expect(result.rejected).toBe(0)
    expect(result.written).toBe(1)
    expect(result.fresh.get('NVDA')?.price).toBe(100)
  })
})

describe('strict fresh membership and report compatibility', () => {
  it('excludes unavailable, conflict, and failed-write symbols from fresh', async () => {
    const cms = fakeCms({ failCreatePrice: true })
    const result = await store(
      cms,
      [
        failed('NOPE'),
        quoted('AAPL', 510, YESTERDAY),
        quoted('VOD.L', 117.85, TODAY, 'GBP'),
        quoted('ASML', 900, TODAY, 'EUR'),
      ],
      [
        known('AAPL', 300, YESTERDAY),
        known('VOD.L', 1.1785, YESTERDAY, 'GBP', AFTER_THE_CLOSE, 43),
        known('ASML', 880, YESTERDAY, 'EUR', AFTER_THE_CLOSE, 44),
      ],
    )

    expect([...result.fresh.keys()]).toEqual([])
    expect(result.rejected).toBe(2)

    const report = buildWeeklyReport(
      result.logs.map((entry) => ({
        symbol: entry.symbol,
        source: entry.source,
        message: entry.message,
        at: entry.at,
      })),
      {},
      { from: YESTERDAY, to: RUN_CLOCK },
      AT,
    )
    const causes = new Map(report.symbols.map((group) => [group.symbol, group.bySource]))

    expect(causes.get('AAPL')).toEqual({ yahoo: { 'not confirmed': 1 } })
    expect(causes.get('VOD.L')).toEqual({ yahoo: { 'magnitude-anomaly': 1 } })
    expect(causes.get('ASML')).toEqual({ yahoo: { 'write rejected: http 500': 1 } })
  })
})
