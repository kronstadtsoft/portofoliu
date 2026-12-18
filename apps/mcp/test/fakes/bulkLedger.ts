import { MARKET_LATEST_PATH } from '@portfolio/shared'
import { type Answer, type Call, page, type Reply } from './cms'

const AT = '2026-08-07T08:00:00.000Z'

const SETTINGS = {
  baseCurrency: 'EUR',
  priceStaleAfterMinutes: 120,
  fxStaleAfterHours: 36,
  manualValueStaleAfterDays: 180,
}

const KINDS = ['stock', 'etf', 'cash', 'bond', 'crypto', 'real-estate', 'other'] as const

const isFeed = (id: number): boolean => id % 2 === 0

/** A ledger the size a member can reach: half priced from a feed in USD, half valued by hand. */
const bulkHolding = (id: number): Record<string, unknown> => ({
  id,
  name: `Position ${String(id).padStart(3, '0')} ${isFeed(id) ? 'Equity Fund' : 'Savings'}`,
  account: 1 + (id % 4),
  kind: KINDS[id % KINDS.length],
  valuation: isFeed(id) ? 'price-feed' : 'manual',
  lifecycle: 'active',
  symbol: isFeed(id) ? `SYM${id}` : null,
  quantity: 10 + id,
  costBasis: { amount: 1000 + id, currency: 'EUR' },
  manualValue: isFeed(id) ? null : { amount: 2500 + id, currency: 'EUR', asOf: AT },
  closedAt: null,
  notes: null,
})

const priceOf = (symbol: string) => ({
  symbol,
  price: 101.37,
  currency: 'USD',
  fetchedAt: AT,
  checkedAt: AT,
  source: 'yahoo',
})

const holdingsPage = (rows: readonly Record<string, unknown>[], call: Call): Reply => {
  const query = call.search.get('where[or][0][name][like]')?.toLowerCase() ?? null
  const kind = call.search.get('where[kind][equals]')
  const filtered = rows.filter(
    (row) =>
      (kind === null || row['kind'] === kind) &&
      (query === null ||
        String(row['name']).toLowerCase().includes(query) ||
        String(row['symbol'] ?? '')
          .toLowerCase()
          .includes(query)),
  )
  const limit = Number(call.search.get('limit') ?? filtered.length)
  const at = (Number(call.search.get('page') ?? '1') - 1) * limit

  return page(filtered.slice(at, at + limit), filtered.length)
}

const bulkLedger = (count: number): Answer => {
  const rows = Array.from({ length: count }, (_, index) => bulkHolding(index + 1))

  return (call: Call): Reply => {
    if (call.path === '/api/user-settings/mine') {
      return { body: SETTINGS }
    }

    if (call.path === '/api/holdings') {
      return holdingsPage(rows, call)
    }

    if (call.path === MARKET_LATEST_PATH) {
      const asked = call.search.get('symbols')
      const symbols =
        asked === null
          ? rows.flatMap((row) => (row['symbol'] === null ? [] : [String(row['symbol'])]))
          : asked.split(',').filter(Boolean)

      return {
        body: {
          prices: symbols.map(priceOf),
          fxRates: [
            {
              base: 'EUR',
              quote: 'USD',
              rate: 1.090_000_000_000_000_1,
              fetchedAt: AT,
              checkedAt: AT,
            },
          ],
        },
      }
    }

    return page([])
  }
}

export { bulkLedger }
