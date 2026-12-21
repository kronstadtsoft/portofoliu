import { toCurrencyCode } from '../currencies'
import { fetchText, parseJson } from '../http'
import { asFiniteNumber, asNonEmptyString, asRecord } from '../json'
import { GOLD_API_SYMBOLS } from './instrument'
import { QUOTE_TIMEOUT_MS, type QuoteResult, type QuoteSource, quoteFailed, quoteOk } from './types'

const GOLD_API_ENDPOINT = 'https://api.gold-api.com/price/XAU'

const isGoldSymbol = (symbol: string): boolean =>
  GOLD_API_SYMBOLS.includes(symbol.trim().toUpperCase())

const parseGoldApiPrice = (symbol: string, payload: unknown, now: Date): QuoteResult => {
  const canonicalSymbol = symbol.trim()
  const root = asRecord(payload)

  if (root === undefined) {
    return quoteFailed('parse', 'gold-api response was not an object')
  }

  const price = asFiniteNumber(root['price'])

  if (price === undefined || price <= 0) {
    return quoteFailed(
      'no-price',
      price === undefined
        ? 'gold-api response carried no numeric price'
        : `gold-api reported non-positive price (${price})`,
    )
  }

  const currency = toCurrencyCode(asNonEmptyString(root['currency']))

  if (currency === undefined) {
    return quoteFailed('unknown-currency', 'gold-api quoted an unsupported currency')
  }

  const updatedAt = asNonEmptyString(root['updatedAt'])
  const parsedUpdatedAt = updatedAt === undefined ? undefined : new Date(updatedAt)
  const at =
    parsedUpdatedAt === undefined || Number.isNaN(parsedUpdatedAt.getTime()) ? now : parsedUpdatedAt

  return quoteOk({ symbol: canonicalSymbol, price, currency, at: at.toISOString() })
}

const fetchGoldApiQuote = async (symbol: string, signal?: AbortSignal): Promise<QuoteResult> => {
  if (!isGoldSymbol(symbol)) {
    return quoteFailed('unsupported', `gold-api only answers for gold symbols, not ${symbol}`)
  }

  const response = await fetchText(
    GOLD_API_ENDPOINT,
    'application/json',
    'gold-api',
    QUOTE_TIMEOUT_MS,
    { signal },
  )

  if (!response.ok) {
    return quoteFailed(response.kind, response.message, response.status)
  }

  return parseGoldApiPrice(symbol, parseJson(response.body), new Date())
}

const goldApiSource: QuoteSource = {
  id: 'gold-api',
  supports: isGoldSymbol,
  fetchQuote: fetchGoldApiQuote,
}

export { goldApiSource, parseGoldApiPrice }
