import type { Quote } from '@portfolio/shared/quotes'
import type { PriceDoc } from './cmsTypes'

const MAGNITUDE_LIMIT = 5

const magnitudeAnomaly = (quote: Quote, known: PriceDoc | undefined): string | null => {
  if (known === undefined || known.currency !== quote.currency) {
    return null
  }

  if (!(known.price > 0) || !(quote.price > 0)) {
    return null
  }

  const ratio = quote.price / known.price

  if (ratio <= MAGNITUDE_LIMIT && ratio >= 1 / MAGNITUDE_LIMIT) {
    return null
  }

  return `magnitude-anomaly — ${quote.price} ${quote.currency} is ${ratio.toFixed(2)}× the last known ${known.price} ${known.currency} from ${known.fetchedAt}; the quote was rejected, so nothing was written or confirmed`
}

export { magnitudeAnomaly }
