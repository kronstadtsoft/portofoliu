import { describe, expect, it } from 'vitest'
import {
  type CurrencyCode,
  type FactorOn,
  moneyWeightedRate,
  performanceOf,
  positionAfter,
  type StockSplit,
  type Transaction,
  type TransactionType,
} from '../src'

const TODAY = '2026-12-24'

let nextId = 1

const entry = (
  type: TransactionType,
  day: string,
  amount: number,
  quantity: number | null = null,
  currency: CurrencyCode = 'EUR',
): Transaction => ({ id: nextId++, type, day, amount, quantity, currency })

const worth = (quantity: number, value: number | null) => ({
  quantity,
  splitPending: false,
  splits: [] as readonly StockSplit[],
  outdated: false,
  valueIn: () => value,
})

const eur = (amount: number) => ({ amount, currency: 'EUR' as const })

describe('what a trade does to a holding', () => {
  it('adds the units and the cost of a buy', () => {
    expect(
      positionAfter({ quantity: 0.1, cost: eur(10) }, { type: 'buy', quantity: 0.2, ...eur(25.5) }),
    ).toEqual({ quantity: 0.3, cost: eur(35.5) })
  })

  it('takes the cost of the buy when nothing was held', () => {
    expect(
      positionAfter({ quantity: 0, cost: null }, { type: 'buy', quantity: 2, ...eur(50) }),
    ).toEqual({ quantity: 2, cost: eur(50) })
  })

  it('leaves an unknown cost unknown', () => {
    expect(
      positionAfter({ quantity: 3, cost: null }, { type: 'buy', quantity: 2, ...eur(50) }),
    ).toEqual({ quantity: 5, cost: null })
  })

  it('takes the average cost of the units sold off the cost', () => {
    expect(
      positionAfter({ quantity: 4, cost: eur(100) }, { type: 'sell', quantity: 1, ...eur(90) }),
    ).toEqual({ quantity: 3, cost: eur(75) })
  })

  it('leaves nothing after everything is sold', () => {
    expect(
      positionAfter({ quantity: 0.3, cost: eur(100) }, { type: 'sell', quantity: 0.3, ...eur(9) }),
    ).toEqual({ quantity: 0, cost: eur(0) })
  })

  it('refuses to sell more than is held, or to add costs in two currencies', () => {
    const held = { quantity: 1, cost: eur(100) }
    expect(positionAfter(held, { type: 'sell', quantity: 2, ...eur(9) })).toBe('too-many')
    expect(positionAfter(held, { type: 'buy', quantity: 2, amount: 9, currency: 'USD' })).toBe(
      'currency',
    )
  })
})

describe('the money-weighted rate', () => {
  it('finds the rate a known set of amounts grew at', () => {
    const rate = moneyWeightedRate([
      { day: 0, amount: -1000 },
      { day: 365.25, amount: -1000 },
      { day: 730.5, amount: 1000 * 1.1 ** 2 + 1000 * 1.1 },
    ])
    expect(rate).toBeCloseTo(0.1, 9)
  })

  it('finds a loss, all of it when nothing came back', () => {
    expect(
      moneyWeightedRate([
        { day: 0, amount: -1000 },
        { day: 365.25, amount: 400 },
      ]),
    ).toBeCloseTo(-0.6, 9)
    expect(moneyWeightedRate([{ day: 0, amount: -1000 }])).toBe(-1)
  })
})

describe('a fee long after the last sale', () => {
  it('leaves the rate the one the trades made', () => {
    const year = 365.25
    const rate = moneyWeightedRate([
      { day: 0, amount: -1000 },
      { day: 1.4 * year, amount: 1500 },
      { day: 2.4 * year, amount: -5 },
    ])
    expect(rate).toBeGreaterThan(0.32)
    expect(rate).toBeLessThan(0.34)
  })
})

describe('what a holding gained', () => {
  it('takes a sale and a purchase of one day in the order they were recorded', () => {
    const read = performanceOf(
      [
        entry('buy', '2026-01-10', 1000, 10),
        entry('sell', '2026-06-01', 1500, 10),
        entry('buy', '2026-06-01', 1500, 10),
      ],
      worth(10, 1500),
      TODAY,
    )
    expect(read.ok && read.performance).toMatchObject({ realised: 500, unrealised: 0 })
  })

  it('puts entries in several currencies in that of the first purchase, at the rate of their day', () => {
    const entries = [
      entry('buy', '2026-01-10', 1000, 10),
      entry('buy', '2026-02-10', 550, 5, 'USD'),
      entry('dividend', '2026-03-10', 12, null, 'USD'),
    ]
    const perDollar: Readonly<Record<string, number>> = { '2026-02-10': 0.9, '2026-03-10': 0.8 }
    const rateOn: FactorOn = (from, to, day) => (from === to ? 1 : (perDollar[day] ?? null))
    const read = performanceOf(entries, worth(15, 1600), TODAY, rateOn)
    expect(read.ok && read.performance).toMatchObject({
      currency: 'EUR',
      converted: true,
      invested: 1495,
      income: 9.6,
      unrealised: 105,
    })
    const undated = [...entries, entry('fee', '2026-04-10', 1, null, 'USD')]
    expect(performanceOf(undated, worth(15, 1600), TODAY, rateOn)).toEqual({
      ok: false,
      gap: 'currencies',
    })
  })

  it('splits the gain into what was sold, what is held, income and fees', () => {
    const read = performanceOf(
      [
        entry('sell', '2026-06-01', 700, 5),
        entry('buy', '2026-01-10', 1000, 10),
        entry('dividend', '2026-03-01', 30),
        entry('fee', '2026-04-01', 5),
      ],
      worth(5, 650),
      TODAY,
    )
    expect(read).toEqual({
      ok: true,
      performance: {
        currency: 'EUR',
        invested: 1000,
        income: 30,
        fees: 5,
        realised: 200,
        unrealised: 150,
        total: 375,
        rate: 37.5,
        yearly: false,
        since: '2026-01-10',
        until: TODAY,
        soldOn: null,
      },
    })
  })

  it('states a yearly rate once a year has passed', () => {
    const read = performanceOf([entry('buy', '2024-12-24', 1000, 10)], worth(10, 1210), TODAY)
    expect(read.ok && read.performance.yearly).toBe(true)
    expect(read.ok && read.performance.rate).toBeCloseTo(10, 1)
  })

  it('stops the clock at the last entry once everything is sold', () => {
    const read = performanceOf(
      [entry('buy', '2020-01-01', 1000, 10), entry('sell', '2020-07-01', 1100, 10)],
      worth(0, null),
      TODAY,
    )
    expect(read.ok && read.performance).toMatchObject({ yearly: false, realised: 100, rate: 10 })
  })

  it('lets units bought on a day be sold on it', () => {
    const sold = entry('sell', '2026-02-01', 110, 1)
    const read = performanceOf([sold, entry('buy', '2026-02-01', 100, 1)], worth(0, null), TODAY)
    expect(read.ok && read.performance.realised).toBe(10)
  })

  describe('after a stock split', () => {
    const splits = [{ at: '2026-06-10T13:30:00.000Z', ratio: 10 }]
    const read = (entries: readonly Transaction[], quantity: number, value = 1200, over = splits) =>
      performanceOf(entries, { ...worth(quantity, value), splits: over }, TODAY)

    it('reads the trades from before it in the units from after it', () => {
      const answer = read(
        [entry('buy', '2026-01-10', 1000, 10), entry('sell', '2026-07-01', 600, 50)],
        50,
        700,
      )
      expect(answer.ok && answer.performance).toMatchObject({
        invested: 1000,
        realised: 100,
        unrealised: 200,
      })
    })

    it('counts a trade on the day of the split in the new units', () => {
      const answer = read(
        [entry('buy', '2026-01-10', 1000, 10), entry('buy', '2026-06-10', 100, 10)],
        110,
      )
      expect(answer.ok && answer.performance.unrealised).toBe(100)
    })

    it('takes trades that a broker has already restated as they are', () => {
      const answer = read([entry('buy', '2026-01-10', 1000, 100)], 100)
      expect(answer.ok && answer.performance.unrealised).toBe(200)
    })

    it('applies each of two splits only to what came before it', () => {
      const answer = read(
        [entry('buy', '2026-01-10', 500, 10), entry('buy', '2026-04-10', 500, 10)],
        120,
        1200,
        [
          { at: '2026-03-10T13:30:00.000Z', ratio: 5 },
          { at: '2026-06-10T13:30:00.000Z', ratio: 2 },
        ],
      )
      expect(answer.ok && answer.performance.unrealised).toBe(200)
    })

    it('takes trades restated for the first of two splits, before the second', () => {
      const answer = read([entry('buy', '2026-01-10', 1000, 50)], 100, 1200, [
        { at: '2026-03-10T13:30:00.000Z', ratio: 5 },
        { at: '2026-06-10T13:30:00.000Z', ratio: 2 },
      ])
      expect(answer.ok && answer.performance.unrealised).toBe(200)
    })

    it('allows for the rounding of a reverse split, also once everything is sold', () => {
      const thirds = [{ at: '2026-06-10T13:30:00.000Z', ratio: 1 / 3 }]
      const bought = entry('buy', '2026-01-10', 1000, 10)
      expect(read([bought], 3.333_333_33, 1200, thirds).ok).toBe(true)
      const sold = read([bought, entry('sell', '2026-07-01', 1100, 3.333_333_33)], 0, 0, thirds)
      expect(sold.ok && sold.performance).toMatchObject({ realised: 100, soldOn: '2026-07-01' })
    })

    it('states no return when neither reading leads to what is held', () => {
      expect(read([entry('buy', '2026-01-10', 1000, 10)], 70)).toEqual({
        ok: false,
        gap: 'quantity',
      })
    })
  })

  it('states nothing it cannot stand behind', () => {
    const buy = entry('buy', '2026-01-10', 1000, 10)
    const gapOf = (entries: readonly Transaction[], held = worth(10, 1100)) => {
      const read = performanceOf(entries, held, TODAY)
      return read.ok ? null : read.gap
    }
    expect(gapOf([])).toBe('no-trades')
    expect(gapOf([entry('dividend', '2026-01-10', 5)])).toBe('no-trades')
    expect(gapOf([buy, entry('dividend', '2026-02-10', 5, null, 'USD')])).toBe('currencies')
    expect(gapOf([buy], { ...worth(10, 1100), splitPending: true })).toBe('split')
    expect(gapOf([buy], { ...worth(10, 1100), outdated: true })).toBe('outdated')
    expect(gapOf([buy], worth(12, 1100))).toBe('quantity')
    expect(gapOf([buy, entry('sell', '2025-01-01', 5, 1)], worth(9, 1100))).toBe('quantity')
    expect(gapOf([buy], worth(10, null))).toBe('value')
    expect(gapOf([buy])).toBeNull()
  })
})
