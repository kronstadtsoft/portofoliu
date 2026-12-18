import { MARKET_LATEST_PATH } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import type { CmsReader } from '../app/lib/cms-read.server'
import { computePortfolio } from '../app/lib/portfolio.server'

const NOW = new Date().toISOString()

const manual = (id: number, currency: string) => ({
  id,
  name: `${currency} cash`,
  kind: 'cash',
  valuation: 'manual',
  quantity: 1,
  manualValue: { amount: 100, currency, asOf: NOW },
  closedAt: null,
})

const holdings = [
  manual(1, 'EUR'),
  manual(2, 'USD'),
  manual(3, 'RON'),
  {
    id: 4,
    name: 'Apple',
    kind: 'stock',
    valuation: 'price-feed',
    symbol: 'AAPL',
    quantity: 2,
    closedAt: null,
  },
]

const rate = (base: string, quote: string, value: number) => ({
  id: 1,
  base,
  quote,
  rate: value,
  fetchedAt: NOW,
  checkedAt: NOW,
})

// Every rate the run stored while the account's base was EUR, and none against RON.
const market = {
  prices: [
    {
      id: 9,
      symbol: 'AAPL',
      price: 200,
      currency: 'USD',
      source: 'yahoo',
      fetchedAt: NOW,
      checkedAt: NOW,
    },
  ],
  fxRates: [rate('EUR', 'RON', 5), rate('EUR', 'USD', 1.25)],
}

const readerFor = (baseCurrency: string): { cms: CmsReader; reads: string[] } => {
  const reads: string[] = []
  const answer = (path: string): unknown => {
    reads.push(path)
    const url = new URL(path, 'http://cms.test')
    if (url.pathname === '/api/user-settings/mine') {
      return { baseCurrency }
    }
    if (url.pathname === '/api/holdings') {
      return { docs: holdings, totalDocs: holdings.length, hasNextPage: false }
    }
    if (url.pathname === MARKET_LATEST_PATH) {
      return market
    }
    return { docs: [], totalDocs: 0, hasNextPage: false }
  }
  return {
    reads,
    cms: {
      fetch: () => Promise.reject(new Error('no writes in this test')),
      read: (path) => Promise.resolve(answer(path)),
      readMaybe: (path) => Promise.resolve(answer(path)),
    },
  }
}

describe('the market a portfolio is valued from', () => {
  it('values every holding right after a base change, through inverse and cross rates', async () => {
    const { cms } = readerFor('RON')
    const { breakdown } = await computePortfolio(cms)

    expect(breakdown.unvaluedCount).toBe(0)
    expect(breakdown.valuedCount).toBe(4)
    expect(breakdown.netWorth).toBe(500 + 400 + 100 + 1600)
  })

  it('reads every stored price and rate in one request beside the ledger reads', async () => {
    const { cms, reads } = readerFor('EUR')
    await computePortfolio(cms)
    const paths = reads.map((path) => new URL(path, 'http://cms.test').pathname)

    expect(paths.filter((path) => path === MARKET_LATEST_PATH)).toHaveLength(1)
    expect(paths.filter((path) => path === '/api/prices' || path === '/api/fx-rates')).toEqual([])
    expect(reads).toHaveLength(5)
  })
})
