import {
  ageInHours,
  buildFxIndex,
  type Conversion,
  type CurrencyCode,
  type FxIndex,
  type NetWorthFxRate,
  oldestOf,
  pairKey,
  resolveConversion,
  roundTo,
} from '@portfolio/shared'
import type { KeyedCms } from './cms'
import { readSettings, type SettingsDoc } from './docs'
import { readMarket } from './market'
import { readPortfolio } from './portfolio'
import { significant } from './shape'

const AGE_PRECISION = 1

type FxRowKind = 'direct' | 'inverse' | 'cross'

interface FxRateRow {
  readonly base: CurrencyCode
  readonly quote: CurrencyCode
  readonly rate: number
  readonly kind: FxRowKind
  readonly via?: CurrencyCode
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

const fetchedAtFor = (
  base: CurrencyCode,
  quote: CurrencyCode,
  conversion: Conversion,
  index: FxIndex,
): string | null => {
  if (conversion.kind === 'direct') {
    return index.rates.get(pairKey(base, quote))?.fetchedAt ?? null
  }

  if (conversion.kind === 'inverse') {
    return index.rates.get(pairKey(quote, base))?.fetchedAt ?? null
  }

  if (conversion.kind === 'cross' && conversion.via !== null) {
    const fromLeg = index.rates.get(pairKey(conversion.via, base))
    const toLeg = index.rates.get(pairKey(conversion.via, quote))

    return oldestOf([fromLeg?.fetchedAt ?? null, toLeg?.fetchedAt ?? null])
  }

  return null
}

const resolveRow = (
  base: CurrencyCode,
  quote: CurrencyCode,
  index: FxIndex,
  staleAfterHours: number,
  at: Date,
): FxRateRow | null => {
  const conversion = resolveConversion(base, quote, index)

  if (conversion === undefined || conversion.kind === 'none' || conversion.checkedAt === null) {
    return null
  }

  const fetchedAt = fetchedAtFor(base, quote, conversion, index) ?? conversion.checkedAt
  const age = ageInHours(conversion.checkedAt, at)

  return {
    base,
    quote,
    rate: conversion.kind === 'direct' ? conversion.factor : significant(conversion.factor),
    kind: conversion.kind,
    ...(conversion.via === null ? {} : { via: conversion.via }),
    fetchedAt,
    checkedAt: conversion.checkedAt,
    ageHours: age === undefined ? null : roundTo(age, AGE_PRECISION),
    stale: age === undefined || age > staleAfterHours,
  }
}

const byQuote = (left: FxRateRow, right: FxRateRow): number => left.quote.localeCompare(right.quote)

const storedQuotes = (
  rates: readonly NetWorthFxRate[],
  base: CurrencyCode,
): readonly CurrencyCode[] => {
  const quotes = new Set<CurrencyCode>()

  for (const rate of rates) {
    if (rate.base !== base) {
      quotes.add(rate.base)
    }

    if (rate.quote !== base) {
      quotes.add(rate.quote)
    }
  }

  return [...quotes].sort()
}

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
    fxRates: market.fxRates,
    quotesInPlay: [],
  }
}

const listFxRates = async (cms: KeyedCms, inPlayOnly: boolean): Promise<unknown> => {
  const at = new Date()
  const reading: FxReading = await (inPlayOnly ? readPortfolio(cms) : storedReading(cms))
  const { baseCurrency, fxStaleAfterHours } = reading.settings
  const index = buildFxIndex(reading.fxRates, baseCurrency)
  const candidates = inPlayOnly ? reading.quotesInPlay : storedQuotes(reading.fxRates, baseCurrency)
  const rows = candidates
    .flatMap((quote) => {
      const row = resolveRow(baseCurrency, quote, index, fxStaleAfterHours, at)

      return row === null ? [] : [row]
    })
    .sort(byQuote)

  return {
    baseCurrency,
    staleAfterHours: fxStaleAfterHours,
    inPlayOnly,
    rows,
    truncated: false,
    missingQuotes: missingFrom(reading.quotesInPlay, rows),
  }
}

export { listFxRates }
