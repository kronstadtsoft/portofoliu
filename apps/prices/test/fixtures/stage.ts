import type { CurrencyCode, NetWorthFxRate } from '@portfolio/shared'
import type { ChainOutcome, Quote, SourceAttempt } from '@portfolio/shared/quotes'
import type { PriceDoc } from '../../src/cmsTypes'
import { priceConfirmWindows } from '../../src/confirm'
import { storePrices } from '../../src/stages'
import { type fakeCms, settingsDoc } from '../fakes/cms'

const AT = new Date('2026-08-01T01:00:00.000Z')

const RUN_CLOCK = '2026-08-01T01:00:00.000Z'

const HELD: ReadonlySet<string> = new Set([
  'AAPL',
  'VOD.L',
  'NOPE',
  'NVDA',
  'IEAG.AS',
  'XAU',
  'R2808AE.RO',
  'TLV.RO',
])

const YESTERDAY = '2026-07-31T20:00:00.000Z'

const AFTER_THE_CLOSE = '2026-07-31T20:15:00.000Z'

const TODAY = '2026-08-01T00:30:00.000Z'

const outcomeOf = (
  symbol: string,
  quote: ChainOutcome['quote'],
  source: ChainOutcome['source'],
  attempts?: readonly SourceAttempt[],
): ChainOutcome => ({
  symbol,
  quote,
  source,
  attempts: attempts ?? [
    {
      source: source ?? 'yahoo',
      ok: quote !== null,
      message: quote === null ? 'http: yahoo answered 429' : 'quoted',
      kind: quote === null ? 'http' : null,
      status: quote === null ? 429 : null,
    },
  ],
})

const failed = (symbol: string): ChainOutcome => outcomeOf(symbol, null, null)

const quoted = (
  symbol: string,
  price: number,
  at: string,
  currency: CurrencyCode = 'USD',
  source: ChainOutcome['source'] = 'yahoo',
  splits: Quote['splits'] = [],
  attempts?: readonly SourceAttempt[],
): ChainOutcome => {
  const quote: Quote = { symbol, price, currency, at, ...(splits.length === 0 ? {} : { splits }) }

  return outcomeOf(symbol, quote, source, attempts)
}

const known = (
  symbol: string,
  price: number,
  fetchedAt: string,
  currency: CurrencyCode = 'USD',
  checkedAt = AFTER_THE_CLOSE,
  id = 42,
  source: PriceDoc['source'] = 'yahoo',
): PriceDoc => ({ id, symbol, price, currency, source, fetchedAt, checkedAt })

const windowsFor = (...thresholds: readonly number[]) =>
  priceConfirmWindows(
    thresholds.map((priceStaleAfterMinutes) => ({
      settings: settingsDoc({ priceStaleAfterMinutes }),
      heldSymbols: [...HELD],
      watchedSymbols: ['ASML'],
    })),
  )

const store = (
  cms: ReturnType<typeof fakeCms>,
  outcomes: readonly ChainOutcome[],
  stored: readonly PriceDoc[] = [],
  windows = windowsFor(120),
  fxRates: readonly NetWorthFxRate[] = [],
) =>
  storePrices(
    cms.client,
    outcomes,
    new Map(stored.map((doc) => [doc.symbol, doc])),
    AT,
    HELD,
    windows,
    fxRates,
  )

export { AFTER_THE_CLOSE, failed, known, quoted, RUN_CLOCK, store, TODAY, windowsFor, YESTERDAY }
