import { calendarDay } from './closeDate'
import { roundTo } from './conversion'
import { asFiniteNumber, asNonEmptyString, asRecord } from './json'
import { MS_PER_DAY } from './time'
import { type Performance, signed, type Transaction, yearlyRate } from './transactions'
import type { CurrencyCode } from './types'

const DAY_LENGTH = 10

const PERCENT = 100

const CENTS = 2

/** Longer than any holiday closes a market, and shorter than a gap that would move the answer. */
const LONGEST_CLOSE_DAYS = 10

/** Where the rates of the stored currency series start: units of a currency for one euro. */
const PIVOT = 'EUR' satisfies CurrencyCode

/** How far back the series go. A holding bought before has no comparison. */
export const INDEX_HISTORY_YEARS = 10

/**
 * What a holding is compared with. Each series counts dividends as reinvested. The funds stand in
 * for an index that no free source quotes with its dividends, so their own costs are in them.
 */
export const COMPARED_INDEXES = [
  { series: 'all-world', name: 'FTSE All-World', symbol: 'VWCE.DE', currency: 'EUR' },
  { series: 'world', name: 'MSCI World', symbol: 'IWDA.AS', currency: 'EUR' },
  { series: 'sp500', name: 'S&P 500', symbol: '^SP500TR', currency: 'USD' },
  { series: 'bet', name: 'BET', symbol: 'TVBETETF.RO', currency: 'RON' },
] as const satisfies readonly {
  readonly series: string
  readonly name: string
  readonly symbol: string
  readonly currency: CurrencyCode
}[]

export type ComparedIndex = (typeof COMPARED_INDEXES)[number]

/** A value for each day a market or a central bank published one, by YYYY-MM-DD. */
export type DaySeries = Readonly<Record<string, number>>

export const currencySeries = (currency: CurrencyCode): string => `${PIVOT}-${currency}`

/** The stored series that a comparison in `currency` reads. */
export const seriesFor = (currency: CurrencyCode): readonly string[] => [
  ...new Set([
    ...COMPARED_INDEXES.map(({ series }) => series),
    ...[currency, ...COMPARED_INDEXES.map((index) => index.currency)]
      .filter((code) => code !== PIVOT)
      .map(currencySeries),
  ]),
]

/** The query that reads those rows from the CMS. */
export const marketHistoryPath = (currency: CurrencyCode): string => {
  const series = seriesFor(currency)
  return `/api/market-history?${new URLSearchParams({
    depth: '0',
    limit: String(series.length),
    'where[series][in]': series.join(','),
  }).toString()}`
}

const daySeriesOf = (value: unknown): DaySeries =>
  Object.fromEntries(
    Object.entries(asRecord(value) ?? {}).flatMap(([day, raw]) => {
      const amount = asFiniteNumber(raw)
      return amount !== undefined && amount > 0 ? [[day, amount]] : []
    }),
  )

/** The last value on or before a day, or null when the market had been closed too long. */
export const valueOn = (series: DaySeries, day: string): number | null => {
  const at = calendarDay(day)
  if (at === null) {
    return null
  }
  for (let back = 0; back <= LONGEST_CLOSE_DAYS; back += 1) {
    const value = series[new Date(at - back * MS_PER_DAY).toISOString().slice(0, DAY_LENGTH)]
    if (value !== undefined) {
      return value
    }
  }
  return null
}

export interface IndexReturn {
  readonly series: ComparedIndex['series']
  readonly name: string
  /** What the same money would have gained or lost, in the currency of the entries. */
  readonly total: number
  /** Percent, on the same basis as the return it is compared with. */
  readonly rate: number | null
}

/**
 * What the money of a holding would have made in an index: each amount paid in buys it on that
 * day, and each amount received is taken out of it. Null when the series misses one of the days.
 */
const inIndex = (
  entries: readonly Transaction[],
  { yearly, until, invested }: Performance,
  priceOn: (day: string) => number | null,
): { readonly total: number; readonly rate: number | null } | null => {
  const last = priceOn(until)
  if (last === null) {
    return null
  }
  let units = 0
  let received = 0
  for (const entry of entries) {
    const price = priceOn(entry.day)
    if (price === null) {
      return null
    }
    const moved = signed(entry)
    units -= moved / price
    received += moved
  }
  const value = units * last
  const total = value + received
  const plain = invested > 0 ? total / invested : null
  // Money taken out that the index never made leaves a debt to it, which no rate describes.
  const rate = value < 0 ? null : yearly ? yearlyRate(entries, until, value) : plain
  return {
    total: roundTo(total, CENTS),
    rate: rate === null ? null : rate * PERCENT,
  }
}

/** The holding's own money in each index, from the rows of `market-history`. */
export const indexReturns = (
  rows: readonly Record<string, unknown>[],
  entries: readonly Transaction[],
  performance: Performance,
): readonly IndexReturn[] => {
  const stored = new Map(
    rows.map((row) => [asNonEmptyString(row['series']), daySeriesOf(row['days'])]),
  )
  const rateOn = (currency: CurrencyCode, day: string): number | null =>
    currency === PIVOT ? 1 : valueOn(stored.get(currencySeries(currency)) ?? {}, day)
  return COMPARED_INDEXES.flatMap(({ series, name, currency }) => {
    const closes = stored.get(series) ?? {}
    const made = inIndex(entries, performance, (day) => {
      const close = valueOn(closes, day)
      const from = rateOn(currency, day)
      const to = rateOn(performance.currency, day)
      return close === null || from === null || to === null ? null : (close / from) * to
    })
    return made === null ? [] : [{ series, name, ...made }]
  })
}
