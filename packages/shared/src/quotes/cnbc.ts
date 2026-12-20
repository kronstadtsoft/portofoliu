import { normalizeMinorUnits, toCurrencyCode } from '../currencies'
import { fetchText, parseJson } from '../http'
import { asArray, asNonEmptyString, asRecord } from '../json'
import { CNBC_COUNTRIES, isCryptoPairSymbol, isGoldSpotSymbol } from './instrument'
import { QUOTE_TIMEOUT_MS, type QuoteResult, type QuoteSource, quoteFailed, quoteOk } from './types'

const CNBC_ENDPOINT = 'https://quote.cnbc.com/quote-html-webservice/quote.htm'

const CNBC_QUERY = 'requestMethod=extended&noform=1&partnerId=2&fund=1&exthrs=1&output=json'

const YAHOO_SYMBOL_SHAPE = /^([A-Z0-9]+(?:-[A-Z0-9]+)?)(?:\.([A-Z]{1,2}))?$/

const STRICT_CNBC_NUMBER = /^\d{1,3}(?:,\d{3})*(?:\.\d+)?$|^\d+(?:\.\d+)?$/

const CNBC_FOUND = '0'

// ECMAScript defines only a +HH:MM offset; CNBC sends +HHMM.
const OFFSET_WITHOUT_COLON = /([+-]\d{2})(\d{2})$/

const cnbcSymbolFor = (symbol: string): string | undefined => {
  const normalized = symbol.trim().toUpperCase()

  if (isGoldSpotSymbol(normalized) || isCryptoPairSymbol(normalized)) {
    return undefined
  }

  const match = YAHOO_SYMBOL_SHAPE.exec(normalized)

  if (match === null) {
    return undefined
  }

  const [, root = '', suffix] = match
  const cnbcRoot = root.replace('-', '.')

  if (suffix === undefined) {
    return cnbcRoot
  }

  const country = CNBC_COUNTRIES[suffix]

  return country === undefined ? undefined : `${cnbcRoot}-${country}`
}

const cnbcUrl = (cnbcSymbol: string): string =>
  `${CNBC_ENDPOINT}?symbols=${encodeURIComponent(cnbcSymbol)}&${CNBC_QUERY}`

const parseCnbcTime = (raw: string | undefined): Date | undefined => {
  if (raw === undefined) {
    return undefined
  }

  const at = new Date(raw.replace(OFFSET_WITHOUT_COLON, '$1:$2'))

  return Number.isNaN(at.getTime()) ? undefined : at
}

const parseCnbcNumber = (raw: string): number | undefined => {
  const trimmed = raw.trim()

  if (!STRICT_CNBC_NUMBER.test(trimmed)) {
    return undefined
  }

  const parsed = Number(trimmed.replaceAll(',', ''))

  return Number.isFinite(parsed) ? parsed : undefined
}

const parseCnbcQuote = (symbol: string, payload: unknown): QuoteResult => {
  const canonicalSymbol = symbol.trim()
  const quotes = asArray(
    asRecord(asRecord(asRecord(payload)?.['ExtendedQuoteResult'])?.['ExtendedQuote'])?.[
      'QuickQuote'
    ],
  )
  const quote = asRecord(quotes?.[0])

  if (quote === undefined) {
    return quoteFailed('parse', 'cnbc response carried no ExtendedQuote.QuickQuote[0]')
  }

  const code = asNonEmptyString(quote['code'])

  if (code !== CNBC_FOUND) {
    return quoteFailed(
      'no-price',
      `cnbc has no quote for ${canonicalSymbol} (code ${code ?? 'missing'})`,
    )
  }

  const expectedSymbol = cnbcSymbolFor(canonicalSymbol)?.toUpperCase()

  if (expectedSymbol !== undefined) {
    const returnedSymbol = asNonEmptyString(quote['symbol'])?.toUpperCase()
    const returnedAltSymbol = asNonEmptyString(quote['altSymbol'])?.toUpperCase()
    const symbolMatches = returnedSymbol === expectedSymbol || returnedAltSymbol === expectedSymbol

    if ((returnedSymbol !== undefined || returnedAltSymbol !== undefined) && !symbolMatches) {
      return quoteFailed(
        'no-price',
        `cnbc returned symbol ${returnedSymbol ?? returnedAltSymbol} instead of ${expectedSymbol}`,
      )
    }
  }

  const last = asNonEmptyString(quote['last'])

  if (last === undefined) {
    return quoteFailed('no-price', `cnbc quote for ${canonicalSymbol} carried no last price`)
  }

  const price = parseCnbcNumber(last)

  if (price === undefined) {
    return quoteFailed('parse', `cnbc last price "${last}" is not a number`)
  }

  if (price <= 0) {
    return quoteFailed('no-price', `cnbc reported ${last} as the last price`)
  }

  const rawTime = asNonEmptyString(quote['reg_last_time'])
  const at = parseCnbcTime(rawTime)

  if (at === undefined) {
    return quoteFailed('parse', `cnbc trade time "${rawTime ?? ''}" is unreadable`)
  }

  const rawCurrency = asNonEmptyString(quote['currencyCode'])

  if (rawCurrency === undefined) {
    return quoteFailed('unknown-currency', 'cnbc quote carried no currencyCode')
  }

  const normalized = normalizeMinorUnits(price, rawCurrency)
  const currency = toCurrencyCode(normalized.currency)

  if (currency === undefined) {
    return quoteFailed(
      'unknown-currency',
      `cnbc currency ${rawCurrency} is outside the supported currency vocabulary`,
    )
  }

  return quoteOk({
    symbol: canonicalSymbol,
    price: normalized.amount,
    currency,
    at: at.toISOString(),
  })
}

const fetchCnbcQuote = async (symbol: string, signal?: AbortSignal): Promise<QuoteResult> => {
  const cnbcSymbol = cnbcSymbolFor(symbol)

  if (cnbcSymbol === undefined) {
    return quoteFailed('unsupported', `cnbc has no market mapping for ${symbol}`)
  }

  const response = await fetchText(
    cnbcUrl(cnbcSymbol),
    'application/json',
    'cnbc',
    QUOTE_TIMEOUT_MS,
    { signal },
  )

  if (!response.ok) {
    return quoteFailed(response.kind, response.message, response.status)
  }

  return parseCnbcQuote(symbol, parseJson(response.body))
}

const cnbcSource: QuoteSource = {
  id: 'cnbc',
  supports: (symbol) => cnbcSymbolFor(symbol) !== undefined,
  fetchQuote: fetchCnbcQuote,
}

export { cnbcSource, cnbcSymbolFor, cnbcUrl, parseCnbcQuote }
