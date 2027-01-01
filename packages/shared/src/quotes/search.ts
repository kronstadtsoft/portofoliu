import { fetchText, parseJson } from '../http'
import { asArray, asNonEmptyString, asRecord } from '../json'
import type { HoldingKind } from '../types'
import { isSafeQuoteSymbol } from './symbol'

const YAHOO_SEARCH_ENDPOINT = 'https://query1.finance.yahoo.com/v1/finance/search'

const SEARCH_TIMEOUT_MS = 5000

const MAX_MATCHES = 8

// Yahoo counts indexes, currencies and options too, which are left out below.
const ASKED_MATCHES = 20

const MIN_SEARCH_LENGTH = 2

const MAX_SEARCH_LENGTH = 60

// Whole, or in the groups it is printed in. Any other spacing is a name, such as `Vanguard 2050`.
const ISIN_SHAPE =
  /^(?:[A-Z]{2}[A-Z0-9]{9}\d|[A-Z]{2}[A-Z0-9]{2} [A-Z0-9]{4} [A-Z0-9]{3}\d|[A-Z]{2}-[A-Z0-9]{9}-\d)$/

const KIND_OF_QUOTE: Readonly<Record<string, HoldingKind>> = {
  EQUITY: 'stock',
  ETF: 'etf',
  MUTUALFUND: 'fund',
  CRYPTOCURRENCY: 'crypto',
}

interface InstrumentMatch {
  /** The symbol the price feed reads. */
  readonly symbol: string
  readonly name: string
  readonly kind: HoldingKind
  readonly exchange: string | null
}

type SearchRefusal = 'too-short' | 'too-long' | 'bad-isin'

type InstrumentSearch =
  | { readonly ok: true; readonly matches: readonly InstrumentMatch[] }
  | { readonly ok: false; readonly message: string }

/** The check of ISO 6166: letters become two digits, then the Luhn sum. */
const hasIsinCheckDigit = (isin: string): boolean => {
  const digits = [...isin].map((char) => Number.parseInt(char, 36)).join('')
  const sum = [...digits].reverse().reduce((total, char, index) => {
    const digit = Number(char) * (index % 2 === 0 ? 1 : 2)

    return total + (digit > 9 ? digit - 9 : digit)
  }, 0)

  return sum % 10 === 0
}

/** What to ask for, or why the text typed cannot be asked. */
const readSearch = (
  typed: string,
): { readonly query: string } | { readonly refusal: SearchRefusal } => {
  const query = typed.trim().replaceAll(/\s+/g, ' ')

  if (ISIN_SHAPE.test(query.toUpperCase())) {
    const joined = query.replaceAll(/[ -]/g, '').toUpperCase()

    return hasIsinCheckDigit(joined) ? { query: joined } : { refusal: 'bad-isin' }
  }

  if (query.length < MIN_SEARCH_LENGTH) {
    return { refusal: 'too-short' }
  }

  return query.length > MAX_SEARCH_LENGTH ? { refusal: 'too-long' } : { query }
}

const matchOf = (raw: unknown): readonly InstrumentMatch[] => {
  const quote = asRecord(raw)
  const symbol = asNonEmptyString(quote?.['symbol'])
  const kind = KIND_OF_QUOTE[asNonEmptyString(quote?.['quoteType'])?.toUpperCase() ?? '']

  if (symbol === undefined || kind === undefined || !isSafeQuoteSymbol(symbol)) {
    return []
  }

  return [
    {
      symbol,
      name:
        asNonEmptyString(quote?.['longname']) ?? asNonEmptyString(quote?.['shortname']) ?? symbol,
      kind,
      exchange:
        asNonEmptyString(quote?.['exchDisp']) ?? asNonEmptyString(quote?.['exchange']) ?? null,
    },
  ]
}

const parseInstruments = (payload: unknown): readonly InstrumentMatch[] | null => {
  const quotes = asArray(asRecord(payload)?.['quotes'])

  return quotes === undefined ? null : quotes.flatMap(matchOf).slice(0, MAX_MATCHES)
}

/** Listings for a query from `readSearch`. The query goes to Yahoo, and nothing else does. */
const findInstruments = async (query: string, signal?: AbortSignal): Promise<InstrumentSearch> => {
  const params = new URLSearchParams({
    q: query,
    quotesCount: String(ASKED_MATCHES),
    newsCount: '0',
    listsCount: '0',
  })
  const response = await fetchText(
    `${YAHOO_SEARCH_ENDPOINT}?${params}`,
    'application/json',
    'Yahoo search',
    SEARCH_TIMEOUT_MS,
    { signal },
  )

  if (!response.ok) {
    return { ok: false, message: response.message }
  }

  const matches = parseInstruments(parseJson(response.body))

  return matches === null
    ? { ok: false, message: 'Yahoo search answered in a shape this cannot read' }
    : { ok: true, matches }
}

export type { InstrumentMatch, InstrumentSearch, SearchRefusal }
export { findInstruments, isSafeQuoteSymbol, readSearch }
