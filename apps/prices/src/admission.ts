import { type FxIndex, type PriceSource, resolveConversion } from '@portfolio/shared'
import {
  type ChainOutcome,
  describeAttempts,
  type Quote,
  type QuoteSplit,
  resolveInstrument,
} from '@portfolio/shared/quotes'
import type { PriceDoc } from './cmsTypes'
import { agrees, type Confirmation, confirmedWithin, notConfirmedMessage } from './confirm'
import { magnitudeAnomaly } from './magnitude'
import { isNewer } from './mapping'

const MAX_FUTURE_SKEW_MS = 10 * 60_000

type ConflictReason =
  | 'invalid-price'
  | 'future-timestamp'
  | 'currency-mismatch'
  | 'magnitude-anomaly'
  | 'not-confirmed'

type ObservationDecision =
  | {
      readonly kind: 'accepted'
      readonly quote: Quote
      readonly source: PriceSource
      readonly split: QuoteSplit | undefined
      readonly attemptsMessage: string
    }
  | {
      readonly kind: 'confirmed'
      readonly known: PriceDoc
      readonly confirmation: Confirmation
      readonly source: PriceSource
      readonly reason: 'same-or-older' | 'unchanged-price'
    }
  | {
      readonly kind: 'unchanged'
      readonly known: PriceDoc
      readonly source: PriceSource
      readonly reason: 'within-confirm-window'
    }
  | {
      readonly kind: 'conflict'
      readonly reason: ConflictReason
      readonly known: PriceDoc | undefined
      readonly source: PriceSource
      readonly message: string
      readonly error: string | null
    }
  | {
      readonly kind: 'unavailable'
      readonly known: PriceDoc | undefined
      readonly source: PriceSource
      readonly message: string
    }

interface ObservationInput {
  readonly outcome: ChainOutcome
  readonly known: PriceDoc | undefined
  readonly at: Date
  readonly confirmWindow: number
  readonly fxIndex?: FxIndex | undefined
}

const conflict = (
  symbol: string,
  reason: ConflictReason,
  known: PriceDoc | undefined,
  source: PriceSource,
  message: string,
  asError = true,
): ObservationDecision => ({
  kind: 'conflict',
  reason,
  known,
  source,
  message,
  error: asError ? `price write for ${symbol}: ${message}` : null,
})

const confirmOrUnchanged = (
  symbol: string,
  known: PriceDoc,
  source: PriceSource,
  at: Date,
  confirmWindow: number,
  reason: 'same-or-older' | 'unchanged-price',
): ObservationDecision =>
  confirmedWithin(known.checkedAt, at, confirmWindow)
    ? { kind: 'unchanged', known, source, reason: 'within-confirm-window' }
    : {
        kind: 'confirmed',
        known,
        confirmation: { id: known.id, label: symbol, source },
        source,
        reason,
      }

const checkCurrencyChange = (
  outcome: ChainOutcome,
  quote: Quote,
  source: PriceSource,
  known: PriceDoc,
  fxIndex: FxIndex | undefined,
  recoveringFromFallback: boolean,
): ObservationDecision | null => {
  const isFallback =
    (source === 'cnbc' && known.source !== 'cnbc') ||
    (outcome.attempts.length > 1 && !recoveringFromFallback)

  if (isFallback) {
    const message = `currency-mismatch — fallback ${source} answered ${quote.price} ${quote.currency}, stored ${known.price} ${known.currency} from ${known.source ?? 'unknown'}; the quote was rejected, so nothing was written or confirmed`

    return conflict(outcome.symbol, 'currency-mismatch', known, source, message)
  }

  if (recoveringFromFallback) {
    return null
  }

  const isBvbBondEurRecovery =
    resolveInstrument(outcome.symbol).kind === 'bvb-bond' &&
    known.source === 'scrape' &&
    source === 'scrape' &&
    known.currency === 'RON' &&
    quote.currency === 'EUR'

  if (isBvbBondEurRecovery) {
    const anomaly = magnitudeAnomaly(quote, known, 1)

    return anomaly === null
      ? null
      : conflict(outcome.symbol, 'magnitude-anomaly', known, source, anomaly)
  }

  const conversion =
    fxIndex === undefined ? undefined : resolveConversion(quote.currency, known.currency, fxIndex)

  if (conversion !== undefined) {
    const anomaly = magnitudeAnomaly(quote, known, conversion.factor)

    return anomaly === null
      ? null
      : conflict(outcome.symbol, 'magnitude-anomaly', known, source, anomaly)
  }

  if (!isNewer(quote.at, known.fetchedAt)) {
    return null
  }

  // Only allow an FX-unchecked primary currency change when recovering from a different source.
  if (known.source !== null && known.source !== source) {
    return null
  }

  const message = `currency-mismatch — ${source} switched currency from ${known.currency} to ${quote.currency} (${quote.price} ${quote.currency} vs ${known.price} ${known.currency}) without an FX rate to verify bounds; the quote was rejected, so nothing was written or confirmed`

  return conflict(outcome.symbol, 'currency-mismatch', known, source, message)
}

const decidePriceObservation = ({
  outcome,
  known,
  at,
  confirmWindow,
  fxIndex,
}: ObservationInput): ObservationDecision => {
  const { quote, source } = outcome

  if (quote === null || source === null) {
    return {
      kind: 'unavailable',
      known,
      source: outcome.attempts.at(-1)?.source ?? 'manual',
      message: describeAttempts(outcome.attempts),
    }
  }

  if (!Number.isFinite(quote.price) || !(quote.price > 0)) {
    const message = `invalid-price — ${source} answered ${String(quote.price)} ${quote.currency}; the quote was rejected, so nothing was written or confirmed`

    return conflict(outcome.symbol, 'invalid-price', known, source, message)
  }

  const quoteMs = Date.parse(quote.at)

  if (Number.isNaN(quoteMs) || quoteMs > at.getTime() + MAX_FUTURE_SKEW_MS) {
    const message = `future-timestamp — ${source} answered ${quote.price} ${quote.currency} at ${quote.at} beyond run clock ${at.toISOString()}; the quote was rejected, so nothing was written or confirmed`

    return conflict(outcome.symbol, 'future-timestamp', known, source, message)
  }

  if (known !== undefined) {
    const recoveringFromFallback = known.source === 'cnbc' && source !== 'cnbc'

    if (known.currency === quote.currency) {
      if (!recoveringFromFallback) {
        const anomaly = magnitudeAnomaly(quote, known)

        if (anomaly !== null) {
          return conflict(outcome.symbol, 'magnitude-anomaly', known, source, anomaly)
        }
      }
    } else {
      const currencyDecision = checkCurrencyChange(
        outcome,
        quote,
        source,
        known,
        fxIndex,
        recoveringFromFallback,
      )

      if (currencyDecision !== null) {
        return currencyDecision
      }
    }

    if (source === 'gold-api' && quote.price === known.price && quote.currency === known.currency) {
      return confirmOrUnchanged(outcome.symbol, known, source, at, confirmWindow, 'unchanged-price')
    }

    if (!isNewer(quote.at, known.fetchedAt)) {
      const answered = { value: quote.price, unit: quote.currency, at: quote.at }
      const stored = { value: known.price, unit: known.currency, at: known.fetchedAt }

      if (!agrees(answered, stored)) {
        const message = notConfirmedMessage(source, answered, stored)

        return conflict(outcome.symbol, 'not-confirmed', known, source, message, false)
      }

      return confirmOrUnchanged(outcome.symbol, known, source, at, confirmWindow, 'same-or-older')
    }
  }

  return {
    kind: 'accepted',
    quote,
    source,
    split: quote.splits?.at(-1),
    attemptsMessage: describeAttempts(outcome.attempts),
  }
}

export type { ConflictReason, ObservationDecision, ObservationInput }
export { decidePriceObservation, MAX_FUTURE_SKEW_MS }
