import { normalizeMinorUnits, toCurrencyCode } from '../currencies'
import type { Payouts } from '../expectedIncome'
import { fetchText, parseJson } from '../http'
import type { DaySeries } from '../indexReturn'
import { asArray, asFiniteNumber, asNonEmptyString, asRecord } from '../json'
import { MS_PER_DAY, utcDay } from '../time'
import type { CurrencyCode } from '../types'
import {
  QUOTE_TIMEOUT_MS,
  type QuoteDividend,
  type QuoteResult,
  type QuoteSource,
  type QuoteSplit,
  quoteFailed,
  quoteOk,
} from './types'

const YAHOO_CHART_ENDPOINT = 'https://query1.finance.yahoo.com/v8/finance/chart/'

const YAHOO_CHART_QUERY = '?interval=1d&range=1mo&events=div%7Csplit'

const SAFE_SYMBOL_SHAPE = /^[A-Za-z0-9.=^_-]{1,24}$/

const TOO_MANY_REQUESTS = 429

const MILLISECONDS_PER_SECOND = 1000

const isSafeQuoteSymbol = (symbol: string): boolean =>
  SAFE_SYMBOL_SHAPE.test(symbol) && !symbol.includes('..')

const yahooChartUrl = (symbol: string): string =>
  `${YAHOO_CHART_ENDPOINT}${encodeURIComponent(symbol)}${YAHOO_CHART_QUERY}`

const validEpochDate = (seconds: number | undefined): Date | undefined => {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) {
    return undefined
  }

  const date = new Date(seconds * MILLISECONDS_PER_SECOND)

  return Number.isNaN(date.getTime()) ? undefined : date
}

const marketTimeToIso = (seconds: number | undefined, fallback: Date): string =>
  (validEpochDate(seconds) ?? fallback).toISOString()

const splitsOf = (result: Record<string, unknown> | undefined): readonly QuoteSplit[] =>
  Object.values(asRecord(asRecord(result?.['events'])?.['splits']) ?? {})
    .flatMap((raw) => {
      const split = asRecord(raw)
      const splitDate = validEpochDate(asFiniteNumber(split?.['date']))
      const numerator = asFiniteNumber(split?.['numerator'])
      const denominator = asFiniteNumber(split?.['denominator'])

      if (
        splitDate === undefined ||
        numerator === undefined ||
        denominator === undefined ||
        !(numerator > 0 && denominator > 0) ||
        numerator === denominator
      ) {
        return []
      }

      return [{ at: splitDate.toISOString(), ratio: numerator / denominator }]
    })
    .sort((left, right) => left.at.localeCompare(right.at))

// A payout above this part of the price is more likely a wrong unit than a dividend.
const LARGEST_PAYOUT = 0.5

/**
 * The dividends, oldest first, by the exchange's own day. For a price in pence Yahoo gives some
 * amounts in pence and some in pounds, so those stay without an amount.
 */
const dividendsOf = (
  result: Record<string, unknown> | undefined,
  rawPrice: number,
  isMinorUnit: boolean,
  now: Date,
): readonly QuoteDividend[] => {
  const meta = asRecord(result?.['meta'])
  const offset = asFiniteNumber(meta?.['gmtoffset']) ?? 0
  // A date by mistake far ahead would hide every real dividend until it passed.
  const latest = now.getTime() + MS_PER_DAY

  return Object.values(asRecord(asRecord(result?.['events'])?.['dividends']) ?? {})
    .flatMap((raw) => {
      const dividend = asRecord(raw)
      const seconds = asFiniteNumber(dividend?.['date'])
      const at = seconds === undefined ? undefined : validEpochDate(seconds + offset)
      const amount = asFiniteNumber(dividend?.['amount'])

      if (at === undefined || at.getTime() > latest || amount === undefined || amount <= 0) {
        return []
      }

      const paidIn = asNonEmptyString(dividend?.['currency']) ?? meta?.['currency']
      const isDoubtful =
        isMinorUnit || paidIn !== meta?.['currency'] || amount > rawPrice * LARGEST_PAYOUT

      return [{ day: utcDay(at), amount: isDoubtful ? null : amount }]
    })
    .sort((left, right) => left.day.localeCompare(right.day))
}

const firstResultOf = (payload: unknown): Record<string, unknown> | undefined =>
  asRecord(asArray(asRecord(asRecord(payload)?.['chart'])?.['result'])?.[0])

/** One list of closes, `adjclose` or `close`, by the exchange's own day. */
const closesIn = (
  result: Record<string, unknown> | undefined,
  closes: readonly unknown[] | undefined,
): DaySeries | null => {
  const times = asArray(result?.['timestamp'])

  if (closes === undefined || times === undefined) {
    return null
  }

  const offset = asFiniteNumber(asRecord(result?.['meta'])?.['gmtoffset']) ?? 0

  return Object.fromEntries(
    times.flatMap((time, index) => {
      const seconds = asFiniteNumber(time)
      const at = seconds === undefined ? undefined : validEpochDate(seconds + offset)
      const close = asFiniteNumber(closes[index])

      return at === undefined || close === undefined || close <= 0 ? [] : [[utcDay(at), close]]
    }),
  )
}

/** The closes of each day with later dividends and splits taken out. */
const parseYahooCloses = (payload: unknown, currency: CurrencyCode): DaySeries | null => {
  const result = firstResultOf(payload)
  const adjusted = asRecord(asArray(asRecord(result?.['indicators'])?.['adjclose'])?.[0])

  return asRecord(result?.['meta'])?.['currency'] === currency
    ? closesIn(result, asArray(adjusted?.['adjclose']))
    : null
}

interface QuoteHistory {
  readonly currency: CurrencyCode
  /** The close of each day for one unit of today: later splits are taken out, dividends are not. */
  readonly days: DaySeries
  /**
   * Each dividend for one unit of today, by its ex-dividend day, or null for one whose amount is
   * in doubt.
   */
  readonly payouts: Payouts
  /** The first day it was traded, as YYYY-MM-DD, when the source says. */
  readonly tradedSince: string | null
}

const isSameSymbol = (returned: string | undefined, asked: string): boolean =>
  returned === undefined || returned.trim().toUpperCase() === asked.trim().toUpperCase()

const parseYahooHistory = (symbol: string, payload: unknown, now: Date): QuoteHistory | null => {
  const result = firstResultOf(payload)
  const meta = asRecord(result?.['meta'])
  const quoted = asRecord(asArray(asRecord(result?.['indicators'])?.['quote'])?.[0])
  const closes = closesIn(result, asArray(quoted?.['close']))
  const unit = normalizeMinorUnits(1, asNonEmptyString(meta?.['currency']) ?? '')
  const currency = toCurrencyCode(unit.currency)

  if (
    closes === null ||
    currency === undefined ||
    !isSameSymbol(asNonEmptyString(meta?.['symbol']), symbol)
  ) {
    return null
  }

  // Below zero for a share that was traded before 1970.
  const since = asFiniteNumber(meta?.['firstTradeDate'])
  const rawPrice = asFiniteNumber(meta?.['regularMarketPrice']) ?? 0

  return {
    currency,
    days: Object.fromEntries(
      Object.entries(closes).map(([day, close]) => [day, close * unit.amount]),
    ),
    payouts: Object.fromEntries(
      dividendsOf(result, rawPrice, unit.amount !== 1, now).map(({ day, amount }) => [day, amount]),
    ),
    tradedSince: since === undefined ? null : utcDay(since * MILLISECONDS_PER_SECOND),
  }
}

const historyUrl = (symbol: string, years: number): string =>
  `${YAHOO_CHART_ENDPOINT}${encodeURIComponent(symbol)}?interval=1d&range=${years}y`

/** `busy` means that the source refuses more requests for now. */
const fetchYahooHistory = async (
  symbol: string,
  years: number,
): Promise<QuoteHistory | 'busy' | null> => {
  if (!isSafeQuoteSymbol(symbol)) {
    return null
  }

  const response = await fetchText(
    `${historyUrl(symbol, years)}&events=div`,
    'application/json',
    'yahoo',
  )

  if (!response.ok) {
    return response.status === TOO_MANY_REQUESTS ? 'busy' : null
  }

  return parseYahooHistory(symbol, parseJson(response.body), new Date())
}

const fetchYahooCloses = async (
  symbol: string,
  currency: CurrencyCode,
  years: number,
): Promise<DaySeries | null> => {
  const response = await fetchText(historyUrl(symbol, years), 'application/json', 'yahoo')

  return response.ok ? parseYahooCloses(parseJson(response.body), currency) : null
}

const parseYahooChart = (symbol: string, payload: unknown, now: Date): QuoteResult => {
  const canonicalSymbol = symbol.trim()
  const root = asRecord(payload)
  const chart = asRecord(root?.['chart'])

  if (chart === undefined) {
    return quoteFailed('parse', 'response had no chart object')
  }

  const error = asRecord(chart['error'])

  if (error !== undefined) {
    const description = asNonEmptyString(error['description']) ?? asNonEmptyString(error['code'])

    return quoteFailed('no-price', description ?? 'yahoo returned an unspecified chart error')
  }

  const result = asRecord(asArray(chart['result'])?.[0])
  const metaRecord = asRecord(result?.['meta'])

  if (metaRecord === undefined) {
    return quoteFailed('parse', 'response carried no result[0].meta')
  }

  const returnedSymbol = asNonEmptyString(metaRecord['symbol'])

  if (!isSameSymbol(returnedSymbol, canonicalSymbol)) {
    return quoteFailed(
      'no-price',
      `yahoo returned symbol ${returnedSymbol} instead of ${canonicalSymbol}`,
    )
  }

  const rawPrice = asFiniteNumber(metaRecord['regularMarketPrice'])

  if (rawPrice === undefined || rawPrice <= 0) {
    return quoteFailed(
      'no-price',
      rawPrice === undefined
        ? 'meta.regularMarketPrice was missing or not a number'
        : `meta.regularMarketPrice was non-positive (${rawPrice})`,
    )
  }

  const rawCurrency = asNonEmptyString(metaRecord['currency'])

  if (rawCurrency === undefined) {
    return quoteFailed('unknown-currency', 'meta.currency was missing')
  }

  const normalized = normalizeMinorUnits(rawPrice, rawCurrency)
  const currency = toCurrencyCode(normalized.currency)

  if (currency === undefined) {
    return quoteFailed(
      'unknown-currency',
      `meta.currency ${rawCurrency} is outside the supported currency vocabulary`,
    )
  }

  const splits = splitsOf(result)
  const dividend = dividendsOf(result, rawPrice, normalized.amount !== rawPrice, now).at(-1)

  return quoteOk({
    symbol: canonicalSymbol,
    price: normalized.amount,
    currency,
    at: marketTimeToIso(asFiniteNumber(metaRecord['regularMarketTime']), now),
    ...(splits.length === 0 ? {} : { splits }),
    ...(dividend === undefined ? {} : { dividend }),
  })
}

const fetchYahooQuote = async (symbol: string, signal?: AbortSignal): Promise<QuoteResult> => {
  if (!isSafeQuoteSymbol(symbol)) {
    return quoteFailed('unsupported', `symbol ${symbol} contains characters yahoo cannot address`)
  }

  const response = await fetchText(
    yahooChartUrl(symbol),
    'application/json',
    'yahoo',
    QUOTE_TIMEOUT_MS,
    { signal },
  )

  if (!response.ok) {
    return quoteFailed(response.kind, response.message, response.status)
  }

  return parseYahooChart(symbol, parseJson(response.body), new Date())
}

const yahooSource: QuoteSource = {
  id: 'yahoo',
  supports: isSafeQuoteSymbol,
  fetchQuote: fetchYahooQuote,
}

export type { QuoteHistory }
export {
  fetchYahooCloses,
  fetchYahooHistory,
  isSafeQuoteSymbol,
  parseYahooChart,
  parseYahooCloses,
  parseYahooHistory,
  yahooChartUrl,
  yahooSource,
}
