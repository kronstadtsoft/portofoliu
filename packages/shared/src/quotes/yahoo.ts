import { normalizeMinorUnits, toCurrencyCode } from '../currencies'
import { fetchText, parseJson } from '../http'
import { asArray, asFiniteNumber, asNonEmptyString, asRecord } from '../json'
import { QUOTE_TIMEOUT_MS, type QuoteResult, type QuoteSource, quoteFailed, quoteOk } from './types'

const YAHOO_CHART_ENDPOINT = 'https://query1.finance.yahoo.com/v8/finance/chart/'

const YAHOO_CHART_QUERY = '?interval=1d&range=1d'

const SAFE_SYMBOL_SHAPE = /^[A-Za-z0-9.=^_-]{1,24}$/

const MILLISECONDS_PER_SECOND = 1000

const isSafeQuoteSymbol = (symbol: string): boolean =>
  SAFE_SYMBOL_SHAPE.test(symbol) && !symbol.includes('..')

const yahooChartUrl = (symbol: string): string =>
  `${YAHOO_CHART_ENDPOINT}${encodeURIComponent(symbol)}${YAHOO_CHART_QUERY}`

const marketTimeToIso = (seconds: number | undefined, fallback: Date): string =>
  seconds === undefined
    ? fallback.toISOString()
    : new Date(seconds * MILLISECONDS_PER_SECOND).toISOString()

const parseYahooChart = (symbol: string, payload: unknown, now: Date): QuoteResult => {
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

  const meta = asRecord(asArray(chart['result'])?.[0])?.['meta']
  const metaRecord = asRecord(meta)

  if (metaRecord === undefined) {
    return quoteFailed('parse', 'response carried no result[0].meta')
  }

  const rawPrice = asFiniteNumber(metaRecord['regularMarketPrice'])

  if (rawPrice === undefined) {
    return quoteFailed('no-price', 'meta.regularMarketPrice was missing or not a number')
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

  return quoteOk({
    symbol,
    price: normalized.amount,
    currency,
    at: marketTimeToIso(asFiniteNumber(metaRecord['regularMarketTime']), now),
  })
}

const fetchYahooQuote = async (symbol: string): Promise<QuoteResult> => {
  if (!isSafeQuoteSymbol(symbol)) {
    return quoteFailed('unsupported', `symbol ${symbol} contains characters yahoo cannot address`)
  }

  const response = await fetchText(
    yahooChartUrl(symbol),
    'application/json',
    'yahoo',
    QUOTE_TIMEOUT_MS,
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

export { isSafeQuoteSymbol, parseYahooChart, yahooChartUrl, yahooSource }
