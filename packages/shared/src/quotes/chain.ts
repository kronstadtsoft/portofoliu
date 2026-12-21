import { describeError } from '../http'
import type { PriceSource } from '../types'
import { bvbSource } from './bvb'
import { cnbcSource } from './cnbc'
import { goldApiSource } from './goldApi'
import { resolveInstrument } from './instrument'
import {
  type Quote,
  type QuoteFailureKind,
  type QuoteResult,
  type QuoteSource,
  quoteFailed,
} from './types'
import { yahooSource } from './yahoo'

const DEFAULT_SOURCE_CHAIN: readonly QuoteSource[] = [
  yahooSource,
  goldApiSource,
  cnbcSource,
  bvbSource,
]

interface SourceAttempt {
  readonly source: PriceSource
  readonly ok: boolean
  readonly message: string
  readonly kind: QuoteFailureKind | null
  readonly status: number | null
}

interface ChainOutcome {
  readonly symbol: string
  readonly quote: Quote | null
  readonly source: PriceSource | null
  readonly attempts: readonly SourceAttempt[]
}

const sourcesFor = (
  symbol: string,
  sources: readonly QuoteSource[] = DEFAULT_SOURCE_CHAIN,
): readonly QuoteSource[] => {
  const canonical = symbol.trim()
  const allowed = new Set(resolveInstrument(canonical).allowedSources)

  return sources.filter((source) => allowed.has(source.id) && source.supports(canonical))
}

const ATTEMPT_SEPARATOR = ' | '

const describeAttempts = (
  attempts: readonly { readonly source: string; readonly message: string }[],
): string =>
  attempts.map((attempt) => `${attempt.source}: ${attempt.message}`).join(ATTEMPT_SEPARATOR)

const resolveQuote = async (
  symbol: string,
  sources: readonly QuoteSource[] = DEFAULT_SOURCE_CHAIN,
  signal?: AbortSignal,
): Promise<ChainOutcome> => {
  const canonical = symbol.trim()
  const { expectedCurrency } = resolveInstrument(canonical)
  const chain = sourcesFor(canonical, sources)
  const attempts: SourceAttempt[] = []

  if (chain.length === 0) {
    return {
      symbol: canonical,
      quote: null,
      source: null,
      attempts: [
        {
          source: 'manual',
          ok: false,
          message: `no source claims ${canonical}`,
          kind: 'unsupported',
          status: null,
        },
      ],
    }
  }

  for (const source of chain) {
    if (signal?.aborted) {
      const reason = signal.reason === undefined ? 'aborted' : describeError(signal.reason)

      attempts.push({
        source: source.id,
        ok: false,
        message: `network: ${reason}`,
        kind: 'network',
        status: null,
      })
      break
    }

    let result: QuoteResult

    try {
      result = await source.fetchQuote(canonical, signal)
    } catch (error) {
      result = quoteFailed('parse', describeError(error))
    }

    if (result.ok) {
      if (expectedCurrency !== undefined && result.quote.currency !== expectedCurrency) {
        attempts.push({
          source: source.id,
          ok: false,
          message: `unknown-currency: ${source.id} returned ${result.quote.currency}, expected ${expectedCurrency} for ${canonical}`,
          kind: 'unknown-currency',
          status: null,
        })
        continue
      }

      attempts.push({
        source: source.id,
        ok: true,
        message: `${result.quote.price} ${result.quote.currency} at ${result.quote.at}`,
        kind: null,
        status: null,
      })

      return { symbol: canonical, quote: result.quote, source: source.id, attempts }
    }

    attempts.push({
      source: source.id,
      ok: false,
      message: `${result.failure.kind}: ${result.failure.message}`,
      kind: result.failure.kind,
      status: result.failure.status,
    })
  }

  return { symbol: canonical, quote: null, source: null, attempts }
}

export type { ChainOutcome, SourceAttempt }
export { ATTEMPT_SEPARATOR, DEFAULT_SOURCE_CHAIN, describeAttempts, resolveQuote, sourcesFor }
