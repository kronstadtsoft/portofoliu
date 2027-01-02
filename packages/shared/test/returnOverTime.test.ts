import { describe, expect, it } from 'vitest'
import {
  type DailyPart,
  type PriceHistory,
  type ReturnOverTime,
  readPriceHistories,
  returnOverTime,
  type Transaction,
  trendOf,
} from '../src/index'

const TODAY = '2026-06-30'

const DAY = 86_400_000

const dayAt = (index: number, from = '2024-01-01'): string =>
  new Date(Date.parse(from) + index * DAY).toISOString().slice(0, 10)

/** A close for every day of a stretch, by the day. */
const priced = (closeOn: (day: string) => number, from = '2024-01-01'): PriceHistory => ({
  currency: 'EUR',
  days: Object.fromEntries(
    Array.from({ length: Math.round((Date.parse(TODAY) - Date.parse(from)) / DAY) + 1 }, (_, i) => {
      const day = dayAt(i, from)
      return [day, closeOn(day)]
    }),
  ),
})

let nextId = 0

const entry = (over: Partial<Transaction>): Transaction => {
  nextId += 1
  return {
    id: nextId,
    type: 'buy',
    day: '2026-01-02',
    quantity: 10,
    amount: 1000,
    currency: 'EUR',
    ...over,
  }
}

const part = (entries: readonly Transaction[], value: number, over: Partial<DailyPart> = {}) => ({
  holdingId: 1,
  name: 'World fund',
  symbol: 'W',
  multiplier: 1,
  entries,
  value,
  ...over,
})

const followed = (
  parts: readonly DailyPart[],
  prices: Readonly<Record<string, PriceHistory>>,
  rows: readonly unknown[] = [],
): ReturnOverTime =>
  returnOverTime(parts, new Map(Object.entries(prices)), {
    rows,
    factorOn: (from, to) => (from === to ? 1 : 0.5),
    currency: 'EUR',
    today: TODAY,
  })

const totalOf = ({ periods }: ReturnOverTime, wanted: string): number | undefined =>
  periods.find(({ key }) => key === wanted)?.total

/** 100 until the end of March, 200 in April and May, and 150 from June. */
const upAndDown = priced((day) => (day < '2026-04-01' ? 100 : day < '2026-06-01' ? 200 : 150))

describe('returnOverTime', () => {
  it('is not changed by when the money went in', () => {
    const early = followed([part([entry({})], 1500)], { W: upAndDown })
    const late = followed(
      // Ten times as much bought at the top, just before the fall.
      [part([entry({}), entry({ day: '2026-05-04', quantity: 100, amount: 20_000 })], 16_500)],
      { W: upAndDown },
    )

    expect(totalOf(early, 'all')).toBeCloseTo(50)
    expect(totalOf(late, 'all')).toBeCloseTo(50)
  })

  it('states each period that the holdings reach back to', () => {
    const read = followed([part([entry({})], 1500)], { W: upAndDown })

    expect(read.periods.map(({ key, since }) => [key, since])).toEqual([
      ['1m', '2026-05-30'],
      ['3m', '2026-03-30'],
      ['all', '2026-01-01'],
    ])
    expect(totalOf(read, '1m')).toBeCloseTo(-25)
    expect(totalOf(read, '3m')).toBeCloseTo(50)
    expect(read.periods.every(({ perYear }) => perYear === null)).toBe(true)
  })

  it('states a period of more than a year per year too', () => {
    const doubled = priced((day) => (day < '2025-01-01' ? 100 : 400), '2024-01-01')
    const read = followed([part([entry({ day: '2024-07-01' })], 4000)], { W: doubled })
    const all = read.periods.find(({ key }) => key === 'all')

    expect(all?.total).toBeCloseTo(300)
    expect(all?.perYear).toBeCloseTo(100, 0)
  })

  it('counts income and sales as gained, and fees as lost', () => {
    const flat = priced(() => 100)
    const read = followed(
      [
        part(
          [
            entry({}),
            entry({ type: 'dividend', day: '2026-02-02', quantity: null, amount: 100 }),
            entry({ type: 'sell', day: '2026-03-02', quantity: 5, amount: 500 }),
            entry({ type: 'fee', day: '2026-04-02', quantity: null, amount: 50 }),
          ],
          500,
        ),
      ],
      { W: flat },
    )

    // Up a tenth, and later down a tenth.
    expect(totalOf(read, 'all')).toBeCloseTo(-1)
  })

  it('stands still during a short break', () => {
    const read = followed(
      [
        part(
          [
            entry({}),
            entry({ type: 'sell', day: '2026-05-28', amount: 2200 }),
            entry({ day: '2026-06-02', quantity: 10, amount: 1500 }),
          ],
          1500,
        ),
      ],
      { W: upAndDown },
    )

    expect(totalOf(read, 'all')).toBeCloseTo(120)
  })

  it('leaves out a holding whose daily prices are missing or for other units', () => {
    const read = followed(
      [
        part([entry({})], 1500),
        part([entry({})], 900, { holdingId: 2, name: 'By hand', symbol: null }),
        // Sold before a split of one to four, which the closes already count.
        part([entry({}), entry({ type: 'sell', day: '2026-02-02' })], 0, {
          holdingId: 3,
          name: 'Split since',
          symbol: 'S',
        }),
        part([entry({ day: '2023-06-01' })], 900, { holdingId: 4, name: 'Older', symbol: 'W' }),
      ],
      { W: upAndDown, S: priced(() => 25) },
    )

    expect(read.holdings).toBe(1)
    expect(read.withoutPrices.map(({ name }) => name)).toEqual(['By hand', 'Split since', 'Older'])
    expect(read.days[0]).toBe('2026-01-01')
    expect(totalOf(read, 'all')).toBeCloseTo(50)
  })

  it('converts a close in another currency, for the units a price is for', () => {
    const read = followed([part([entry({ amount: 500 })], 750, { multiplier: 0.1 })], {
      W: { ...priced((day) => (day < '2026-04-01' ? 1000 : 1500)), currency: 'USD' },
    })

    expect(totalOf(read, 'all')).toBeCloseTo(50)
  })

  it('follows a part of a unit to its last sale without a remainder', () => {
    const read = followed(
      [
        part(
          [
            entry({ quantity: 0.1, amount: 10 }),
            entry({ day: '2026-01-03', quantity: 0.2, amount: 20 }),
            entry({ type: 'sell', day: '2026-02-02', quantity: 0.3, amount: 33 }),
          ],
          0,
        ),
      ],
      { W: priced(() => 100) },
    )

    // Sold months ago: the whole stands, up to that day, and there is no last month.
    expect(read.until).toBe('2026-02-02')
    expect(read.periods.map(({ key }) => key)).toEqual(['all'])
    expect(totalOf(read, 'all')).toBeCloseTo(10)
  })

  it('keeps what is left after a sale of very many units', () => {
    const read = followed(
      [
        part(
          [
            entry({ quantity: 50_000_001, amount: 50_000_001 }),
            entry({ type: 'sell', day: '2026-02-02', quantity: 50_000_000, amount: 50_000_000 }),
          ],
          1,
        ),
      ],
      { W: priced(() => 1) },
    )
    expect(read.until).not.toBe('2026-02-02')
  })

  it('counts what arrives after a sale with the units it belongs to', () => {
    const flows = [
      entry({ amount: 10_000, quantity: 100 }),
      entry({ type: 'sell', day: '2026-06-10', amount: 10_000, quantity: 100 }),
      entry({ type: 'dividend', day: '2026-06-20', amount: 300, quantity: null }),
      entry({ type: 'fee', day: '2026-06-22', amount: 200, quantity: null }),
    ]
    const small = part([entry({ quantity: 1, amount: 100 })], 100, { holdingId: 2, symbol: 'B' })
    const read = followed([part(flows, 0), small], {
      W: priced(() => 100),
      B: priced(() => 100),
    })

    expect(totalOf(read, 'all')).toBeCloseTo((100 / 10_100) * 100)
  })

  it('starts over after a long time with nothing held', () => {
    const read = followed(
      [
        part(
          [
            entry({}),
            entry({ type: 'sell', day: '2026-02-02', amount: 1200 }),
            entry({ day: '2026-06-20', quantity: 10, amount: 1500 }),
          ],
          1650,
        ),
      ],
      { W: priced((day) => (day < '2026-06-01' ? 100 : 150)) },
    )

    expect(read.periods.map(({ key, since }) => [key, since])).toEqual([['all', '2026-06-19']])
    expect(totalOf(read, 'all')).toBeCloseTo(10)
  })

  it('keeps the whole gain of a day on which one holding was changed for another', () => {
    const read = followed(
      [
        part([entry({}), entry({ type: 'sell', day: '2026-06-10', amount: 1100 })], 0),
        part([entry({ day: '2026-06-10', amount: 1100 })], 1100, { holdingId: 2, symbol: 'B' }),
      ],
      { W: priced((day) => (day < '2026-06-10' ? 100 : 110)), B: priced(() => 110) },
    )

    expect(totalOf(read, 'all')).toBeCloseTo(10)
  })

  it('counts the gain of units bought and sold within one day', () => {
    const read = followed(
      [
        part(
          [entry({ day: '2026-06-10' }), entry({ day: '2026-06-10', type: 'sell', amount: 1100 })],
          0,
        ),
      ],
      { W: priced(() => 105) },
    )

    expect(totalOf(read, 'all')).toBeCloseTo(10)
  })

  it('leaves out what has no recent daily price', () => {
    const until = (last: string): PriceHistory => ({
      currency: 'EUR',
      days: Object.fromEntries(
        Object.entries(priced(() => 100).days).filter(([day]) => day <= last),
      ),
    })
    const read = followed(
      [part([entry({})], 1400), part([entry({})], 1000, { holdingId: 2, symbol: 'B' })],
      { W: until('2026-03-01'), B: priced(() => 100) },
      [{ series: 'world', days: until('2026-03-01').days }],
    )

    expect(read.withoutPrices.map(({ holdingId }) => holdingId)).toEqual([1])
    expect(read.indexes).toEqual([])
    expect(totalOf(read, '1m')).toBeCloseTo(0)
  })

  it('notices a split of five for four after the last sale', () => {
    const read = followed(
      [
        part([entry({}), entry({ day: '2026-02-02', type: 'sell' })], 0),
        // One small purchase with a high fee does not keep its holding out.
        part(
          [
            entry({}),
            entry({ day: '2026-03-02' }),
            entry({ day: '2026-04-02', quantity: 0.4, amount: 50 }),
          ],
          2040,
          { holdingId: 2, symbol: 'B' },
        ),
      ],
      { W: priced(() => 80), B: priced(() => 100) },
    )

    expect(read.withoutPrices.map(({ holdingId }) => holdingId)).toEqual([1])
  })

  it('has nothing to state without daily prices', () => {
    expect(followed([part([entry({})], 1000)], {})).toMatchObject({ holdings: 0, periods: [] })
  })

  it('puts an index beside it, over the same days', () => {
    const index = priced((day) => (day < '2026-06-10' ? 50 : 55))
    const read = followed([part([entry({})], 1500)], { W: upAndDown }, [
      { series: 'world', days: index.days },
    ])

    expect(read.periods[0]?.indexes).toEqual([
      { series: 'world', name: 'MSCI World', total: expect.closeTo(10), perYear: null },
    ])
    const trend = trendOf(read, '2026-01-01', 'world', 50)
    expect(trend.length).toBeLessThan(52)
    expect(trend[0]).toEqual({ day: '2026-01-01', own: 0, index: 0 })
    expect(trend.at(-1)).toEqual({
      day: TODAY,
      own: expect.closeTo(50),
      index: expect.closeTo(10),
    })
  })
})

describe('readPriceHistories', () => {
  it('asks for a few symbols at a time, each one once', async () => {
    const symbols = Array.from({ length: 60 }, (_, index) => `S${index}`)
    const asked: number[] = []
    const read = await readPriceHistories(
      (path) => {
        const wanted = new URL(path, 'https://cms').searchParams.get('where[symbol][in]') ?? ''
        const docs = wanted.split(',').map((symbol) => ({ symbol, currency: 'EUR', days: {} }))
        asked.push(docs.length)
        return Promise.resolve({ docs })
      },
      [...symbols, ...symbols],
    )

    expect(asked).toEqual([25, 25, 10])
    expect(read.size).toBe(60)
  })
})
