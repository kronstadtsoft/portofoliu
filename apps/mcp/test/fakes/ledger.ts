import type { CallToolResult } from '@modelcontextprotocol/server'
import { type Answer, type Call, type FakeCms, page, type Reply } from './cms'
import { called, jsonOf, toolsAnswering } from './server'

const NOW = '2026-08-07T12:15:03.000Z'

const LAST_US_CLOSE = '2026-08-06T20:00:00.000Z'

const LAST_REFRESH = '2026-08-07T12:00:00.000Z'

const LATEST_PAGE_FACTOR = 10

const MINUTE_MS = 60_000

const AMSTERDAM_ROWS = 20

const RATE_LIMITED = 429

const SERVER_ERROR = 500

const D1_IN_VALUES = 98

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

const crowdingUsdRows = (quotes: number): Record<string, unknown>[] =>
  Array.from({ length: quotes * LATEST_PAGE_FACTOR + 1 }, (_, index) => ({
    ...usdRow,
    id: 1000 + index,
    fetchedAt: new Date(Date.parse(NOW) - index * MINUTE_MS).toISOString(),
  }))

const newest = (rows: readonly Record<string, unknown>[]): Record<string, unknown>[] =>
  [...rows].sort((left, right) =>
    String(right['fetchedAt']).localeCompare(String(left['fetchedAt'])),
  )

const matching = (
  rows: readonly Record<string, unknown>[],
  call: Call,
  field: string,
): Record<string, unknown>[] => {
  const one = call.search.get(`where[${field}][equals]`)
  const many = call.search.get(`where[${field}][in]`)
  const wanted = one === null ? (many?.split(',') ?? null) : [one]

  return wanted === null ? [...rows] : rows.filter((row) => wanted.includes(String(row[field])))
}

const pageOf = (rows: readonly Record<string, unknown>[], call: Call, field: string): Reply => {
  if ((call.search.get(`where[${field}][in]`)?.split(',').length ?? 0) > D1_IN_VALUES) {
    return { status: SERVER_ERROR, body: { errors: [{ message: 'too many SQL variables' }] } }
  }

  const found = newest(matching(rows, call, field))
  const limit = Number(call.search.get('limit') ?? found.length)

  return page(found.slice(0, limit), found.length)
}

interface Ledger {
  readonly holdings: readonly Record<string, unknown>[]
  readonly prices: readonly Record<string, unknown>[]
  readonly fxRates: readonly Record<string, unknown>[]
  readonly refusePriceFollowUp?: boolean
  readonly refuseFxFollowUp?: boolean
}

const tooManyRequests: Reply = {
  status: RATE_LIMITED,
  body: { errors: [{ message: 'too many requests' }] },
}

const ledger =
  ({
    holdings,
    prices,
    fxRates,
    refusePriceFollowUp = false,
    refuseFxFollowUp = false,
  }: Ledger): Answer =>
  (call: Call): Reply => {
    if (call.path === '/api/user-settings/mine') {
      return { body: settings }
    }

    if (call.path === '/api/holdings') {
      return page(holdings)
    }

    if (call.path === '/api/prices') {
      return refusePriceFollowUp && call.search.has('where[symbol][equals]')
        ? tooManyRequests
        : pageOf(prices, call, 'symbol')
    }

    if (call.path === '/api/fx-rates') {
      return refuseFxFollowUp && call.search.has('where[quote][equals]')
        ? tooManyRequests
        : pageOf(matching(fxRates, call, 'base'), call, 'quote')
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

const followUps = (cms: FakeCms, path: string, field: string): readonly Call[] =>
  requestsTo(cms, path).filter((call) => call.search.has(`where[${field}][equals]`))

export type { Holdings, Ledger, Row, Summary }
export {
  AMSTERDAM_ROWS,
  amsterdamRow,
  amsterdamRows,
  apple,
  appleRow,
  asml,
  cash,
  crowdingUsdRows,
  followUps,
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
