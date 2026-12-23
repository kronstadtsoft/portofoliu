import { describe, expect, it } from 'vitest'
import { buildFxIndex, type NetWorthFxRate, resolveConversion } from '../src/conversion'
import { normalizeMinorUnits } from '../src/currencies'
import {
  computeNetWorth,
  type NetWorthHolding,
  type NetWorthInput,
  type NetWorthPrice,
} from '../src/networth'
import { oldestOf } from '../src/time'

const AS_OF = new Date('2026-08-01T12:00:00.000Z')
const FRESH = '2026-08-01T11:30:00.000Z'
const STALE = '2026-07-01T00:00:00.000Z'

const rate = (
  base: NetWorthFxRate['base'],
  quote: NetWorthFxRate['quote'],
  value: number,
  fetchedAt = FRESH,
  checkedAt = fetchedAt,
): NetWorthFxRate => ({ base, quote, rate: value, fetchedAt, checkedAt })

const holding = (overrides: Partial<NetWorthHolding> = {}): NetWorthHolding => ({
  id: 1,
  name: 'Test',
  kind: 'stock',
  valuation: 'price-feed',
  accountId: 1,
  symbol: 'AAPL',
  quantity: 10,
  unitMultiplier: null,
  manualValue: null,
  closedAt: null,
  lifecycle: 'active',
  ...overrides,
})

const netWorthInput = (overrides: Partial<NetWorthInput> = {}): NetWorthInput => ({
  baseCurrency: 'EUR',
  holdings: [],
  prices: [],
  fxRates: [],
  thresholds: {
    priceStaleAfterMinutes: 120,
    fxStaleAfterHours: 36,
    manualValueStaleAfterDays: 180,
  },
  asOf: AS_OF,
  ...overrides,
})

describe('normalizeMinorUnits', () => {
  it('divides explicitly mapped minor units by 100', () => {
    const gbp = normalizeMinorUnits(117.85, 'GBp')
    expect(gbp.currency).toBe('GBP')
    expect(gbp.amount).toBeCloseTo(1.1785, 6)
    expect(normalizeMinorUnits(200, 'GBX')).toEqual({ amount: 2, currency: 'GBP' })
    expect(normalizeMinorUnits(200, 'GBx')).toEqual({ amount: 2, currency: 'GBP' })
    expect(normalizeMinorUnits(5000, 'ZAc')).toEqual({ amount: 50, currency: 'ZAR' })
    expect(normalizeMinorUnits(5000, 'ZAC')).toEqual({ amount: 50, currency: 'ZAR' })
    expect(normalizeMinorUnits(350, 'ILa')).toEqual({ amount: 3.5, currency: 'ILS' })
    expect(normalizeMinorUnits(350, 'ILA')).toEqual({ amount: 3.5, currency: 'ILS' })
  })

  it('never divides unmapped mixed-case currency codes like USd or XXc', () => {
    expect(normalizeMinorUnits(100, 'USd')).toEqual({ amount: 100, currency: 'USD' })
    expect(normalizeMinorUnits(250, 'XXc')).toEqual({ amount: 250, currency: 'XXC' })
    expect(normalizeMinorUnits(308.91, 'usd')).toEqual({ amount: 308.91, currency: 'USD' })
  })
})

describe('buildFxIndex and resolveConversion', () => {
  it('deduplicates by parsed fetchedAt timestamp and tie-breaks by checkedAt', () => {
    const index = buildFxIndex(
      [
        rate('EUR', 'USD', 1.1, '2026-08-01T00:00:00Z', '2026-08-01T01:00:00Z'),
        rate('EUR', 'USD', 1.2, '2026-08-01T00:00:00.500Z', '2026-08-01T01:00:00Z'),
      ],
      'EUR',
    )

    expect(index.rates.get('EUR>USD')?.rate).toBe(1.2)

    const tied = buildFxIndex(
      [
        rate('EUR', 'USD', 1.15, '2026-08-01T00:00:00Z', '2026-08-01T08:00:00Z'),
        rate('EUR', 'USD', 1.18, '2026-08-01T00:00:00.000Z', '2026-08-01T11:00:00Z'),
      ],
      'EUR',
    )

    expect(tied.rates.get('EUR>USD')?.rate).toBe(1.18)
    expect(tied.rates.get('EUR>USD')?.checkedAt).toBe('2026-08-01T11:00:00Z')
  })

  it('triangulates across all four leg direction combinations and quote-only bridges', () => {
    // 1 EUR = 1.25 USD, 1 EUR = 5 RON  =>  1 USD = 4 RON
    const directDirect = buildFxIndex([rate('USD', 'EUR', 0.8), rate('EUR', 'RON', 5)], 'GBP')
    expect(resolveConversion('USD', 'RON', directDirect)?.factor).toBeCloseTo(4, 10)
    expect(resolveConversion('USD', 'RON', directDirect)?.via).toBe('EUR')

    const inverseDirect = buildFxIndex([rate('EUR', 'USD', 1.25), rate('EUR', 'RON', 5)], 'GBP')
    expect(resolveConversion('USD', 'RON', inverseDirect)?.factor).toBeCloseTo(4, 10)
    expect(resolveConversion('USD', 'RON', inverseDirect)).toMatchObject({
      kind: 'cross',
      via: 'EUR',
    })

    const directInverse = buildFxIndex([rate('USD', 'EUR', 0.8), rate('RON', 'EUR', 0.2)], 'GBP')
    expect(resolveConversion('USD', 'RON', directInverse)?.factor).toBeCloseTo(4, 10)
    expect(resolveConversion('USD', 'RON', directInverse)?.via).toBe('EUR')

    const inverseInverse = buildFxIndex([rate('EUR', 'USD', 1.25), rate('RON', 'EUR', 0.2)], 'GBP')
    expect(resolveConversion('USD', 'RON', inverseInverse)?.factor).toBeCloseTo(4, 10)
  })

  it('prefers the fresher checkedAt when both direct and inverse legs or multiple bridges exist', () => {
    const directVsInverse = buildFxIndex(
      [rate('EUR', 'USD', 1.1, STALE, STALE), rate('USD', 'EUR', 0.8, FRESH, FRESH)],
      'EUR',
    )
    const conv = resolveConversion('EUR', 'USD', directVsInverse)
    expect(conv?.kind).toBe('inverse')
    expect(conv?.factor).toBeCloseTo(1.25, 10)
    expect(conv?.checkedAt).toBe(FRESH)

    const multiBridge = buildFxIndex(
      [
        rate('EUR', 'USD', 1.1, STALE, STALE),
        rate('EUR', 'RON', 4.9, STALE, STALE),
        rate('GBP', 'USD', 1.25, FRESH, FRESH),
        rate('GBP', 'RON', 5.0, FRESH, FRESH),
      ],
      'EUR',
    )
    const crossed = resolveConversion('USD', 'RON', multiBridge)
    expect(crossed?.via).toBe('GBP')
    expect(crossed?.factor).toBeCloseTo(4, 10)
    expect(crossed?.checkedAt).toBe(FRESH)
  })
})

describe('oldestOf', () => {
  it('ignores unparseable timestamps instead of letting NaN overwrite a valid instant', () => {
    expect(oldestOf(['2026-08-04T09:00:00Z', 'not-a-date'])).toBe('2026-08-04T09:00:00Z')
    expect(oldestOf(['not-a-date', '2026-08-04T09:00:00Z'])).toBe('2026-08-04T09:00:00Z')
    expect(oldestOf(['not-a-date', null, ''])).toBeNull()
  })
})

describe('computeNetWorth defensive guards', () => {
  it('ignores stored prices for manual holdings even when a leftover symbol is present', () => {
    const stalePrice: NetWorthPrice = {
      symbol: 'AAPL',
      price: 200,
      currency: 'USD',
      fetchedAt: STALE,
      checkedAt: STALE,
      source: 'yahoo',
    }
    const result = computeNetWorth(
      netWorthInput({
        holdings: [
          holding({
            id: 1,
            valuation: 'manual',
            symbol: 'AAPL',
            manualValue: { amount: 5000, currency: 'EUR', asOf: FRESH },
          }),
        ],
        prices: [stalePrice],
      }),
    )

    const [row] = result.holdings
    expect(row?.value).toBe(5000)
    expect(row?.issues).toEqual([])
    expect(row?.stale).toBe(false)
    expect(row?.unitPrice).toBeNull()
    expect(row?.priceSource).toBeNull()
    expect(row?.pricedAt).toBeNull()
    expect(row?.priceCheckedAt).toBeNull()
  })

  it('preserves historical price evidence for delisted price-feed holdings without stale-price', () => {
    const result = computeNetWorth(
      netWorthInput({
        holdings: [holding({ id: 2, symbol: 'XLM.L', lifecycle: 'delisted' })],
        prices: [
          {
            symbol: 'XLM.L',
            price: 0.0769,
            currency: 'EUR',
            fetchedAt: STALE,
            checkedAt: STALE,
            source: 'yahoo',
          },
        ],
      }),
    )

    const [row] = result.holdings
    expect(row?.value).toBeNull()
    expect(row?.issues).toEqual(['delisted-unvalued'])
    expect(row?.stale).toBe(false)
    expect(row?.unitPrice).toBe(0.0769)
    expect(row?.priceSource).toBe('yahoo')
    expect(row?.pricedAt).toBe(STALE)
    expect(row?.priceCheckedAt).toBe(STALE)
  })

  it('treats non-positive or non-finite prices as missing-price without corrupting net worth', () => {
    for (const badPrice of [0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
      const result = computeNetWorth(
        netWorthInput({
          holdings: [holding({ id: 3, symbol: 'BAD' })],
          prices: [
            {
              symbol: 'BAD',
              price: badPrice,
              currency: 'EUR',
              fetchedAt: FRESH,
              checkedAt: FRESH,
              source: 'yahoo',
            },
          ],
        }),
      )

      const [row] = result.holdings
      expect(row?.value).toBeNull()
      expect(row?.unitPrice).toBeNull()
      expect(row?.priceSource).toBeNull()
      expect(row?.pricedAt).toBeNull()
      expect(row?.priceCheckedAt).toBeNull()
      expect(row?.issues).toEqual(['missing-price'])
      expect(result.netWorth).toBe(0)
    }
  })
})
