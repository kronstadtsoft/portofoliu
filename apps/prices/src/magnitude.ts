import type { Quote } from '@portfolio/shared/quotes'
import type { PriceDoc } from './cmsTypes'

const MAGNITUDE_LIMIT = 5

const withinLimit = (ratio: number): boolean =>
  Number.isFinite(ratio) && ratio <= MAGNITUDE_LIMIT && ratio >= 1 / MAGNITUDE_LIMIT

/** Combined multiplier of every split the quote reports strictly after `since` and up to `quote.at`. */
const splitFactorSince = (quote: Quote, since: string): number => {
  const sinceMs = Date.parse(since)
  const quoteMs = Date.parse(quote.at)

  if (Number.isNaN(sinceMs) || Number.isNaN(quoteMs)) {
    return 1
  }

  let factor = 1

  for (const split of quote.splits ?? []) {
    const splitMs = Date.parse(split.at)

    if (
      !Number.isNaN(splitMs) &&
      splitMs > sinceMs &&
      splitMs <= quoteMs &&
      Number.isFinite(split.ratio) &&
      split.ratio > 0
    ) {
      factor *= split.ratio
    }
  }

  return factor
}

const magnitudeAnomaly = (
  quote: Quote,
  known: PriceDoc | undefined,
  conversionFactor?: number,
): string | null => {
  if (!Number.isFinite(quote.price) || !(quote.price > 0)) {
    return `invalid-price — ${String(quote.price)} ${quote.currency} is not a positive finite price; the quote was rejected, so nothing was written or confirmed`
  }

  if (known === undefined || !Number.isFinite(known.price) || !(known.price > 0)) {
    return null
  }

  if (known.currency !== quote.currency) {
    if (
      conversionFactor === undefined ||
      !Number.isFinite(conversionFactor) ||
      !(conversionFactor > 0)
    ) {
      return `currency-mismatch — ${quote.price} ${quote.currency} cannot be compared to the last known ${known.price} ${known.currency} from ${known.fetchedAt} without an FX rate; the quote was rejected, so nothing was written or confirmed`
    }

    const comparablePrice = quote.price * conversionFactor
    const ratio = comparablePrice / known.price

    if (withinLimit(ratio)) {
      return null
    }

    const splitFactor = splitFactorSince(quote, known.fetchedAt)

    if (splitFactor !== 1 && withinLimit(ratio * splitFactor)) {
      return null
    }

    return `magnitude-anomaly — ${quote.price} ${quote.currency} (~${comparablePrice.toFixed(2)} ${known.currency}) is ${ratio.toFixed(2)}× the last known ${known.price} ${known.currency} from ${known.fetchedAt}; the quote was rejected, so nothing was written or confirmed`
  }

  const ratio = quote.price / known.price

  if (withinLimit(ratio)) {
    return null
  }

  const splitFactor = splitFactorSince(quote, known.fetchedAt)

  if (splitFactor !== 1 && withinLimit(ratio * splitFactor)) {
    return null
  }

  return `magnitude-anomaly — ${quote.price} ${quote.currency} is ${ratio.toFixed(2)}× the last known ${known.price} ${known.currency} from ${known.fetchedAt}; the quote was rejected, so nothing was written or confirmed`
}

export { magnitudeAnomaly, splitFactorSince }
