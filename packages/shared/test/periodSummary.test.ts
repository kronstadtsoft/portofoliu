import { describe, expect, it } from 'vitest'
import { periodChange, periodDays } from '../src'

const quoted = (holdingId: number, quantity: number, value: number | null, unitMultiplier = 1) => ({
  holdingId,
  name: `Share ${holdingId}`,
  kind: 'stock',
  valuation: 'price-feed',
  quantity,
  unitMultiplier,
  value,
})

const byHand = (holdingId: number, value: number, kind = 'cash') => ({
  ...quoted(holdingId, 1, value),
  kind,
  valuation: 'manual',
})

const DAYS = { after: '2026-12-25', until: '2027-01-01' }

const inDollars = (holdingId: number, native: number, value: number) => ({
  ...byHand(holdingId, value),
  nativeValue: native,
  fxRate: value / native,
  nativeCurrency: 'USD',
})

const change = (before: readonly unknown[], now: readonly unknown[], splitAt?: string) =>
  periodChange({ holdings: before }, { holdings: now }, DAYS, {
    holdings: [1, 2, 3, 4, 5].map((id) => ({
      id,
      symbol: id === 1 ? 'AAA' : null,
      splitRatios: {},
    })),
    splits: new Map(splitAt === undefined ? [] : [['AAA', { at: splitAt, ratio: 10 }]]),
  })

describe('periodDays', () => {
  it.each([
    ['7d', '2027-01-01', '2026-12-25', '2027-01-01', true],
    ['30d', '2027-01-01', '2026-12-02', '2027-01-01', true],
    ['last-month', '2027-01-01', '2026-11-30', '2026-12-31', false],
    ['last-month', '2028-03-31', '2028-01-31', '2028-02-29', false],
  ] as const)('covers %s on %s', (period, today, after, until, current) => {
    expect(periodDays(period, today)).toEqual({ after, until, current })
  })
})

describe('periodChange', () => {
  it('splits a change into prices, trades and values by hand, which add up', () => {
    // 10 units at 10 become 15 at 12: 20 from the price, 60 from the 5 bought.
    expect(
      change(
        [quoted(1, 10, 100), byHand(2, 500), byHand(3, 300, 'liability'), quoted(4, 1, 50)],
        [quoted(1, 15, 180), byHand(2, 440), byHand(3, 250, 'liability'), quoted(5, 2, 70)],
      ),
    ).toEqual({
      from: 350,
      to: 440,
      changePct: 25.71,
      market: 20,
      traded: 60 - 50 + 70,
      revalued: -60 + 50,
      up: [{ holdingId: 1, name: 'Share 1', amount: 20, changePct: 20 }],
      down: [],
      leftOut: [],
    })
  })

  it('has parts that add up to the change to the cent', () => {
    const read = change(
      [quoted(1, 1, 10), quoted(2, 1, 10), byHand(3, 10)],
      [quoted(1, 1, 102.804), quoted(4, 1, 10.004), byHand(3, 10.004)],
    )
    expect(read).toMatchObject({ from: 30, to: 122.81, traded: 0 })
    expect([read?.market, read?.revalued]).toEqual([92.81, 0])
  })

  const DURING = '2026-12-28T14:30:00.000Z'
  const BEFORE = '2026-12-24T14:30:00.000Z'

  it('does not read a split as a fall when the units followed it', () => {
    expect(change([quoted(1, 10, 1000)], [quoted(1, 100, 1100)], DURING)).toMatchObject({
      market: 100,
      traded: 0,
      up: [{ changePct: 10 }],
    })
  })

  it.each([
    ['not answered by the end', 10, 1000, 10, 100, DURING],
    ['entered by the member before it came', 100, 10_000, 100, 1100, DURING],
    ['answered after a start that had its price', 10, 100, 100, 1000, BEFORE],
  ])('leaves out a holding with a split %s', (_, units, from, unitsNow, to, at) => {
    expect(
      change([quoted(1, units, from), byHand(2, 5)], [quoted(1, unitsNow, to), byHand(2, 5)], at),
    ).toMatchObject({ from: 5, to: 5, market: 0, traded: 0, leftOut: ['Share 1'] })
  })

  it.each([
    [120, 1200],
    [70, 700],
  ])('leaves it out too when a trade came after the answer: %i units', (units, value) => {
    expect(change([quoted(1, 10, 100)], [quoted(1, units, value)], BEFORE)).toMatchObject({
      traded: 0,
      leftOut: ['Share 1'],
    })
  })

  it('leaves out a deleted holding whose units changed, as its splits are gone with it', () => {
    const [before, now] = [[quoted(9, 10, 1000)], [quoted(9, 100, 1100)]]
    expect(change(before, now)).toMatchObject({ from: 0, leftOut: ['Share 9'] })
    expect(change(before, [quoted(9, 10, 1100)])).toMatchObject({ market: 100, leftOut: [] })
  })

  it('does not read a small rest as a fallen price or a moved rate', () => {
    const coins = (quantity: number, value: number) => ({
      ...quoted(1, quantity, value),
      unitPrice: 90_000,
      fxRate: 1,
    })
    expect(change([coins(1, 90_000)], [coins(1e-8, 0)])).toMatchObject({
      market: 0,
      traded: -90_000,
      down: [],
    })
    const lei = (native: number, value: number) => ({
      ...inDollars(2, native, value),
      fxRate: 0.197_04,
    })
    expect(change([lei(500_000, 98_520)], [lei(5, 0.99)])).toMatchObject({ market: 0 })
  })

  it('counts a delisted share that got a value by hand as that', () => {
    expect(change([quoted(1, 10, 1000)], [byHand(1, 0)])).toMatchObject({
      traded: 0,
      revalued: -1000,
    })
  })

  it('counts a holding whose split was settled before the period', () => {
    expect(change([quoted(1, 10, 100)], [quoted(1, 12, 108)], BEFORE)).toMatchObject({
      market: -10,
      traded: 18,
      down: [{ amount: -10, changePct: -10 }],
      leftOut: [],
    })
  })

  it('leaves out a holding without a price at one end, and ignores one without any', () => {
    expect(change([quoted(1, 10, null)], [quoted(1, 10, 100)])).toMatchObject({
      from: 0,
      to: 0,
      changePct: null,
      leftOut: ['Share 1'],
    })
    expect(change([quoted(1, 10, null)], [quoted(1, 10, null)])).toMatchObject({ leftOut: [] })
  })

  it('counts what the exchange rate did to foreign cash as the market, and the rest by hand', () => {
    expect(change([inDollars(2, 10_000, 9000)], [inDollars(2, 11_000, 10_450)])).toMatchObject({
      market: 500,
      revalued: 950,
    })
  })

  it('takes a corrected symbol and a first purchase for trades', () => {
    const corrected = { ...quoted(1, 10, 200), symbol: 'BBB' }
    expect(
      change([quoted(1, 10, 1000), quoted(2, 0, 0)], [corrected, quoted(2, 5, 50)]),
    ).toMatchObject({ market: 0, traded: -750, revalued: 0, down: [] })
  })

  it('names the three that did the most, each way', () => {
    const before = [1, 2, 3, 4, 5].map((id) => quoted(id, 1, 100))
    const now = [90, 105, 101, 110, 103].map((value, at) => quoted(at + 1, 1, value))
    const moved = change(before, now)
    expect(moved?.up.map(({ holdingId }) => holdingId)).toEqual([4, 2, 5])
    expect(moved?.down.map(({ holdingId }) => holdingId)).toEqual([1])
  })

  it('has nothing to say without the holdings of the earlier day', () => {
    expect(
      periodChange(null, { holdings: [] }, DAYS, { holdings: [], splits: new Map() }),
    ).toBeNull()
  })
})
