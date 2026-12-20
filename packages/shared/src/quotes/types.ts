import type { CurrencyCode, PriceSource } from '../types'

const QUOTE_TIMEOUT_MS = 4000

type QuoteFailureKind =
  | 'unsupported'
  | 'network'
  | 'http'
  | 'parse'
  | 'no-price'
  | 'unknown-currency'

/** A split the source reported: `ratio` shares after it for each share before it. */
interface QuoteSplit {
  readonly at: string
  readonly ratio: number
}

interface Quote {
  readonly symbol: string
  readonly price: number
  readonly currency: CurrencyCode
  readonly at: string
  /** Splits in the month before the quote, from a source that reports them; absent otherwise. */
  readonly splits?: readonly QuoteSplit[]
}

interface QuoteFailure {
  readonly kind: QuoteFailureKind
  readonly message: string
  readonly status: number | null
}

type QuoteResult =
  | { readonly ok: true; readonly quote: Quote }
  | { readonly ok: false; readonly failure: QuoteFailure }

interface QuoteSource {
  readonly id: PriceSource
  readonly supports: (symbol: string) => boolean
  readonly fetchQuote: (symbol: string, signal?: AbortSignal) => Promise<QuoteResult>
}

const quoteOk = (quote: Quote): QuoteResult => ({ ok: true, quote })

const quoteFailed = (
  kind: QuoteFailureKind,
  message: string,
  status: number | null = null,
): QuoteResult => ({
  ok: false,
  failure: { kind, message, status },
})

export type { Quote, QuoteFailure, QuoteFailureKind, QuoteResult, QuoteSource, QuoteSplit }
export { QUOTE_TIMEOUT_MS, quoteFailed, quoteOk }
