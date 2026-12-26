import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { ledger, NOW, rowsOf, usdRow } from './fakes/ledger'

const SPLIT_AT = '2026-06-10T13:30:00.000Z'

const BEFORE_SPLIT = '2026-01-02T09:00:00.000Z'

const AFTER_SPLIT = '2026-06-11T09:00:00.000Z'

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterAll(() => {
  vi.useRealTimers()
})

const nvda = (over: Record<string, unknown> = {}) => ({
  id: 7,
  name: 'Nvidia',
  account: 2,
  kind: 'stock',
  valuation: 'price-feed',
  lifecycle: 'active',
  symbol: 'NVDA',
  quantity: 5,
  unitMultiplier: 1,
  closedAt: null,
  createdAt: BEFORE_SPLIT,
  splitDecisions: {},
  splitRatios: {},
  ...over,
})

const nvdaPrice = (splitRatio = 10) => ({
  id: 501,
  symbol: 'NVDA',
  price: 120,
  currency: 'USD',
  source: 'yahoo',
  fetchedAt: NOW,
  checkedAt: NOW,
  splitAt: SPLIT_AT,
  splitRatio,
})

describe('list_holdings surfaces pending stock splits read-only', () => {
  it('attaches pendingSplit when a price-feed holding predates an unaddressed split', async () => {
    const [row] = (await rowsOf(
      ledger({ holdings: [nvda()], prices: [nvdaPrice(10)], fxRates: [usdRow] }),
    )) as unknown as Record<string, unknown>[]

    expect(row?.['pendingSplit']).toEqual({
      at: SPLIT_AT,
      ratio: 10,
      adjustedQuantity: 50,
    })
    expect('createdAt' in (row ?? {})).toBe(false)
    expect('splitDecisions' in (row ?? {})).toBe(false)
  })

  it('claims no gain while the quantity still counts shares from before the split', async () => {
    const costBasis = { amount: 500, currency: 'USD' }
    const gainOf = async (over: Record<string, unknown>) => {
      const [row] = (await rowsOf(
        ledger({
          holdings: [nvda({ costBasis, ...over })],
          prices: [nvdaPrice()],
          fxRates: [usdRow],
        }),
      )) as unknown as Record<string, unknown>[]

      return row?.['gain']
    }

    expect(await gainOf({})).toBeUndefined()
    expect(await gainOf({ quantity: 50, splitDecisions: { [SPLIT_AT]: 'applied' } })).toEqual({
      amount: 5500,
      currency: 'USD',
      pct: 1100,
    })
  })

  it('computes adjustedQuantity cleanly for reverse splits too', async () => {
    const [row] = (await rowsOf(
      ledger({ holdings: [nvda({ quantity: 10 })], prices: [nvdaPrice(0.25)], fxRates: [usdRow] }),
    )) as unknown as Record<string, unknown>[]

    expect(row?.['pendingSplit']).toEqual({
      at: SPLIT_AT,
      ratio: 0.25,
      adjustedQuantity: 2.5,
    })
  })

  it('omits pendingSplit once decided, created after the split, closed, delisted, or manual', async () => {
    const holdings = [
      nvda({ id: 1, splitDecisions: { [SPLIT_AT]: 'applied' } }),
      nvda({ id: 2, splitDecisions: { [SPLIT_AT]: 'kept' } }),
      nvda({ id: 3, createdAt: AFTER_SPLIT }),
      nvda({ id: 4, closedAt: AFTER_SPLIT }),
      nvda({ id: 5, lifecycle: 'delisted' }),
      nvda({
        id: 6,
        valuation: 'manual',
        manualValue: { amount: 500, currency: 'EUR', asOf: NOW },
      }),
    ]
    const rows = (await rowsOf(
      ledger({ holdings, prices: [nvdaPrice(10)], fxRates: [usdRow] }),
    )) as unknown as Record<string, unknown>[]

    for (const row of rows) {
      expect(row['pendingSplit'], `holding ${String(row['id'])}`).toBeUndefined()
    }
  })
})
