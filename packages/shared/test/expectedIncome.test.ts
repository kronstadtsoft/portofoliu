import { describe, expect, it } from 'vitest'
import {
  type EarningHolding,
  expectedIncome,
  type HeldMarket,
  type LedgerTransaction,
  type Payouts,
  readPayouts,
} from '../src/index'

const TODAY = '2026-06-30'

const NOW = `${TODAY}T09:00:00.000Z`

const share = (over: Partial<EarningHolding> = {}): EarningHolding => ({
  id: 1,
  name: 'Rail company',
  kind: 'stock',
  valuation: 'price-feed',
  symbol: 'R',
  quantity: 100,
  unitMultiplier: 1,
  costBasis: { amount: 2000, currency: 'EUR' },
  closedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  lifecycle: 'active',
  splitDecisions: {},
  ...over,
})

const market = (
  worth: Readonly<Record<number, number>>,
  over: Partial<HeldMarket> = {},
): HeldMarket => ({
  breakdown: {
    baseCurrency: 'EUR',
    holdings: Object.entries(worth).map(([id, value]) => ({
      holdingId: Number(id),
      nativeCurrency: 'EUR',
      nativeValue: value,
      value,
      fxRate: 1,
    })) as unknown as HeldMarket['breakdown']['holdings'],
  },
  fxRates: [],
  splits: new Map(),
  ...over,
})

const received = (over: Partial<LedgerTransaction>): LedgerTransaction => ({
  id: 1,
  holdingId: 1,
  type: 'interest',
  day: '2026-03-10',
  quantity: null,
  amount: 40,
  currency: 'EUR',
  notes: null,
  changesHolding: false,
  taxWithheld: null,
  recordedAt: null,
  updatedAt: null,
  ...over,
})

const paying = (payouts: Payouts, today = TODAY, holding = share()) =>
  expectedIncome(
    [holding],
    [],
    market({ 1: 4000 }),
    new Map([['R', { currency: 'EUR', payouts, readAt: `${today}T03:07:00.000Z` }]]),
    today,
  )

/** The first of each month, this many months back from June 2026. */
const monthly = (count: number, amount: number): Payouts =>
  Object.fromEntries(
    Array.from({ length: count }, (_, back) => [
      new Date(Date.UTC(2026, 5 - back, 1)).toISOString().slice(0, 10),
      amount,
    ]),
  )

describe('expectedIncome', () => {
  it('repeats the last year of dividends for the units held now, by month and with both yields', () => {
    const read = paying({ '2025-05-20': 9, '2025-11-12': 0.5, '2026-05-14': 0.7 })

    expect(read).toMatchObject({
      currency: 'EUR',
      total: 120,
      yieldPct: 3,
      yieldOnCostPct: 6,
      unknown: [],
      holdings: [{ basis: 'dividends', payments: 2, amount: 120, currency: 'EUR' }],
    })
    expect(read.holdings[0]?.perUnit).toBeCloseTo(1.2)
    expect(read.months).toHaveLength(13)
    expect(read.months.filter(({ amount }) => amount > 0)).toEqual([
      { month: '2026-11', amount: 50 },
      { month: '2027-05', amount: 70 },
    ])
  })

  it('names about when each dividend comes, a year after the last one', () => {
    const read = paying({ '2025-11-12': 0.5, '2026-05-14': 0.7 })

    expect(read.dividends).toEqual([
      { holdingId: 1, name: 'Rail company', day: '2026-11-12', amount: 50 },
      { holdingId: 1, name: 'Rail company', day: '2027-05-14', amount: 70 },
    ])
  })

  it('keeps each month of a fund that pays on the first working day', () => {
    const firsts = ['01-02', '02-02', '03-02', '04-01', '05-01', '06-01']
    const seconds = ['07-01', '08-03', '09-01', '10-01', '11-02', '12-01']
    const read = paying(
      Object.fromEntries([...firsts, ...seconds].map((day) => [`2026-${day}`, 1])),
      '2026-12-28',
    )

    expect(read.months.map(({ amount }) => amount)).toEqual([0, ...Array(12).fill(100)])
    expect(read.dividends.map(({ day }) => day.slice(5))).toEqual([
      '01-01',
      '02-02',
      '03-02',
      '04-01',
      '05-03',
      '06-01',
      '07-01',
      '08-03',
      '09-01',
      '10-01',
      '11-02',
      '12-01',
    ])
  })

  it('stays in the month at its ends, and in February', () => {
    const days = (day: string, today: string) =>
      paying({ [day]: 1 }, today).dividends.map((one) => one.day)

    expect(days('2025-10-31', '2025-12-01')).toEqual(['2026-10-30'])
    expect(days('2026-01-31', '2026-02-10')).toEqual(['2027-01-29'])
    expect(days('2027-05-01', '2027-06-01')).toEqual(['2028-05-01'])
    expect(days('2028-02-29', '2028-03-10')).toEqual(['2029-02-28'])
  })

  it('names no day for a late dividend, nor for recorded income', () => {
    const late = paying({ '2025-06-20': 1 })
    const recorded = expectedIncome(
      [share({ kind: 'bond', symbol: null, valuation: 'manual' })],
      [received({})],
      market({ 1: 4000 }),
      new Map(),
      TODAY,
    )

    expect(late).toMatchObject({ total: 100, dividends: [] })
    expect(recorded).toMatchObject({ total: 40, dividends: [] })
  })

  it('counts twelve monthly dividends, four quarterly ones and one yearly one', () => {
    expect(paying(monthly(30, 0.1)).holdings[0]).toMatchObject({ payments: 12, amount: 120 })
    expect(
      paying({
        '2025-06-12': 1,
        '2025-09-11': 1,
        '2025-12-11': 1,
        '2026-03-12': 1,
        '2026-06-11': 1,
      }).holdings[0],
    ).toMatchObject({ payments: 4, amount: 400 })
    // Five weeks earlier than the year before.
    expect(paying({ '2025-06-20': 2, '2026-05-16': 3 }).holdings[0]).toMatchObject({
      payments: 1,
      amount: 300,
    })
  })

  it('keeps last year out when a company moved its days', () => {
    const count = (days: readonly string[], today = '2026-12-28') =>
      paying(Object.fromEntries(days.map((day) => [day, 1])), today).holdings[0]?.payments
    const every = (step: number, times: number) =>
      Array.from({ length: times }, (_, back) =>
        new Date(Date.parse('2026-12-18') - back * step * 86_400_000).toISOString().slice(0, 10),
      )

    expect(count(['2024-06-20', '2025-06-20', '2026-04-20'])).toBe(1)
    expect(count(['2025-05-12', '2025-10-15', '2026-05-11', '2026-08-12'])).toBe(2)
    // A small and a large part, three months apart, after either of them.
    const parts = ['2024-05-14', '2024-08-13', '2025-05-13', '2025-08-12', '2026-05-12']
    expect(count(parts)).toBe(2)
    expect(count([...parts, '2026-08-11'])).toBe(2)
    expect(count(every(7, 150))).toBe(52)
    expect(count([...every(91, 13), '2026-07-01'])).toBe(5)
    // Two in December, the second in place of January.
    const months = ['02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']
    const bond = [2025, 2026].flatMap((year) => months.map((month) => `${year}-${month}-02`))
    expect(count([...bond, '2025-12-19'], '2026-12-10')).toBe(12)
  })

  it('does not take an old row, or one from before a split, for a company that stopped', () => {
    const read = (readAt: string, splits: HeldMarket['splits'] = new Map()) =>
      expectedIncome(
        [share({ createdAt: '2026-06-29T12:00:00.000Z' })],
        [],
        market({ 1: 4000 }, { splits }),
        new Map([['R', { currency: 'EUR', payouts: { '2024-01-11': 1 }, readAt }]]),
        TODAY,
      ).unknown
    expect(read('2026-06-01T03:07:00.000Z')).toHaveLength(1)
    expect(read('2026-06-29T03:07:00.000Z')).toHaveLength(0)
    const split = new Map([['R', { at: '2026-06-29T07:00:00.000Z', ratio: 10 }]])
    expect(read('2026-06-29T03:07:00.000Z', split)).toHaveLength(1)
  })

  it('waits for a late dividend and gives up on one that stopped', () => {
    const quarterly = { '2025-06-12': 1, '2025-09-11': 1, '2025-12-11': 1, '2026-03-12': 1 }

    const late = paying(quarterly)
    expect(late.total).toBe(400)
    expect(late.months[0]).toEqual({ month: '2026-06', amount: 100 })
    expect(paying(quarterly, '2026-09-01')).toMatchObject({ total: 0, holdings: [], unknown: [] })
  })

  it('says nothing certain of a dividend in doubt, a split to answer or a symbol never read', () => {
    const doubtful = paying({ '2025-12-11': null, '2026-06-11': 1 })
    expect(doubtful).toMatchObject({ total: 0, unknown: [{ holdingId: 1, name: 'Rail company' }] })

    const known = new Map([
      ['R', { currency: 'EUR' as const, payouts: { '2026-06-11': 1 }, readAt: NOW }],
    ])
    const split = market(
      { 1: 4000 },
      { splits: new Map([['R', { at: '2026-06-01T00:00:00.000Z', ratio: 2 }]]) },
    )
    expect(expectedIncome([share()], [], split, known, TODAY).unknown).toHaveLength(1)
    expect(expectedIncome([share()], [], market({ 1: 4000 }), new Map(), TODAY).unknown).toEqual([
      { holdingId: 1, name: 'Rail company' },
    ])
  })

  it('takes recorded income where no dividends are known, and leaves debts and closed ones out', () => {
    const bond = share({ id: 2, name: 'Bond', kind: 'bond', valuation: 'manual', symbol: null })
    const read = expectedIncome(
      [
        bond,
        share({ id: 3, name: 'Loan', kind: 'liability', valuation: 'manual', symbol: null }),
        share({ id: 4, name: 'Sold', closedAt: '2026-01-01T00:00:00.000Z' }),
        share({ id: 5, name: 'Gold', kind: 'gold', symbol: 'XAU' }),
        share({ id: 6, name: 'Fund that keeps it', symbol: 'KEEPS' }),
        share({ id: 7, name: 'Gone', lifecycle: 'delisted', symbol: 'GONE' }),
        share({ id: 8, name: 'Silent bond', kind: 'bond', valuation: 'manual', symbol: null }),
        share({ id: 9, name: 'Flat', kind: 'real-estate', valuation: 'manual', symbol: null }),
      ],
      [
        received({ holdingId: 2 }),
        received({ holdingId: 2, day: '2025-06-30', amount: 900 }),
        received({ holdingId: 2, type: 'fee', amount: 5 }),
        received({ holdingId: 3 }),
        received({ holdingId: 4 }),
      ],
      market({ 2: 1000 }),
      new Map([['KEEPS', { currency: 'EUR', payouts: {}, readAt: NOW }]]),
      TODAY,
    )

    expect(read).toMatchObject({
      total: 40,
      unknown: [{ holdingId: 8, name: 'Silent bond' }],
      holdings: [{ holdingId: 2, basis: 'recorded', perUnit: null, yieldPct: 4 }],
    })
  })

  it('converts at the rate of today, and leaves the yield on cost out without a cost', () => {
    const read = expectedIncome(
      [share({ costBasis: null })],
      [],
      market(
        { 1: 4000 },
        { fxRates: [{ base: 'EUR', quote: 'USD', rate: 1.25, fetchedAt: NOW, checkedAt: NOW }] },
      ),
      new Map([['R', { currency: 'USD', payouts: { '2026-06-11': 1 }, readAt: NOW }]]),
      TODAY,
    )

    expect(read).toMatchObject({ total: 80, yieldPct: 2, yieldOnCostPct: null })
  })
})

describe('readPayouts', () => {
  it('asks for the dividends alone, and tells a symbol without any from one never read', async () => {
    const asked: string[] = []
    const found = await readPayouts(
      (path) => {
        asked.push(path)
        return Promise.resolve({
          docs: [
            { symbol: 'NONE', currency: 'EUR', payouts: {}, updatedAt: NOW },
            { symbol: 'OLD-ROW', currency: 'EUR', payouts: null, updatedAt: NOW },
            {
              symbol: 'PAYS',
              currency: 'USD',
              updatedAt: NOW,
              payouts: { '2026-06-11': 1, soon: 2, '2026-03-12': null },
            },
          ],
        })
      },
      ['NONE', 'OLD-ROW', 'PAYS', 'PAYS'],
    )

    expect(asked).toHaveLength(1)
    expect(asked[0]).not.toContain('days')
    expect(Object.fromEntries(found)).toEqual({
      NONE: { currency: 'EUR', payouts: {}, readAt: NOW },
      PAYS: { currency: 'USD', payouts: { '2026-06-11': 1, '2026-03-12': null }, readAt: NOW },
    })
  })
})
