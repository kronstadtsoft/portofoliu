import type {
  NetWorthFxRate,
  NetWorthHolding,
  NetWorthInput,
  NetWorthPrice,
} from '@portfolio/shared'

const NOW = new Date('2026-08-01T01:00:00.000Z')

const FRESH = '2026-08-01T00:30:00.000Z'

const YESTERDAY = '2026-07-31T00:00:00.000Z'

const LAST_WEEK = '2026-07-25T00:00:00.000Z'

const THRESHOLDS = {
  priceStaleAfterMinutes: 120,
  fxStaleAfterHours: 36,
  manualValueStaleAfterDays: 180,
}

const holding = (
  overrides: Partial<NetWorthHolding> & Pick<NetWorthHolding, 'id'>,
): NetWorthHolding => ({
  name: `holding ${overrides.id}`,
  kind: 'stock',
  valuation: 'price-feed',
  accountId: 1,
  symbol: null,
  quantity: 1,
  unitMultiplier: 1,
  manualValue: null,
  closedAt: null,
  lifecycle: 'active',
  ...overrides,
})

const price = (
  symbol: string,
  value: number,
  currency: NetWorthPrice['currency'],
  fetchedAt = FRESH,
  checkedAt = FRESH,
): NetWorthPrice => ({ symbol, price: value, currency, fetchedAt, checkedAt, source: 'yahoo' })

const fx = (
  quote: NetWorthFxRate['quote'],
  rate: number,
  fetchedAt = YESTERDAY,
  checkedAt = FRESH,
): NetWorthFxRate => ({ base: 'EUR', quote, rate, fetchedAt, checkedAt })

const input = (overrides: Partial<NetWorthInput>): NetWorthInput => ({
  baseCurrency: 'EUR',
  holdings: [],
  prices: [],
  fxRates: [],
  thresholds: THRESHOLDS,
  asOf: NOW,
  ...overrides,
})

export { FRESH, fx, holding, input, LAST_WEEK, NOW, price, THRESHOLDS, YESTERDAY }
