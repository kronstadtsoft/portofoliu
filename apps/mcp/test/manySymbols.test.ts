import { MARKET_LATEST_PATH } from '@portfolio/shared'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { apple, appleRow, ledger, NOW, requestsTo, summaryOf, usdRow } from './fakes/ledger'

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

describe('a member who holds many symbols', () => {
  it('values all 120 holdings from one market read', async () => {
    const { cms, summary } = await summaryOf(ledger({ holdings, prices, fxRates: [usdRow] }))

    expect(summary['valuedCount']).toBe(120)
    expect(summary['unvaluedCount']).toBe(0)
    expect(summary['netWorth']).toBe(1200)
    expect(requestsTo(cms, MARKET_LATEST_PATH)).toHaveLength(1)
  })

  it('values a symbol whose last row is older than hundreds of rows for another', async () => {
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
    const { summary } = await summaryOf(
      ledger({ holdings, prices: [...quiet, ...crowding], fxRates: [usdRow] }),
    )

    expect(summary['valuedCount']).toBe(120)
    expect(summary['netWorth']).toBe(1200)
  })
})
