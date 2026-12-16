import { computeNetWorth, type NetWorthHolding } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { lastConfirmedAt } from '../app/lib/last-confirmed'

const NOW = new Date('2026-08-04T12:00:00.000Z')

const THRESHOLDS = {
  priceStaleAfterMinutes: 120,
  fxStaleAfterHours: 36,
  manualValueStaleAfterDays: 180,
}

const apple: NetWorthHolding = {
  id: 1,
  name: 'Apple',
  kind: 'stock',
  valuation: 'price-feed',
  accountId: null,
  symbol: 'AAPL',
  quantity: 10,
  unitMultiplier: 1,
  manualValue: null,
  closedAt: null,
  lifecycle: 'active',
}

const house: NetWorthHolding = {
  ...apple,
  id: 2,
  name: 'House',
  kind: 'real-estate',
  valuation: 'manual',
  symbol: null,
  manualValue: { amount: 250_000, currency: 'EUR', asOf: '2025-12-01T00:00:00.000Z' },
}

const valued = (holding: NetWorthHolding, priceCheckedAt: string, rateCheckedAt: string) => {
  const [valuation] = computeNetWorth({
    baseCurrency: 'EUR',
    holdings: [holding],
    prices: [
      {
        symbol: 'AAPL',
        price: 300,
        currency: 'USD',
        fetchedAt: '2026-07-31T20:00:00.000Z',
        checkedAt: priceCheckedAt,
        source: 'yahoo',
      },
    ],
    fxRates: [
      {
        base: 'EUR',
        quote: 'USD',
        rate: 1.25,
        fetchedAt: '2026-07-31T00:00:00.000Z',
        checkedAt: rateCheckedAt,
      },
    ],
    thresholds: THRESHOLDS,
    asOf: NOW,
  }).holdings
  if (valuation === undefined) {
    throw new Error('computeNetWorth left the holding out')
  }
  return valuation
}

const NO_MANUAL_VALUES = new Map<number, string | null>()

describe('lastConfirmedAt', () => {
  it('is null for a valuation whose figures were all confirmed in time', () => {
    const fresh = valued(apple, '2026-08-04T11:45:00.000Z', '2026-08-04T11:45:00.000Z')

    expect(lastConfirmedAt(fresh, NO_MANUAL_VALUES)).toBeNull()
  })

  it('names the last check of a price that has gone unconfirmed', () => {
    const late = valued(apple, '2026-08-04T09:00:00.000Z', '2026-08-04T11:45:00.000Z')

    expect(lastConfirmedAt(late, NO_MANUAL_VALUES)).toBe('2026-08-04T09:00:00.000Z')
  })

  it('names the older check when the price and the rate have both gone unconfirmed', () => {
    const both = valued(apple, '2026-08-04T09:00:00.000Z', '2026-08-02T09:00:00.000Z')

    expect(lastConfirmedAt(both, NO_MANUAL_VALUES)).toBe('2026-08-02T09:00:00.000Z')
  })

  it('names the date a stale hand-entered value was given', () => {
    const manual = valued(house, '2026-08-04T11:45:00.000Z', '2026-08-04T11:45:00.000Z')
    const asOf = new Map([[house.id, '2025-12-01T00:00:00.000Z']])

    expect(lastConfirmedAt(manual, asOf)).toBe('2025-12-01T00:00:00.000Z')
  })
})
