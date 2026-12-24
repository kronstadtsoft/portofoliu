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

  it('stops with the last sale of a holding that is gone', () => {
    const entries = [entry(1, {}), entry(2, { day: '2025-06-02', type: 'sell', amount: 1300 })]
    const [world] = compare(entries, worth(0, 0), '2026-12-24', [
      row('world', { '2025-01-02': 100, '2025-06-02': 90, '2026-12-24': 500 }),
    ])

    // The index had made 900 of the 1,300 taken out, so it still owes: no rate describes that.
    expect(world).toMatchObject({ total: -100, rate: null })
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
