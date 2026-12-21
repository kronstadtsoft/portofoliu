import { describe, expect, it } from 'vitest'
import type { CmsClient } from '../src/cms'
import type { PriceDoc } from '../src/cmsTypes'
import { settleLatestMarket } from '../src/lookup'
import { fakeCms } from './fakes/cms'

const SYMBOLS = Array.from({ length: 60 }, (_, index) => `S${String(index + 1).padStart(3, '0')}`)

const stored = (symbol: string, price: number): PriceDoc => ({
  id: 1,
  symbol,
  price,
  currency: 'USD',
  source: 'yahoo',
  fetchedAt: '2026-08-01T00:30:00.000Z',
  checkedAt: '2026-08-01T01:00:00.000Z',
})

describe('settleLatestMarket', () => {
  it('reads every symbol in one call and keeps the stored rates beside the prices', async () => {
    const asked: (readonly string[])[] = []
    const cms: CmsClient = {
      ...fakeCms().client,
      latestMarket: (symbols) => {
        asked.push(symbols)

        return Promise.resolve({
          prices: new Map(symbols.map((symbol) => [symbol, stored(symbol, 1)])),
          fxRates: [],
          malformedSymbols: new Set<string>(),
          malformedFxCount: 0,
        })
      },
    }
    const errors: string[] = []
    const latest = await settleLatestMarket(cms, SYMBOLS, errors)

    expect(asked).toEqual([SYMBOLS])
    expect(latest?.prices.size).toBe(SYMBOLS.length)
    expect(errors).toEqual([])
  })

  it('reports a failed read as unknown, never as nothing stored', async () => {
    const cms: CmsClient = {
      ...fakeCms().client,
      latestMarket: () => Promise.reject(new Error('the CMS answered 500')),
    }
    const errors: string[] = []
    const latest = await settleLatestMarket(cms, SYMBOLS, errors)

    expect(latest).toBeNull()
    expect(errors).toEqual(['stored market lookup: the CMS answered 500'])
  })
})
