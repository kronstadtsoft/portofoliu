import { describe, expect, it } from 'vitest'
import type { CmsClient } from '../src/cms'
import type { PriceDoc } from '../src/cmsTypes'
import { settleLatestPrices } from '../src/lookup'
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

describe('settleLatestPrices', () => {
  it('keeps the batch that answered and looks up one by one only the batch that failed', async () => {
    const singles: string[] = []
    const cms: CmsClient = {
      ...fakeCms().client,
      listLatestPrices: (symbols) =>
        symbols.includes('S051')
          ? Promise.reject(new Error('the CMS answered 500'))
          : Promise.resolve(new Map(symbols.map((symbol) => [symbol, stored(symbol, 1)]))),
      getLatestPrice: (symbol) => {
        singles.push(symbol)

        return Promise.resolve(stored(symbol, 2))
      },
    }
    const errors: string[] = []
    const latest = await settleLatestPrices(cms, SYMBOLS, errors)

    expect(singles).toEqual([
      'S051',
      'S052',
      'S053',
      'S054',
      'S055',
      'S056',
      'S057',
      'S058',
      'S059',
      'S060',
    ])
    expect(['S001', 'S050', 'S051', 'S060'].map((symbol) => latest.get(symbol)?.price)).toEqual([
      1, 1, 2, 2,
    ])
    expect(errors).toEqual(['latest price lookup: the CMS answered 500'])
  })
})
