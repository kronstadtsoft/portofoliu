import { describe, expect, it } from 'vitest'
import type { CmsReader } from '../app/lib/cms-read.server'
import { computePortfolio } from '../app/lib/portfolio.server'

const NOW = new Date().toISOString()

const PAYLOAD_DEFAULT_LIMIT = 10

const holdings = Array.from({ length: 450 }, (_, index) => ({
  id: index + 1,
  name: `Holding ${String(index + 1).padStart(3, '0')}`,
  account: (index % 3) + 1,
  kind: 'cash',
  valuation: 'manual',
  quantity: 1,
  manualValue: { amount: 10, currency: 'EUR', asOf: NOW },
  closedAt: null,
}))

const paginated = (rows: readonly unknown[], search: URLSearchParams): unknown => {
  const limit = Number(search.get('limit') ?? PAYLOAD_DEFAULT_LIMIT)
  const start = (Number(search.get('page') ?? 1) - 1) * limit
  return {
    docs: rows.slice(start, start + limit),
    totalDocs: rows.length,
    hasNextPage: start + limit < rows.length,
  }
}

const answer = (path: string): unknown => {
  const url = new URL(path, 'http://cms.test')
  if (url.pathname === '/api/user-settings/mine') {
    return { baseCurrency: 'EUR' }
  }
  if (url.pathname === '/api/holdings') {
    return paginated(holdings, url.searchParams)
  }
  return { docs: [], totalDocs: 0, hasNextPage: false }
}

const cms: CmsReader = {
  token: 'test',
  fetch: () => Promise.reject(new Error('no writes in this test')),
  read: (path) => Promise.resolve(answer(path)),
  readMaybe: (path) => Promise.resolve(answer(path)),
}

describe('computePortfolio', () => {
  it('values every holding when there are more than one page of them', async () => {
    const portfolio = await computePortfolio(cms)

    expect(portfolio.holdings).toHaveLength(450)
    expect(portfolio.holdings.at(-1)?.name).toBe('Holding 450')
    expect(portfolio.breakdown.valuedCount).toBe(450)
    expect(portfolio.breakdown.netWorth).toBe(4500)
  })
})
