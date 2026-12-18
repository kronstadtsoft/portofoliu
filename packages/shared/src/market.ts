import { chunks } from './chunks'
import type { NetWorthFxRate } from './conversion'
import { asFiniteNumber, asNonEmptyString, asRecord } from './json'
import type { NetWorthPrice } from './networth'
import { CURRENCY_CODES, type CurrencyCode } from './types'

const MARKET_LATEST_PATH = '/api/market/latest'

const MARKET_SYMBOLS_PER_REQUEST = 500

type Row = Readonly<Record<string, unknown>>

interface MarketRows {
  readonly prices: readonly Row[]
  readonly fxRates: readonly Row[]
}

interface MarketReadOptions {
  /** The newest row older than this instant instead of the newest. */
  readonly before?: string
  /** False reads prices only; the rates are one fixed query each request would repeat. */
  readonly rates?: boolean
}

/** A split the newest price of a symbol carries: `ratio` shares after it per share before. */
interface StockSplit {
  readonly at: string
  readonly ratio: number
}

interface LatestMarket {
  readonly prices: ReadonlyMap<string, NetWorthPrice>
  readonly fxRates: readonly NetWorthFxRate[]
  readonly splits: ReadonlyMap<string, StockSplit>
}

const rowsOf = (value: unknown): readonly Row[] =>
  Array.isArray(value)
    ? value.flatMap((entry: unknown) => {
        const row = asRecord(entry)
        return row === undefined ? [] : [row]
      })
    : []

const marketQuery = (
  symbols: readonly string[] | null,
  before: string | undefined,
  rates: boolean,
): string => {
  const params = new URLSearchParams(symbols === null ? {} : { symbols: symbols.join(',') })

  if (before !== undefined) {
    params.set('before', before)
  }

  if (!rates) {
    params.set('fx', '0')
  }

  const search = params.toString()

  return search === '' ? MARKET_LATEST_PATH : `${MARKET_LATEST_PATH}?${search}`
}

/**
 * The newest stored price of each symbol and the newest rate of every stored currency pair, read
 * in one request per MARKET_SYMBOLS_PER_REQUEST symbols; only the first asks for the rates.
 * `'mine'` asks for every symbol the member holds or watches.
 */
const readLatestMarket = async (
  read: (path: string) => Promise<unknown>,
  symbols: readonly string[] | 'mine',
  { before, rates = true }: MarketReadOptions = {},
): Promise<MarketRows> => {
  const distinct = symbols === 'mine' ? null : [...new Set(symbols)].sort()
  const batches =
    distinct === null || distinct.length === 0
      ? [distinct]
      : chunks(distinct, MARKET_SYMBOLS_PER_REQUEST)
  const answers = await Promise.all(
    batches.map((batch, index) => read(marketQuery(batch, before, rates && index === 0))),
  )

  return {
    prices: answers.flatMap((answer) => rowsOf(asRecord(answer)?.['prices'])),
    fxRates: rowsOf(asRecord(answers[0])?.['fxRates']),
  }
}

const isoOf = (value: unknown): string | null => {
  const at = Date.parse(asNonEmptyString(value) ?? '')
  return Number.isNaN(at) ? null : new Date(at).toISOString()
}

const currencyOf = (value: unknown): CurrencyCode | null =>
  CURRENCY_CODES.includes(value as CurrencyCode) ? (value as CurrencyCode) : null

const marketPriceOf = (row: Row): NetWorthPrice | null => {
  const symbol = asNonEmptyString(row['symbol'])
  const price = asFiniteNumber(row['price'])
  const currency = currencyOf(row['currency'])
  const fetchedAt = isoOf(row['fetchedAt'])
  const checkedAt = isoOf(row['checkedAt'])
  return symbol === undefined ||
    price === undefined ||
    currency === null ||
    fetchedAt === null ||
    checkedAt === null
    ? null
    : {
        symbol,
        price,
        currency,
        fetchedAt,
        checkedAt,
        source: asNonEmptyString(row['source']) ?? null,
      }
}

const marketFxRateOf = (row: Row): NetWorthFxRate | null => {
  const base = currencyOf(row['base'])
  const quote = currencyOf(row['quote'])
  const rate = asFiniteNumber(row['rate'])
  const fetchedAt = isoOf(row['fetchedAt'])
  const checkedAt = isoOf(row['checkedAt'])
  return base === null ||
    quote === null ||
    rate === undefined ||
    fetchedAt === null ||
    checkedAt === null
    ? null
    : { base, quote, rate, fetchedAt, checkedAt }
}

const marketSplitOf = (row: Row): readonly [string, StockSplit] | null => {
  const symbol = asNonEmptyString(row['symbol'])
  const at = isoOf(row['splitAt'])
  const ratio = asFiniteNumber(row['splitRatio'])
  return symbol === undefined || at === null || ratio === undefined || !(ratio > 0)
    ? null
    : [symbol, { at, ratio }]
}

const present = <T>(value: T | null): readonly T[] => (value === null ? [] : [value])

/** The rows of /market/latest as the valuation reads them. */
const parseMarket = (rows: MarketRows): LatestMarket => ({
  prices: new Map(
    rows.prices.flatMap((row) => present(marketPriceOf(row))).map((price) => [price.symbol, price]),
  ),
  fxRates: rows.fxRates.flatMap((row) => present(marketFxRateOf(row))),
  splits: new Map(rows.prices.flatMap((row) => present(marketSplitOf(row)))),
})

export type { LatestMarket, MarketReadOptions, MarketRows, StockSplit }
export { MARKET_LATEST_PATH, MARKET_SYMBOLS_PER_REQUEST, parseMarket, readLatestMarket }
