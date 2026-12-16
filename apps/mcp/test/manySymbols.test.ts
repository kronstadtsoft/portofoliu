import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  apple,
  appleRow,
  followUps,
  ledger,
  NOW,
  requestsTo,
  summaryOf,
  usdRow,
} from './fakes/ledger'

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterAll(() => {
  vi.useRealTimers()
})

const SYMBOLS = Array.from({ length: 120 }, (_, index) => `S${String(index + 1).padStart(3, '0')}`)

const holdings = SYMBOLS.map((symbol, index) => ({
  ...apple,
  id: index + 1,
  name: symbol,
  symbol,
}))

const prices = SYMBOLS.map((symbol, index) => ({
  ...appleRow,
  id: 500 + index,
  symbol,
  price: 1.153,
}))

describe('a member who holds more symbols than one D1 statement can bind', () => {
  it('values all 120 holdings from price reads of 25, 25, 25, 25 and 20 symbols', async () => {
    const { cms, summary } = await summaryOf(ledger({ holdings, prices, fxRates: [usdRow] }))

    expect(summary['valuedCount']).toBe(120)
    expect(summary['unvaluedCount']).toBe(0)
    expect(summary['netWorth']).toBe(1200)
    expect(
      requestsTo(cms, '/api/prices').map(
        (call) => call.search.get('where[symbol][in]')?.split(',').length,
      ),
    ).toEqual([25, 25, 25, 25, 20])
  })

  it('looks up alone the one symbol that newer rows crowd off a batch page', async () => {
    // A 25-symbol batch fetches limit = 250 rows: 226 newer rows for S051 + 24 other symbols = 250,
    // leaving only the older S060 row past the page boundary.
    const crowding = Array.from({ length: 226 }, (_, index) => ({
      ...appleRow,
      id: 2000 + index,
      symbol: 'S051',
      price: 1.153,
      fetchedAt: new Date(Date.parse(NOW) - index * 60_000).toISOString(),
    }))
    const quiet = prices.map((row) =>
      row.symbol === 'S060' ? { ...row, fetchedAt: '2026-08-05T20:00:00.000Z' } : row,
    )
    const { cms, summary } = await summaryOf(
      ledger({ holdings, prices: [...quiet, ...crowding], fxRates: [usdRow] }),
    )

    expect(summary['valuedCount']).toBe(120)
    expect(summary['netWorth']).toBe(1200)
    expect(
      followUps(cms, '/api/prices', 'symbol').map((call) =>
        call.search.get('where[symbol][equals]'),
      ),
    ).toEqual(['S060'])
  })
})
