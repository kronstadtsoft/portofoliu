import type { Quote, QuoteSplit } from '@portfolio/shared/quotes'
import type { PriceDoc } from './cmsTypes'

const MAGNITUDE_LIMIT = 5

const withinLimit = (ratio: number): boolean =>
  ratio <= MAGNITUDE_LIMIT && ratio >= 1 / MAGNITUDE_LIMIT

/** The latest split the quote reports after `since`, which a move from a row of then may reflect. */
const splitSince = (quote: Quote, since: string): QuoteSplit | null =>
  (quote.splits ?? []).findLast((split) => split.at > since && split.at <= quote.at) ?? null

const magnitudeAnomaly = (quote: Quote, known: PriceDoc | undefined): string | null => {
  if (known === undefined || known.currency !== quote.currency) {
    return null
  }

  if (!(known.price > 0) || !(quote.price > 0)) {
    return null
  }

  const ratio = quote.price / known.price

  if (withinLimit(ratio)) {
    return null
  }

  const split = splitSince(quote, known.fetchedAt)

  if (split !== null && withinLimit(ratio * split.ratio)) {
    return null
  }

  return `magnitude-anomaly — ${quote.price} ${quote.currency} is ${ratio.toFixed(2)}× the last known ${known.price} ${known.currency} from ${known.fetchedAt}; the quote was rejected, so nothing was written or confirmed`
}

export { magnitudeAnomaly, splitSince }
