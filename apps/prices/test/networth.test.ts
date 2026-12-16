import { computeNetWorth } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { FRESH, fx, holding, input, LAST_WEEK, price, YESTERDAY } from './fakes/networth'

describe('computeNetWorth', () => {
  it('converts a foreign-currency position into the base currency', () => {
    const result = computeNetWorth(
      input({
        holdings: [holding({ id: 1, symbol: 'AAPL', quantity: 10 })],
        prices: [price('AAPL', 300, 'USD')],
        fxRates: [fx('USD', 1.25)],
      }),
    )

    expect(result.netWorth).toBe(2400)
    expect(result.holdings[0]?.nativeValue).toBe(3000)
    expect(result.holdings[0]?.nativeCurrency).toBe('USD')
    expect(result.holdings[0]?.issues).toEqual([])
  })

  it('applies unitMultiplier so grams of gold meet a per-ounce feed', () => {
    const result = computeNetWorth(
      input({
        holdings: [
          holding({
            id: 7,
            kind: 'gold',
            symbol: 'GC=F',
            quantity: 100,
            unitMultiplier: 0.032_150_7,
          }),
        ],
        prices: [price('GC=F', 4000, 'USD')],
        fxRates: [fx('USD', 1.25)],
      }),
    )

    expect(result.holdings[0]?.nativeValue).toBeCloseTo(12_860.28, 2)
    expect(result.netWorth).toBeCloseTo(10_288.22, 2)
  })

  it('values a manual holding from its own money group', () => {
    const result = computeNetWorth(
      input({
        holdings: [
          holding({
            id: 5,
            kind: 'cash',
            valuation: 'manual',
            symbol: null,
            manualValue: { amount: 20_000, currency: 'RON', asOf: FRESH },
          }),
        ],
        fxRates: [fx('RON', 5)],
      }),
    )

    expect(result.netWorth).toBe(4000)
    expect(result.holdings[0]?.issues).toEqual([])
  })

  it('leaves closed positions out of the totals entirely', () => {
    const result = computeNetWorth(
      input({
        holdings: [
          holding({ id: 1, symbol: 'AAPL', quantity: 10 }),
          holding({ id: 2, symbol: 'AAPL', quantity: 99, closedAt: YESTERDAY }),
        ],
        prices: [price('AAPL', 300, 'USD')],
        fxRates: [fx('USD', 1.25)],
      }),
    )

    expect(result.holdings).toHaveLength(1)
    expect(result.netWorth).toBe(2400)
  })

  it('groups values by asset kind with shares that add up', () => {
    const result = computeNetWorth(
      input({
        holdings: [
          holding({ id: 1, symbol: 'AAPL', quantity: 10 }),
          holding({
            id: 2,
            kind: 'cash',
            valuation: 'manual',
            manualValue: { amount: 600, currency: 'EUR', asOf: FRESH },
          }),
        ],
        prices: [price('AAPL', 300, 'USD')],
        fxRates: [fx('USD', 1.25)],
      }),
    )

    expect(result.byKind).toEqual([
      { kind: 'stock', value: 2400, share: 0.8 },
      { kind: 'cash', value: 600, share: 0.2 },
    ])
  })

  it('reports a missing FX leg rather than dropping the currency silently', () => {
    const result = computeNetWorth(
      input({
        holdings: [holding({ id: 1, symbol: 'AAPL', quantity: 10 })],
        prices: [price('AAPL', 300, 'USD')],
      }),
    )

    expect(result.holdings[0]?.value).toBeNull()
    expect(result.holdings[0]?.issues).toEqual(['missing-fx'])
    expect(result.netWorth).toBe(0)
  })

  it('values a USD position against a RON base through the EUR cross rate', () => {
    const result = computeNetWorth(
      input({
        baseCurrency: 'RON',
        holdings: [holding({ id: 1, symbol: 'AAPL', quantity: 10 })],
        prices: [price('AAPL', 300, 'USD')],
        fxRates: [fx('USD', 1.25), fx('RON', 5)],
      }),
    )

    expect(result.holdings[0]?.fxRate).toBeCloseTo(4, 10)
    expect(result.holdings[0]?.fxBasis).toEqual({
      kind: 'cross',
      via: 'EUR',
      checkedAt: FRESH,
    })
    expect(result.holdings[0]?.value).toBe(12_000)
    expect(result.netWorth).toBe(12_000)
    expect(result.issues).not.toContain('missing-fx')
  })

  it('stales a crossed valuation on its least recently checked leg', () => {
    const result = computeNetWorth(
      input({
        baseCurrency: 'RON',
        holdings: [holding({ id: 1, symbol: 'AAPL', quantity: 10 })],
        prices: [price('AAPL', 300, 'USD')],
        fxRates: [fx('USD', 1.25, YESTERDAY, FRESH), fx('RON', 5, YESTERDAY, LAST_WEEK)],
      }),
    )

    expect(result.holdings[0]?.issues).toContain('stale-fx')
    expect(result.holdings[0]?.fxBasis?.checkedAt).toBe(LAST_WEEK)
    expect(result.holdings[0]?.value).toBe(12_000)
  })

  it('carries the basis of an ordinary inverted rate, and none where no rate was used', () => {
    const result = computeNetWorth(
      input({
        holdings: [
          holding({ id: 1, symbol: 'AAPL', quantity: 10 }),
          holding({ id: 2, symbol: 'ASML.AS', quantity: 5 }),
        ],
        prices: [price('AAPL', 300, 'USD'), price('ASML.AS', 1000, 'EUR')],
        fxRates: [fx('USD', 1.25)],
      }),
    )

    expect(result.holdings[0]?.fxBasis).toEqual({
      kind: 'inverse',
      via: null,
      checkedAt: FRESH,
    })
    expect(result.holdings[0]?.fxRate).toBeCloseTo(0.8, 10)
    expect(result.holdings[1]?.fxBasis).toEqual({ kind: 'none', via: null, checkedAt: null })
  })

  it('reports no basis at all when the currency could not be converted', () => {
    const result = computeNetWorth(
      input({
        holdings: [holding({ id: 1, symbol: 'AAPL', quantity: 10 })],
        prices: [price('AAPL', 300, 'USD')],
      }),
    )

    expect(result.holdings[0]?.fxBasis).toBeNull()
  })

  it('needs no FX rate for a position already in the base currency', () => {
    const result = computeNetWorth(
      input({
        holdings: [holding({ id: 2, symbol: 'ASML.AS', quantity: 5 })],
        prices: [price('ASML.AS', 1000, 'EUR')],
      }),
    )

    expect(result.netWorth).toBe(5000)
    expect(result.holdings[0]?.fxRate).toBe(1)
    expect(result.issues).toEqual([])
  })
})

const owed = (amount: number, id = 90) =>
  holding({
    id,
    kind: 'liability',
    name: 'Mortgage',
    valuation: 'manual',
    symbol: null,
    accountId: null,
    manualValue: { amount, currency: 'EUR', asOf: FRESH },
  })

describe('a liability is owed, not owned', () => {
  it('reports gross assets, what is owed, and the difference as net worth', () => {
    const result = computeNetWorth(
      input({
        holdings: [holding({ id: 1, symbol: 'AAPL', quantity: 10 }), owed(60_000)],
        prices: [price('AAPL', 300, 'USD')],
        fxRates: [fx('USD', 1.25)],
      }),
    )

    expect(result.grossAssets).toBe(2400)
    expect(result.totalLiabilities).toBe(60_000)
    expect(result.netWorth).toBe(-57_600)
    expect(result.valuedCount).toBe(2)
  })

  it('keeps the balance owed positive on its own row and gives it no share', () => {
    const result = computeNetWorth(
      input({
        holdings: [
          holding({ id: 1, symbol: 'AAPL', quantity: 10 }),
          holding({
            id: 2,
            kind: 'cash',
            valuation: 'manual',
            symbol: null,
            manualValue: { amount: 600, currency: 'EUR', asOf: FRESH },
          }),
          owed(1000),
        ],
        prices: [price('AAPL', 300, 'USD')],
        fxRates: [fx('USD', 1.25)],
      }),
    )

    expect(result.byKind).toEqual([
      { kind: 'stock', value: 2400, share: 0.8 },
      { kind: 'cash', value: 600, share: 0.2 },
      { kind: 'liability', value: 1000, share: null },
    ])
  })

  it('divides the shares by gross assets, so what is owed never moves them', () => {
    const withoutDebt = computeNetWorth(
      input({
        holdings: [holding({ id: 1, symbol: 'AAPL', quantity: 10 })],
        prices: [price('AAPL', 300, 'USD')],
        fxRates: [fx('USD', 1.25)],
      }),
    )
    const withDebt = computeNetWorth(
      input({
        holdings: [holding({ id: 1, symbol: 'AAPL', quantity: 10 }), owed(2300)],
        prices: [price('AAPL', 300, 'USD')],
        fxRates: [fx('USD', 1.25)],
      }),
    )

    expect(withoutDebt.byKind[0]?.share).toBe(1)
    expect(withDebt.byKind[0]?.share).toBe(1)
    expect(withDebt.netWorth).toBe(100)
  })

  it('survives a ledger that is nothing but debt, where there is no denominator at all', () => {
    const result = computeNetWorth(input({ holdings: [owed(60_000)] }))

    expect(result.grossAssets).toBe(0)
    expect(result.netWorth).toBe(-60_000)
    expect(result.byKind).toEqual([{ kind: 'liability', value: 60_000, share: null }])
  })

  it('reports a zero share rather than a division blowup when gross assets are zero', () => {
    const result = computeNetWorth(
      input({
        holdings: [
          holding({
            id: 3,
            kind: 'cash',
            valuation: 'manual',
            symbol: null,
            manualValue: { amount: 0, currency: 'EUR', asOf: FRESH },
          }),
          owed(60_000),
        ],
      }),
    )

    expect(result.grossAssets).toBe(0)
    expect(result.byKind).toEqual([
      { kind: 'cash', value: 0, share: 0 },
      { kind: 'liability', value: 60_000, share: null },
    ])
  })

  it('leaves a closed liability out of the totals, as it does a closed asset', () => {
    const result = computeNetWorth(
      input({
        holdings: [
          holding({ id: 1, symbol: 'AAPL', quantity: 10 }),
          { ...owed(60_000), closedAt: YESTERDAY },
        ],
        prices: [price('AAPL', 300, 'USD')],
        fxRates: [fx('USD', 1.25)],
      }),
    )

    expect(result.totalLiabilities).toBe(0)
    expect(result.netWorth).toBe(2400)
  })
})
