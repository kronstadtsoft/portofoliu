import { computeNetWorth } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { FRESH, fx, holding, input, price, YESTERDAY } from './fakes/networth'

describe('computeNetWorth issues', () => {
  it('flags a price that no refresh has confirmed within the threshold', () => {
    const result = computeNetWorth(
      input({
        holdings: [holding({ id: 1, symbol: 'AAPL', quantity: 10 })],
        prices: [price('AAPL', 300, 'USD', FRESH, '2026-07-31T22:59:00.000Z')],
        fxRates: [fx('USD', 1.25)],
      }),
    )

    expect(result.holdings[0]?.issues).toEqual(['stale-price'])
    expect(result.holdings[0]?.value).toBe(2400)
    expect(result.stale).toBe(true)
    expect(result.staleCount).toBe(1)
  })

  it('does not flag a quote from days ago that a refresh confirmed within the threshold', () => {
    const result = computeNetWorth(
      input({
        holdings: [holding({ id: 1, symbol: 'AAPL', quantity: 10 })],
        prices: [price('AAPL', 300, 'USD', '2026-07-29T20:00:00.000Z', '2026-07-31T23:01:00.000Z')],
        fxRates: [fx('USD', 1.25)],
      }),
    )

    expect(result.holdings[0]?.issues).toEqual([])
    expect(result.holdings[0]?.pricedAt).toBe('2026-07-29T20:00:00.000Z')
    expect(result.holdings[0]?.priceCheckedAt).toBe('2026-07-31T23:01:00.000Z')
    expect(result.stale).toBe(false)
  })

  it('flags an FX rate that no refresh has confirmed within the threshold', () => {
    const result = computeNetWorth(
      input({
        holdings: [holding({ id: 1, symbol: 'AAPL', quantity: 10 })],
        prices: [price('AAPL', 300, 'USD')],
        fxRates: [fx('USD', 1.25, YESTERDAY, '2026-07-30T12:59:00.000Z')],
      }),
    )

    expect(result.holdings[0]?.issues).toEqual(['stale-fx'])
  })

  it('does not flag an FX value date from days ago that a refresh confirmed in time', () => {
    const result = computeNetWorth(
      input({
        holdings: [holding({ id: 1, symbol: 'AAPL', quantity: 10 })],
        prices: [price('AAPL', 300, 'USD')],
        fxRates: [fx('USD', 1.25, '2026-07-28T00:00:00.000Z', '2026-07-30T13:01:00.000Z')],
      }),
    )

    expect(result.holdings[0]?.issues).toEqual([])
    expect(result.stale).toBe(false)
  })

  it('flags a hand-entered value that has not been reviewed in time', () => {
    const result = computeNetWorth(
      input({
        holdings: [
          holding({
            id: 6,
            kind: 'real-estate',
            valuation: 'manual',
            manualValue: { amount: 100_000, currency: 'EUR', asOf: '2025-01-01T00:00:00.000Z' },
          }),
        ],
      }),
    )

    expect(result.holdings[0]?.issues).toEqual(['stale-manual-value'])
    expect(result.netWorth).toBe(100_000)
  })

  it('reports a symbol with no price as unvalued instead of counting it as zero', () => {
    const result = computeNetWorth(
      input({
        holdings: [
          holding({ id: 1, symbol: 'AAPL', quantity: 10 }),
          holding({ id: 2, symbol: 'NOPE', quantity: 10 }),
        ],
        prices: [price('AAPL', 300, 'USD')],
        fxRates: [fx('USD', 1.25)],
      }),
    )

    expect(result.netWorth).toBe(2400)
    expect(result.valuedCount).toBe(1)
    expect(result.unvaluedCount).toBe(1)
    expect(result.issues).toContain('missing-price')
  })

  it('leaves a holding unvalued rather than zeroing it on a zero multiplier', () => {
    const result = computeNetWorth(
      input({
        holdings: [holding({ id: 1, symbol: 'AAPL', quantity: 10, unitMultiplier: 0 })],
        prices: [price('AAPL', 300, 'USD')],
        fxRates: [fx('USD', 1.25)],
      }),
    )

    expect(result.holdings[0]?.value).toBeNull()
    expect(result.holdings[0]?.issues).toEqual(['invalid-multiplier'])
    expect(result.unvaluedCount).toBe(1)
    expect(result.netWorth).toBe(0)
  })

  it('rejects a negative multiplier the same way', () => {
    const result = computeNetWorth(
      input({
        holdings: [holding({ id: 1, symbol: 'AAPL', quantity: 10, unitMultiplier: -1 })],
        prices: [price('AAPL', 300, 'USD')],
        fxRates: [fx('USD', 1.25)],
      }),
    )

    expect(result.holdings[0]?.issues).toEqual(['invalid-multiplier'])
  })

  it('counts an absent price as unvalued without calling the holding stale', () => {
    const result = computeNetWorth(
      input({ holdings: [holding({ id: 1, symbol: 'NOPE', quantity: 10 })] }),
    )

    expect(result.holdings[0]?.issues).toEqual(['missing-price'])
    expect(result.holdings[0]?.stale).toBe(false)
    expect(result.unvaluedCount).toBe(1)
    expect(result.staleCount).toBe(0)
    expect(result.stale).toBe(false)
  })

  it('flags an undated hand-entered value without calling it stale', () => {
    const result = computeNetWorth(
      input({
        holdings: [
          holding({
            id: 6,
            kind: 'cash',
            valuation: 'manual',
            manualValue: { amount: 1000, currency: 'EUR', asOf: null },
          }),
        ],
      }),
    )

    expect(result.holdings[0]?.issues).toEqual(['undated-manual-value'])
    expect(result.holdings[0]?.stale).toBe(false)
    expect(result.holdings[0]?.value).toBe(1000)
    expect(result.stale).toBe(false)
  })
})
