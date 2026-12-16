import { computeNetWorth } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { symbolsToPrice, unionSymbols } from '../src/mapping'
import { holdingDoc } from './fakes/cms'
import { fx, holding, input, price } from './fakes/networth'

const STALE_QUOTE = '2025-05-13T00:00:00.000Z'

describe('a delisted price-feed holding', () => {
  const delisted = () =>
    computeNetWorth(
      input({
        holdings: [
          holding({ id: 1, symbol: 'XLM.L', quantity: 29_743, lifecycle: 'delisted' }),
          holding({ id: 2, symbol: 'AAPL', quantity: 10 }),
        ],
        prices: [price('XLM.L', 0.0769, 'EUR', STALE_QUOTE), price('AAPL', 300, 'USD')],
        fxRates: [fx('USD', 1.25)],
      }),
    )

  it('keeps its last quote out of the total', () => {
    const result = delisted()

    expect(result.holdings[0]?.value).toBeNull()
    expect(result.holdings[0]?.nativeValue).toBeNull()
    expect(result.netWorth).toBe(2400)
  })

  it('says delisted-unvalued rather than missing-price or stale-price', () => {
    const result = delisted()

    expect(result.holdings[0]?.issues).toEqual(['delisted-unvalued'])
    expect(result.holdings[0]?.stale).toBe(false)
    expect(result.staleCount).toBe(0)
  })

  it('counts as unvaluable and names itself in the summary issues', () => {
    const result = delisted()

    expect(result.unvaluedCount).toBe(1)
    expect(result.valuedCount).toBe(1)
    expect(result.issues).toContain('delisted-unvalued')
  })

  it('still shows the quote it used to be valued from, as evidence', () => {
    const result = delisted()

    expect(result.holdings[0]?.unitPrice).toBe(0.0769)
    expect(result.holdings[0]?.pricedAt).toBe(STALE_QUOTE)
  })
})

describe('a suspended holding', () => {
  it('is still valued from its last quote, and flagged', () => {
    const result = computeNetWorth(
      input({
        holdings: [holding({ id: 1, symbol: 'AAPL', quantity: 10, lifecycle: 'suspended' })],
        prices: [price('AAPL', 300, 'USD')],
        fxRates: [fx('USD', 1.25)],
      }),
    )

    expect(result.holdings[0]?.value).toBe(2400)
    expect(result.netWorth).toBe(2400)
    expect(result.holdings[0]?.issues).toEqual(['suspended'])
    expect(result.unvaluedCount).toBe(0)
  })

  it('leaves stale-price behaviour exactly as it was', () => {
    const result = computeNetWorth(
      input({
        holdings: [holding({ id: 1, symbol: 'AAPL', quantity: 10, lifecycle: 'suspended' })],
        prices: [price('AAPL', 300, 'USD', '2026-07-30T00:00:00.000Z', '2026-07-30T00:00:00.000Z')],
        fxRates: [fx('USD', 1.25)],
      }),
    )

    expect(result.holdings[0]?.issues).toEqual(['suspended', 'stale-price'])
    expect(result.holdings[0]?.stale).toBe(true)
    expect(result.holdings[0]?.value).toBe(2400)
  })
})

describe('a delisted holding switched to manual', () => {
  it('is valued by its manual amount and carries no unvalued issue', () => {
    const result = computeNetWorth(
      input({
        holdings: [
          holding({
            id: 1,
            valuation: 'manual',
            symbol: null,
            quantity: 29_743,
            lifecycle: 'delisted',
            manualValue: { amount: 0, currency: 'EUR', asOf: '2026-08-01T00:00:00.000Z' },
          }),
        ],
      }),
    )

    expect(result.holdings[0]?.value).toBe(0)
    expect(result.netWorth).toBe(0)
    expect(result.holdings[0]?.issues).toEqual([])
    expect(result.valuedCount).toBe(1)
    expect(result.unvaluedCount).toBe(0)
  })
})

describe('the refresh symbol set', () => {
  it('stops fetching a symbol every holding of it is delisted', () => {
    expect(
      symbolsToPrice([
        holdingDoc({ id: 1, symbol: 'XLM.L', lifecycle: 'delisted' }),
        holdingDoc({ id: 2, symbol: 'AAPL' }),
      ]),
    ).toEqual(['AAPL'])
  })

  it('keeps fetching a symbol another holding still has active', () => {
    expect(
      symbolsToPrice([
        holdingDoc({ id: 1, symbol: 'XLM.L', lifecycle: 'delisted' }),
        holdingDoc({ id: 2, symbol: 'XLM.L' }),
      ]),
    ).toEqual(['XLM.L'])
  })

  it('keeps fetching a symbol active in another tenant, whose union it joins', () => {
    const delistedTenant = symbolsToPrice([
      holdingDoc({ id: 1, symbol: 'XLM.L', lifecycle: 'delisted' }),
    ])
    const activeTenant = symbolsToPrice([holdingDoc({ id: 2, symbol: 'XLM.L' })])

    expect(delistedTenant).toEqual([])
    expect(unionSymbols(delistedTenant, activeTenant)).toEqual(['XLM.L'])
  })

  it('keeps refreshing a suspended symbol, because a suspension can lift', () => {
    expect(
      symbolsToPrice([holdingDoc({ id: 1, symbol: 'VOD.L', lifecycle: 'suspended' })]),
    ).toEqual(['VOD.L'])
  })
})
