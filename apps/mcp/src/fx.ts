import { ageInHours, type CurrencyCode, type NetWorthFxRate, roundTo } from '@portfolio/shared'
import type { KeyedCms } from './cms'
import { readSettings, type SettingsDoc } from './docs'
import { type Market, STORED_FX_PAGE, storedFxRates } from './market'
import { readPortfolio } from './portfolio'

const AGE_PRECISION = 1

const WINDOW_NOTE =
  `Only the ${STORED_FX_PAGE} most recently fetched rate rows against this base currency were ` +
  'read, and there were more than that, so these are the pairs refreshed most recently rather ' +
  'than every pair ever stored: one that nothing has been priced in for a long time can have ' +
  'fallen outside the window. A currency missing from `rows` on this answer is therefore not ' +
  'proof that no rate was ever stored for it. Ask with `inPlayOnly` — the default — where ' +
  'every currency this account converts through is looked up by name and absence is a real ' +
  'answer.'

interface FxRateRow {
  readonly base: CurrencyCode
  readonly quote: CurrencyCode
  readonly rate: number
  readonly fetchedAt: string
  readonly checkedAt: string
  readonly ageHours: number | null
  readonly stale: boolean
}

interface FxReading {
  readonly settings: SettingsDoc
  readonly fxRates: Market<NetWorthFxRate>
  readonly quotesInPlay: readonly CurrencyCode[]
  readonly lookupNote: string | null
  readonly windowTruncated?: boolean
}

const asRow =
  (staleAfterHours: number, at: Date) =>
  (rate: NetWorthFxRate): FxRateRow => {
    const age = ageInHours(rate.checkedAt, at)

    return {
      base: rate.base,
      quote: rate.quote,
      rate: rate.rate,
      fetchedAt: rate.fetchedAt,
      checkedAt: rate.checkedAt,
      ageHours: age === undefined ? null : roundTo(age, AGE_PRECISION),
      stale: age === undefined || age > staleAfterHours,
    }
  }

const byQuote = (left: FxRateRow, right: FxRateRow): number => left.quote.localeCompare(right.quote)

const missingFrom = (
  quotes: readonly CurrencyCode[],
  rows: readonly FxRateRow[],
  refused: readonly string[],
): readonly CurrencyCode[] => {
  const answered = new Set<string>([...rows.map((row) => row.quote), ...refused])

  return quotes.filter((quote) => !answered.has(quote))
}

const storedReading = async (cms: KeyedCms): Promise<FxReading> => {
  const settings = await readSettings(cms)
  const stored = await storedFxRates(cms, settings.baseCurrency)

  return {
    settings,
    fxRates: stored,
    quotesInPlay: [],
    lookupNote: null,
    windowTruncated: stored.truncated,
  }
}

const listFxRates = async (cms: KeyedCms, inPlayOnly: boolean): Promise<unknown> => {
  const at = new Date()
  const reading: FxReading = await (inPlayOnly ? readPortfolio(cms) : storedReading(cms))
  const { baseCurrency, fxStaleAfterHours } = reading.settings
  const rows = reading.fxRates.rows.map(asRow(fxStaleAfterHours, at)).sort(byQuote)
  const truncated = reading.windowTruncated ?? false

  return {
    baseCurrency,
    staleAfterHours: fxStaleAfterHours,
    inPlayOnly,
    rows,
    truncated,
    missingQuotes: missingFrom(reading.quotesInPlay, rows, reading.fxRates.refused),
    lookupNote: reading.lookupNote,
    ...(truncated ? { note: WINDOW_NOTE } : {}),
  }
}

export { listFxRates }
