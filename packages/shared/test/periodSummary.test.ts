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

const change = (
  before: readonly unknown[],
  now: readonly unknown[],
  decision?: 'applied' | 'kept',
  ratio = 10,
  at = '2026-12-28T14:30:00.000Z',
) =>
  periodChange({ holdings: before }, { holdings: now }, DAYS, {
    holdings: [
      {
        id: 1,
        symbol: 'AAA',
        splitRatios: {},
        splitDecisions: decision === undefined ? {} : { [at]: decision },
      },
    ],
    splits: new Map(decision === undefined ? [] : [['AAA', { at, ratio }]]),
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

  it('does not read an applied split as a fall', () => {
    expect(change([quoted(1, 10, 1000)], [quoted(1, 100, 1100)], 'applied')).toMatchObject({
      market: 100,
      traded: 0,
      up: [{ changePct: 10 }],
    })
  })

  it('leaves out a holding with an open split, or without a price at one end', () => {
    const open = change(
      [quoted(1, 10, 1000), byHand(2, 5)],
      [quoted(1, 10, 100), byHand(2, 5)],
      'kept',
    )
    expect(open).toMatchObject({ from: 5, to: 5, leftOut: ['Share 1'] })
    expect(change([quoted(1, 10, null)], [quoted(1, 10, 100)])).toMatchObject({
      from: 0,
      to: 0,
      changePct: null,
      leftOut: ['Share 1'],
    })
  })

  it('ignores a split from before the period', () => {
    expect(
      change([quoted(1, 10, 100)], [quoted(1, 10, 90)], 'kept', 10, '2026-12-25T14:30:00.000Z'),
    ).toMatchObject({ market: -10, down: [{ amount: -10, changePct: -10 }], leftOut: [] })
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
