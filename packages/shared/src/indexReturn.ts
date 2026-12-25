import { calendarDay } from './closeDate'
import { roundTo } from './conversion'
import { asArray, asFiniteNumber, asNonEmptyString, asRecord } from './json'
import { MS_PER_DAY, utcDay } from './time'
import { type Performance, ratePctOf, signed, type Transaction } from './transactions'
import type { CurrencyCode } from './types'

const CENTS = 2

/** Far below any amount of money, and above what adding in binary loses. */
const UNITS_SLACK = 1e-9

/** Longer than any holiday closes a market, and shorter than a gap that would move the answer. */
const LONGEST_CLOSE_DAYS = 10

/**
 * The longest usual closure, at Christmas or Easter, with the night it takes to store the next
 * close. Beside a value of today, an older one would mislead.
 */
const LAST_CLOSE_DAYS = 7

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
const marketHistoryPath = (currency: CurrencyCode): string => {
  const series = seriesFor(currency)
  return `/api/market-history?${new URLSearchParams({
    depth: '0',
    limit: String(series.length),
    'where[series][in]': series.join(','),
  }).toString()}`
}

/** The last value on or before a day, or null when the market had been closed too long. */
export const valueOn = (
  days: Readonly<Record<string, unknown>>,
  day: string,
  longest = LONGEST_CLOSE_DAYS,
): number | null => {
  const at = calendarDay(day)
  if (at === null) {
    return null
  }
  for (let back = 0; back <= longest; back += 1) {
    const value = asFiniteNumber(days[utcDay(at - back * MS_PER_DAY)])
    if (value !== undefined && value > 0) {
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

/** By day, and within one what was paid in first, so that a purchase and a sale of it add up. */
const paidInFirst = (entries: readonly Transaction[]): readonly Transaction[] =>
  [...entries].sort((a, b) => a.day.localeCompare(b.day) || signed(a) - signed(b))

/**
 * What the money of a holding would have made in an index: each amount paid in buys it on that
 * day, and each amount received is taken out of it. Null when the series misses one of the days,
 * or when the index had less than was taken out before the last one: from there on it would be a
 * debt that grows when the index falls. Once the holding is sold, the index is too: what comes
 * later, such as the last dividend, is cash.
 */
const inIndex = (
  entries: readonly Transaction[],
  performance: Performance,
  priceOn: (day: string, longest?: number) => number | null,
): Pick<IndexReturn, 'total' | 'rate'> | null => {
  const end = performance.soldOn ?? performance.until
  const last = priceOn(end, LAST_CLOSE_DAYS)
  if (last === null) {
    return null
  }
  let units = 0
  let received = 0
  for (const entry of paidInFirst(entries)) {
    const price = entry.day < end ? priceOn(entry.day) : last
    if (price === null) {
      return null
    }
    const moved = signed(entry)
    units -= moved / price
    received += moved
    if (units < -UNITS_SLACK && entry.day < end) {
      return null
    }
  }
  const value = units * last
  return {
    total: roundTo(value + received, CENTS),
    rate: ratePctOf(entries, { ...performance, until: end }, value),
  }
}

/** The holding's own money in each index, from the rows of `market-history`. */
export const indexReturns = (
  rows: readonly unknown[],
  entries: readonly Transaction[],
  performance: Performance,
): readonly IndexReturn[] => {
  const stored = new Map(
    rows.map((raw) => {
      const row = asRecord(raw)
      return [asNonEmptyString(row?.['series']), asRecord(row?.['days']) ?? {}]
    }),
  )
  const rateOn = (currency: CurrencyCode, day: string, longest?: number): number | null =>
    currency === PIVOT ? 1 : valueOn(stored.get(currencySeries(currency)) ?? {}, day, longest)
  return COMPARED_INDEXES.flatMap(({ series, name, currency }) => {
    const closes = stored.get(series) ?? {}
    const made = inIndex(entries, performance, (day, longest) => {
      const close = valueOn(closes, day, longest)
      const from = rateOn(currency, day, longest)
      const to = rateOn(performance.currency, day, longest)
      return close === null || from === null || to === null ? null : (close / from) * to
    })
    return made === null ? [] : [{ series, name, ...made }]
  })
}

/** The same, read from the CMS. A return stands without it, so a failed read gives none. */
export const readIndexReturns = async (
  read: (path: string) => Promise<unknown>,
  entries: readonly Transaction[],
  performance: Performance,
): Promise<readonly IndexReturn[]> => {
  const answer = await read(marketHistoryPath(performance.currency)).catch(() => undefined)
  return indexReturns(asArray(asRecord(answer)?.['docs']) ?? [], entries, performance)
}
