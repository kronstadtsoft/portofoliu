import type { NetWorthFxRate } from './conversion'
import { asFiniteNumber, asNonEmptyString, asRecord } from './json'
import type { NetWorthPrice } from './networth'
import { CURRENCY_CODES, type CurrencyCode } from './types'

const MARKET_LATEST_PATH = '/api/market/latest'

const MARKET_SYMBOLS_PER_REQUEST = 500

const MARKET_SYMBOLS_MAX_QUERY_BYTES = 4000

const ENCODED_COMMA_BYTES = 3 // '%2C'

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

/** The latest dividend the newest price of a symbol carries, for one unit. */
interface PaidDividend {
  readonly day: string
  readonly amount: number | null
  readonly currency: CurrencyCode
}

interface LatestMarket {
  readonly prices: ReadonlyMap<string, NetWorthPrice>
  readonly fxRates: readonly NetWorthFxRate[]
  readonly splits: ReadonlyMap<string, StockSplit>
  readonly dividends: ReadonlyMap<string, PaidDividend>
}

const rowsOf = (value: unknown): readonly Row[] =>
  Array.isArray(value)
    ? value.flatMap((entry: unknown) => {
        const row = asRecord(entry)
        return row === undefined ? [] : [row]
      })
    : []

const encodedParamValueBytes = (value: string): number =>
  new URLSearchParams([['s', value]]).toString().length - 2

const batchMarketSymbols = (symbols: readonly string[]): readonly (readonly string[])[] => {
  const batches: string[][] = []
  let current: string[] = []
  let currentBytes = 0

  for (const symbol of symbols) {
    const symbolBytes = encodedParamValueBytes(symbol)
    const addedBytes = current.length === 0 ? symbolBytes : ENCODED_COMMA_BYTES + symbolBytes
    const exceedsCount = current.length >= MARKET_SYMBOLS_PER_REQUEST
    const exceedsBytes =
      current.length > 0 && currentBytes + addedBytes > MARKET_SYMBOLS_MAX_QUERY_BYTES

    if (exceedsCount || exceedsBytes) {
      batches.push(current)
      current = [symbol]
      currentBytes = symbolBytes
    } else {
      current.push(symbol)
      currentBytes += addedBytes
    }
  }

  if (current.length > 0) {
    batches.push(current)
  }

  return batches
}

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
 * in batches bounded by both MARKET_SYMBOLS_PER_REQUEST and MARKET_SYMBOLS_MAX_QUERY_BYTES; only
 * the first asks for the rates. `'mine'` asks for every symbol the member holds or watches.
 */
const readLatestMarket = async (
  read: (path: string) => Promise<unknown>,
  symbols: readonly string[] | 'mine',
  { before, rates = true }: MarketReadOptions = {},
): Promise<MarketRows> => {
  const distinct = symbols === 'mine' ? null : [...new Set(symbols)].sort()
  const batches =
    distinct === null || distinct.length === 0 ? [distinct] : batchMarketSymbols(distinct)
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
    !(price > 0) ||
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
    !(rate > 0) ||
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

const marketDividendOf = (row: Row): readonly [string, PaidDividend] | null => {
  const symbol = asNonEmptyString(row['symbol'])
  const at = isoOf(row['dividendDay'])
  const amount = asFiniteNumber(row['dividendAmount']) ?? null
  const currency = currencyOf(row['currency'])
  return symbol === undefined || at === null || currency === null
    ? null
    : [
        symbol,
        { day: at.slice(0, 10), amount: amount !== null && amount > 0 ? amount : null, currency },
      ]
}

const present = <T>(value: T | null): readonly T[] => (value === null ? [] : [value])

/** The rows of /market/latest as the valuation reads them. */
const parseMarket = (rows: MarketRows): LatestMarket => ({
  prices: new Map(
    rows.prices.flatMap((row) => present(marketPriceOf(row))).map((price) => [price.symbol, price]),
  ),
  fxRates: rows.fxRates.flatMap((row) => present(marketFxRateOf(row))),
  splits: new Map(rows.prices.flatMap((row) => present(marketSplitOf(row)))),
  dividends: new Map(rows.prices.flatMap((row) => present(marketDividendOf(row)))),
})

export type { LatestMarket, MarketReadOptions, MarketRows, PaidDividend, StockSplit }
export {
  MARKET_LATEST_PATH,
  MARKET_SYMBOLS_MAX_QUERY_BYTES,
  MARKET_SYMBOLS_PER_REQUEST,
  parseMarket,
  readLatestMarket,
}
