import { normalizeMinorUnits, toCurrencyCode } from '../currencies'
import { fetchText, parseJson } from '../http'
import { asArray, asNonEmptyString, asRecord } from '../json'
import { QUOTE_TIMEOUT_MS, type QuoteResult, type QuoteSource, quoteFailed, quoteOk } from './types'

const CNBC_ENDPOINT = 'https://quote.cnbc.com/quote-html-webservice/quote.htm'

const CNBC_QUERY = 'requestMethod=extended&noform=1&partnerId=2&fund=1&exthrs=1&output=json'

const CNBC_COUNTRIES: Readonly<Record<string, string>> = {
  L: 'GB',
  DE: 'DE',
  AS: 'NL',
  PA: 'FR',
  MI: 'IT',
  MC: 'ES',
  SW: 'CH',
  BR: 'BE',
  LS: 'PT',
  IR: 'IE',
  HE: 'FI',
  ST: 'SE',
  OL: 'NO',
  TO: 'CA',
  AX: 'AU',
}

const YAHOO_SYMBOL_SHAPE = /^([A-Z0-9]+(?:-[A-Z0-9]+)?)(?:\.([A-Z]{1,2}))?$/

const CNBC_FOUND = '0'

// ECMAScript defines only a +HH:MM offset; CNBC sends +HHMM.
const OFFSET_WITHOUT_COLON = /([+-]\d{2})(\d{2})$/

const cnbcSymbolFor = (symbol: string): string | undefined => {
  const match = YAHOO_SYMBOL_SHAPE.exec(symbol.trim().toUpperCase())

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

const parseCnbcQuote = (symbol: string, payload: unknown): QuoteResult => {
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
    return quoteFailed('no-price', `cnbc has no quote for ${symbol} (code ${code ?? 'missing'})`)
  }

  const last = asNonEmptyString(quote['last'])

  if (last === undefined) {
    return quoteFailed('no-price', `cnbc quote for ${symbol} carried no last price`)
  }

  const price = Number(last)

  if (!Number.isFinite(price)) {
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

  return quoteOk({ symbol, price: normalized.amount, currency, at: at.toISOString() })
}

const fetchCnbcQuote = async (symbol: string): Promise<QuoteResult> => {
  const cnbcSymbol = cnbcSymbolFor(symbol)

  if (cnbcSymbol === undefined) {
    return quoteFailed('unsupported', `cnbc has no market mapping for ${symbol}`)
  }

  const response = await fetchText(
    cnbcUrl(cnbcSymbol),
    'application/json',
    'cnbc',
    QUOTE_TIMEOUT_MS,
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
