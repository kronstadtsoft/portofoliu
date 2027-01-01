import { describe, expect, it } from 'vitest'
import {
  type CurrencyCode,
  type HeldMarket,
  type LedgerTransaction,
  portfolioReturnOf,
  type ReturnHolding,
  readPortfolioReturn,
} from '../src/index'

const TODAY = '2026-01-02'

const holding = (id: number, over: Partial<ReturnHolding> = {}): ReturnHolding => ({
  id,
  name: `Holding ${id}`,
  kind: 'etf',
  valuation: 'manual',
  symbol: null,
  quantity: 10,
  closedAt: null,
  createdAt: null,
  lifecycle: 'active',
  unitMultiplier: null,
  manualValueAsOf: null,
  splitDecisions: {},
  splitRatios: {},
  ...over,
})

let nextId = 0

const entry = (holdingId: number, over: Partial<LedgerTransaction> = {}): LedgerTransaction => {
  nextId += 1
  return {
    id: nextId,
    holdingId,
    type: 'buy',
    day: '2025-07-01',
    quantity: 10,
    amount: 1000,
    currency: 'EUR',
    changesHolding: false,
    notes: null,
    taxWithheld: null,
    recordedAt: null,
    updatedAt: null,
    ...over,
  }
}

interface Worth {
  readonly native: number | null
  readonly currency?: CurrencyCode
  readonly value?: number | null
  readonly stale?: boolean
}

const market = (worth: Record<number, Worth>): HeldMarket => ({
  breakdown: {
    baseCurrency: 'EUR',
    holdings: Object.entries(worth).map(
      ([id, { native, currency = 'EUR', value = native, stale = false }]) => ({
        holdingId: Number(id),
        nativeCurrency: currency,
        nativeValue: native,
        value,
        stale,
      }),
    ) as unknown as HeldMarket['breakdown']['holdings'],
  },
  fxRates: [],
  splits: new Map(),
})

const DOLLARS = { series: 'EUR-USD', days: { '2025-07-01': 1.25, '2025-10-01': 2 } }

describe('portfolioReturnOf', () => {
  it('adds up holdings, and converts each amount at the rate of its day', () => {
    const result = portfolioReturnOf(
      [holding(1), holding(2)],
      [
        entry(1),
        entry(2, { currency: 'USD' }),
        entry(2, {
          type: 'dividend',
          quantity: null,
          amount: 50,
          currency: 'USD',
          day: '2025-10-01',
        }),
      ],
      market({ 1: { native: 1100 }, 2: { native: 1000, currency: 'USD', value: 500 } }),
      { rows: [DOLLARS], today: TODAY },
    )

    // 1,000 dollars cost 800 euros and are worth 500 now, though no dollar was lost.
    expect(result.whole).toMatchObject({
      invested: 1800,
      income: 25,
      value: 1600,
      total: -175,
      yearly: false,
      since: '2025-07-01',
      until: TODAY,
    })
    expect(result.whole?.rate).toBeCloseTo((-175 / 1800) * 100)
    expect(result.counted.map(({ holdingId, total }) => [holdingId, total])).toEqual([
      [1, 100],
      [2, -275],
    ])
  })

  it('counts money that moved from a sold holding into another once in the yearly rate', () => {
    const result = portfolioReturnOf(
      [holding(1, { closedAt: '2024-07-01T00:00:00.000Z' }), holding(2)],
      [
        entry(1, { day: '2024-01-02' }),
        entry(1, { type: 'sell', day: '2025-01-02', amount: 1100 }),
        entry(2, { day: '2025-01-02', amount: 1100 }),
      ],
      market({ 2: { native: 1210 } }),
      { rows: [], today: TODAY },
    )

    expect(result.whole).toMatchObject({ invested: 2100, total: 210, yearly: true })
    expect(result.whole?.rate).toBeCloseTo(10, 1)
  })

  it('names what it leaves out, and says nothing of debts and plain cash', () => {
    const result = portfolioReturnOf(
      [
        holding(1),
        holding(2),
        holding(3, { quantity: 12 }),
        holding(4),
        holding(5, { kind: 'cash' }),
        holding(6, { kind: 'liability' }),
        holding(7),
      ],
      [entry(1), entry(3), entry(4, { currency: 'USD' }), entry(6), entry(7)],
      market({
        1: { native: 1100 },
        3: { native: 900 },
        4: { native: 900, currency: 'USD', value: 800 },
        7: { native: null },
      }),
      { rows: [], today: TODAY },
    )

    expect(result.whole).toMatchObject({ invested: 1000, total: 100 })
    expect(result.leftOut).toEqual([
      { holdingId: 2, name: 'Holding 2', gap: 'no-trades' },
      { holdingId: 3, name: 'Holding 3', gap: 'quantity' },
      { holdingId: 4, name: 'Holding 4', gap: 'rate' },
      { holdingId: 7, name: 'Holding 7', gap: 'value' },
    ])
  })

  it('puts the same money in an index, and stops there once everything is sold', () => {
    const world = { series: 'world', days: { '2025-07-01': 100, '2025-10-01': 120, [TODAY]: 60 } }
    const bought = [entry(1), entry(2, { amount: 500 })]
    const rows = [world]
    const open = portfolioReturnOf(
      [holding(1), holding(2)],
      bought,
      market({ 1: { native: 1000 }, 2: { native: 500 } }),
      { rows, today: TODAY },
    )
    expect(open.indexes).toMatchObject([{ name: 'MSCI World', total: -600 }])

    const day = '2025-10-01'
    const sold = portfolioReturnOf(
      [holding(1, { closedAt: day }), holding(2, { closedAt: day })],
      [
        ...bought,
        entry(1, { type: 'sell', day, amount: 1000 }),
        entry(2, { type: 'sell', day, amount: 500 }),
      ],
      market({}),
      { rows, today: TODAY },
    )
    expect(sold.whole).toMatchObject({ value: 0, total: 0, until: day })
    expect(sold.indexes).toMatchObject([{ name: 'MSCI World', total: 300 }])
  })

  it('says when a value is old, and when today has no exchange rate', () => {
    const result = portfolioReturnOf(
      [holding(1), holding(2)],
      [entry(1), entry(2, { currency: 'USD' })],
      market({
        1: { native: 1100, stale: true },
        2: { native: 900, currency: 'USD', value: null },
      }),
      { rows: [DOLLARS], today: TODAY },
    )
    expect(result.counted).toMatchObject([{ holdingId: 1, stale: true }])
    expect(result.leftOut).toMatchObject([{ holdingId: 2, gap: 'rate' }])
  })

  it('has no figure when nothing can be counted', () => {
    expect(
      portfolioReturnOf([holding(1)], [], market({}), { rows: [], today: TODAY }),
    ).toMatchObject({ whole: null, counted: [], indexes: [], leftOut: [{ gap: 'no-trades' }] })
  })
})

describe('readPortfolioReturn', () => {
  const failing = () => Promise.reject(new Error('down'))
  const worth = market({ 1: { native: 1100 } })

  it('stands without the indexes, but not without the rates it needs', async () => {
    const own = await readPortfolioReturn(failing, [holding(1)], [entry(1)], worth, TODAY)
    expect(own.whole).toMatchObject({ total: 100 })
    expect(own.indexes).toEqual([])
    await expect(
      readPortfolioReturn(failing, [holding(1)], [entry(1, { currency: 'USD' })], worth, TODAY),
    ).rejects.toThrow('down')
  })

  it('reads the rates of the currency that a share is quoted in, as no entry need be in it', async () => {
    const asked: string[] = []
    const read = (path: string) => {
      const query = decodeURIComponent(path)
      if (query.startsWith('/api/market-history')) {
        asked.push(query)
        return Promise.resolve({ docs: [] })
      }
      return Promise.resolve({
        docs: [{ symbol: 'VOD.L', currency: 'GBP', days: { '2025-12-31': 90 } }],
      })
    }
    await readPortfolioReturn(
      read,
      [holding(1, { symbol: 'VOD.L', valuation: 'price-feed' })],
      [entry(1)],
      worth,
      TODAY,
      { overTime: true },
    )
    expect(asked.at(-1)).toContain('GBP')
  })
})
