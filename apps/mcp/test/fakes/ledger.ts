import type { CallToolResult } from '@modelcontextprotocol/server'
import { MARKET_LATEST_PATH } from '@portfolio/shared'
import { type Answer, type Call, type FakeCms, page, type Reply } from './cms'
import { called, jsonOf, toolsAnswering } from './server'

const NOW = '2026-08-07T12:15:03.000Z'

const LAST_US_CLOSE = '2026-08-06T20:00:00.000Z'

const LAST_REFRESH = '2026-08-07T12:00:00.000Z'

const MINUTE_MS = 60_000

const AMSTERDAM_ROWS = 20

const settings = {
  baseCurrency: 'EUR',
  priceStaleAfterMinutes: 120,
  fxStaleAfterHours: 36,
  manualValueStaleAfterDays: 180,
}

const priceFeed = (id: number, name: string, symbol: string) => ({
  id,
  name,
  account: 2,
  kind: 'stock',
  valuation: 'price-feed',
  symbol,
  quantity: 10,
  unitMultiplier: 1,
  closedAt: null,
})

const apple = priceFeed(1, 'Apple Inc.', 'AAPL')

const asml = priceFeed(2, 'ASML', 'ASML.AS')

const cash = {
  id: 3,
  name: 'Current account',
  account: 2,
  kind: 'cash',
  valuation: 'manual',
  quantity: 1,
  manualValue: { amount: 5000, currency: 'RON', asOf: NOW },
  closedAt: null,
}

const appleRow = {
  id: 500,
  symbol: 'AAPL',
  price: 312.41,
  currency: 'USD',
  source: 'yahoo',
  fetchedAt: LAST_US_CLOSE,
  checkedAt: LAST_REFRESH,
}

const amsterdamRow = (index: number) => {
  const at = new Date(Date.parse(NOW) - (AMSTERDAM_ROWS - index) * MINUTE_MS).toISOString()

  return {
    id: index + 1,
    symbol: 'ASML.AS',
    price: 800,
    currency: 'EUR',
    source: 'yahoo',
    fetchedAt: at,
    checkedAt: at,
  }
}

const amsterdamRows = Array.from({ length: AMSTERDAM_ROWS }, (_, index) => amsterdamRow(index))

const fxRow = (id: number, base: string, quote: string, rate: number, fetchedAt: string) => ({
  id,
  base,
  quote,
  rate,
  fetchedAt,
  checkedAt: fetchedAt,
})

const usdRow = fxRow(90, 'EUR', 'USD', 1.153, NOW)

const ronRow = fxRow(91, 'EUR', 'RON', 5, LAST_US_CLOSE)

const ronOnUsdRow = fxRow(92, 'USD', 'RON', 4.34, NOW)

const newestPer = (
  rows: readonly Record<string, unknown>[],
  keyOf: (row: Record<string, unknown>) => string,
): Record<string, unknown>[] => {
  const newest = new Map<string, Record<string, unknown>>()

  for (const row of rows) {
    const known = newest.get(keyOf(row))

    if (known === undefined || String(known['fetchedAt']) < String(row['fetchedAt'])) {
      newest.set(keyOf(row), row)
    }
  }

  return [...newest.values()]
}

// The CMS endpoint as a member sees it: without `symbols`, every symbol the member holds.
const marketOf = (
  holdings: readonly Record<string, unknown>[],
  prices: readonly Record<string, unknown>[],
  fxRates: readonly Record<string, unknown>[],
  call: Call,
): Reply => {
  const asked = call.search.get('symbols')
  const wanted = new Set(
    asked === null
      ? holdings.map((holding) => String(holding['symbol']))
      : asked.split(',').filter((symbol) => symbol !== ''),
  )

  return {
    body: {
      prices: newestPer(
        prices.filter((row) => wanted.has(String(row['symbol']))),
        (row) => String(row['symbol']),
      ),
      fxRates: newestPer(fxRates, (row) => `${row['base']}/${row['quote']}`),
    },
  }
}

interface Ledger {
  readonly holdings: readonly Record<string, unknown>[]
  readonly prices: readonly Record<string, unknown>[]
  readonly fxRates: readonly Record<string, unknown>[]
}

const ledger =
  ({ holdings, prices, fxRates }: Ledger): Answer =>
  (call: Call): Reply => {
    if (call.path === '/api/user-settings/mine') {
      return { body: settings }
    }

    if (call.path === '/api/holdings') {
      return page(holdings)
    }

    if (call.path === MARKET_LATEST_PATH) {
      return marketOf(holdings, prices, fxRates, call)
    }

    return page([])
  }

const outOfHours: Ledger = {
  holdings: [apple, asml],
  prices: [appleRow, ...amsterdamRows],
  fxRates: [usdRow],
}

type Summary = Record<string, unknown>

interface Basis {
  readonly kind: string
  readonly via: string | null
  readonly checkedAt: string | null
}

interface Row {
  readonly id: number
  readonly value: number | null
  readonly nativeValue: number | null
  readonly nativeCurrency: string | null
  readonly unitPrice: number | null
  readonly pricedAt: string | null
  readonly priceCheckedAt: string | null
  readonly priceSource: string | null
  readonly fxRate: number | null
  readonly fxBasis: Basis | null
  readonly issues: readonly string[]
}

interface Holdings {
  readonly rows: readonly Row[]
  readonly lookupNote: string | null
}

const holdingsOf = async (answer: Answer): Promise<Holdings> => {
  const { tools } = toolsAnswering(answer)

  return jsonOf(await called(tools, 'list_holdings')) as Holdings
}

const rowsOf = async (answer: Answer): Promise<readonly Row[]> => (await holdingsOf(answer)).rows

const summaryOf = async (answer: Answer): Promise<{ cms: FakeCms; summary: Summary }> => {
  const { cms, tools } = toolsAnswering(answer)

  return { cms, summary: jsonOf(await called(tools, 'portfolio_summary')) as Summary }
}

const summaryResultOf = (answer: Answer): Promise<CallToolResult> =>
  called(toolsAnswering(answer).tools, 'portfolio_summary')

const requestsTo = (cms: FakeCms, path: string): readonly Call[] =>
  cms.calls.filter((call) => call.path === path)

export type { Holdings, Ledger, Row, Summary }
export {
  AMSTERDAM_ROWS,
  amsterdamRow,
  amsterdamRows,
  apple,
  appleRow,
  asml,
  cash,
  fxRow,
  holdingsOf,
  LAST_REFRESH,
  LAST_US_CLOSE,
  ledger,
  NOW,
  outOfHours,
  requestsTo,
  ronOnUsdRow,
  ronRow,
  rowsOf,
  summaryOf,
  summaryResultOf,
  usdRow,
}
