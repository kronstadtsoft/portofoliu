import { ageInHours, type CurrencyCode, type NetWorthFxRate, roundTo } from '@portfolio/shared'
import type { KeyedCms } from './cms'
import { readSettings, type SettingsDoc } from './docs'
import { readMarket } from './market'
import { readPortfolio } from './portfolio'

const AGE_PRECISION = 1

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
  readonly fxRates: readonly NetWorthFxRate[]
  readonly quotesInPlay: readonly CurrencyCode[]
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
): readonly CurrencyCode[] => {
  const answered = new Set<string>(rows.map((row) => row.quote))

  return quotes.filter((quote) => !answered.has(quote))
}

const storedReading = async (cms: KeyedCms): Promise<FxReading> => {
  const [settings, market] = await Promise.all([readSettings(cms), readMarket(cms, [])])

  return {
    settings,
    fxRates: market.fxRates.filter((rate) => rate.base === settings.baseCurrency),
    quotesInPlay: [],
  }
}

const listFxRates = async (cms: KeyedCms, inPlayOnly: boolean): Promise<unknown> => {
  const at = new Date()
  const reading: FxReading = await (inPlayOnly ? readPortfolio(cms) : storedReading(cms))
  const { baseCurrency, fxStaleAfterHours } = reading.settings
  const rows = reading.fxRates.map(asRow(fxStaleAfterHours, at)).sort(byQuote)

  return {
    baseCurrency,
    staleAfterHours: fxStaleAfterHours,
    inPlayOnly,
    rows,
    missingQuotes: missingFrom(reading.quotesInPlay, rows),
  }
}

export { listFxRates }
