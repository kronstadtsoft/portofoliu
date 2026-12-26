import { describe, expect, it } from 'vitest'
import {
  type Held,
  indexReturns,
  performanceOf,
  seriesFor,
  type Transaction,
  valueOn,
} from '../src/index'

const entry = (id: number, over: Partial<Transaction>): Transaction => ({
  id,
  type: 'buy',
  day: '2025-01-02',
  quantity: 10,
  amount: 1000,
  currency: 'EUR',
  ...over,
})

const worth = (quantity: number, value: number): Held => ({
  quantity,
  splitPending: false,
  splits: [],
  outdated: false,
  valueIn: () => value,
})

const compare = (
  entries: readonly Transaction[],
  held: Held,
  today: string,
  rows: readonly Record<string, unknown>[],
) => {
  const read = performanceOf(entries, held, today)
  if (!read.ok) {
    throw new Error(read.gap)
  }
  return indexReturns(rows, entries, read.performance)
}

const row = (series: string, days: Record<string, number>) => ({ series, days })

describe('valueOn', () => {
  it('uses the last close before a day the market was shut, for ten days at most', () => {
    const series = { '2026-04-02': 50 }

    expect(valueOn(series, '2026-04-02')).toBe(50)
    expect(valueOn(series, '2026-04-06')).toBe(50)
    expect(valueOn(series, '2026-04-12')).toBe(50)
    expect(valueOn(series, '2026-04-13')).toBeNull()
    expect(valueOn(series, '2026-04-01')).toBeNull()
  })
})

describe('indexReturns', () => {
  it('puts each amount in on its day, and takes out what was received', () => {
    const entries = [
      entry(1, {}),
      entry(2, { day: '2025-03-03', type: 'dividend', quantity: null, amount: 60 }),
      entry(3, { day: '2025-06-02', amount: 1200 }),
    ]
    const world = row('world', {
      '2025-01-02': 100,
      '2025-03-03': 120,
      '2025-06-02': 80,
      '2025-09-01': 110,
    })

    // 10 units, less 0.5, plus 15, at 110; against 2,200 paid in and 60 taken out.
    expect(compare(entries, worth(20, 2500), '2025-09-01', [world])).toEqual([
      { series: 'world', name: 'MSCI World', total: 555, rate: (555 / 2200) * 100 },
    ])
  })

  it('states a yearly rate when the return it stands beside is yearly', () => {
    const [world] = compare([entry(1, { day: '2024-01-02' })], worth(10, 1500), '2026-01-02', [
      row('world', { '2024-01-02': 100, '2026-01-02': 121 }),
    ])

    expect(world?.total).toBe(210)
    expect(world?.rate).toBeCloseTo(10, 1)
  })

  it('pays for a foreign index at the rates of each day', () => {
    const [sp500] = compare(
      [entry(1, { currency: 'RON', amount: 5000 })],
      worth(10, 5000),
      '2025-06-02',
      [
        row('sp500', { '2025-01-02': 100, '2025-06-02': 110 }),
        row('EUR-USD', { '2025-01-02': 1, '2025-06-02': 1.1 }),
        row('EUR-RON', { '2025-01-02': 5, '2025-06-02': 5.05 }),
      ],
    )

    // 10 units at $100, worth $1,100 or 1,000 euros at the end.
    expect(sp500).toMatchObject({ series: 'sp500', total: 50, rate: expect.closeTo(1) })
  })

  it('stops with the last sale of a holding that is gone, whatever the index does later', () => {
    const entries = [
      entry(2, { day: '2026-03-02', type: 'sell', amount: 1300 }),
      entry(1, { day: '2024-01-05' }),
    ]
    const [world] = compare(entries, worth(0, 0), '2026-12-24', [
      row('world', { '2024-01-05': 100, '2026-03-02': 129, '2026-12-24': 500 }),
    ])

    expect(world?.total).toBe(290)
    expect(world?.rate).toBeCloseTo((1.29 ** (365.25 / 787) - 1) * 100, 5)
  })

  it('keeps an index that did worse when a dividend comes after the last sale', () => {
    const entries = [
      entry(1, { day: '2026-01-05' }),
      entry(2, { day: '2026-03-02', type: 'sell', amount: 1500 }),
      entry(3, { day: '2026-03-20', type: 'dividend', quantity: null, amount: 10 }),
    ]

    expect(
      compare(entries, worth(0, 0), '2026-07-01', [
        row('world', { '2026-01-05': 100, '2026-03-02': 110, '2026-03-20': 50 }),
      ]),
    ).toMatchObject([{ total: 100, rate: 10 }])
  })

  it('dates what was left in the index at the sale, not at a dividend a year later', () => {
    const entries = [
      entry(1, { day: '2023-01-02' }),
      entry(2, { day: '2024-06-03', type: 'sell', amount: 3000 }),
      entry(3, { day: '2025-06-20', type: 'dividend', quantity: null, amount: 20 }),
    ]
    const [world] = compare(entries, worth(0, 0), '2026-07-01', [
      row('world', { '2023-01-02': 100, '2024-06-03': 110 }),
    ])

    expect(world?.total).toBe(100)
    // 10% in 17 months. Dated at the dividend, the missing 1,900 would count as a loan until then.
    expect(world?.rate).toBeCloseTo(6.86, 1)
  })

  it('leaves out an index whose last close is too old to stand beside a value of today', () => {
    const on = (close: string) =>
      compare([entry(1, { day: '2026-01-05' })], worth(10, 900), '2026-04-07', [
        row('world', { '2026-01-05': 100, [close]: 110 }),
      ])

    expect(on('2026-03-31')).toMatchObject([{ total: 100 }])
    expect(on('2026-03-30')).toEqual([])
  })

  it('leaves out an index that had less than was taken out along the way', () => {
    // The fund made five times its money; the index made nothing, so it could not have paid that.
    const entries = [
      entry(1, { day: '2026-01-05' }),
      entry(2, { day: '2026-03-02', type: 'sell', amount: 5000 }),
      entry(3, { day: '2026-06-01', amount: 5000 }),
    ]

    expect(
      compare(entries, worth(10, 5000), '2026-07-01', [
        row('world', { '2026-01-05': 100, '2026-03-02': 100, '2026-06-01': 50, '2026-07-01': 50 }),
      ]),
    ).toEqual([])
  })

  it('pays a sale from a purchase of the same day', () => {
    const entries = [
      entry(1, { day: '2026-01-05', type: 'buy' }),
      entry(2, { day: '2026-01-05', type: 'sell', quantity: 5, amount: 600 }),
    ]
    const days = { '2026-01-05': 100, '2026-07-01': 110 }

    expect(compare(entries, worth(5, 700), '2026-07-01', [row('world', days)])).toMatchObject([
      { total: 40 },
    ])
  })

  it('leaves out an index with no close or no rate for one of the days', () => {
    const entries = [entry(1, {}), entry(2, { day: '2025-06-02' })]

    expect(
      compare(entries, worth(20, 2500), '2025-09-01', [
        row('world', { '2025-06-02': 80, '2025-09-01': 110 }),
        row('sp500', { '2025-01-02': 100, '2025-06-02': 80, '2025-09-01': 110 }),
        { series: 'bet', days: 'broken' },
      ]),
    ).toEqual([])
  })
})

describe('seriesFor', () => {
  it('names every index and each currency on the way once, and no rate of the euro to itself', () => {
    expect(seriesFor('GBP')).toEqual([
      'all-world',
      'world',
      'sp500',
      'bet',
      'EUR-GBP',
      'EUR-USD',
      'EUR-RON',
    ])
    expect(seriesFor('EUR')).toEqual(['all-world', 'world', 'sp500', 'bet', 'EUR-USD', 'EUR-RON'])
  })
})
