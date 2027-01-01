import { calendarDay } from './closeDate'
import { roundTo } from './conversion'
import { asArray, asFiniteNumber, asNonEmptyString, asRecord } from './json'
import { MS_PER_DAY, utcDay } from './time'
import {
  type Held,
  inOneCurrency,
  type Performance,
  type PerformanceRead,
  performanceOf,
  ratePctOf,
  signed,
  type Transaction,
} from './transactions'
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
export const LAST_CLOSE_DAYS = 7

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

/** The indexes among these that are read from a fund, and so carry its costs. */
export const readFromFund = (shown: readonly { readonly series: string }[]): readonly string[] =>
  COMPARED_INDEXES.filter(
    ({ series, symbol }) =>
      !symbol.startsWith('^') && shown.some((index) => index.series === series),
  ).map(({ name }) => name)

export type ComparedIndex = (typeof COMPARED_INDEXES)[number]

/** A value for each day a market or a central bank published one, by YYYY-MM-DD. */
export type DaySeries = Readonly<Record<string, number>>

export const currencySeries = (currency: CurrencyCode): string => `${PIVOT}-${currency}`

/** The stored series with the rates between these currencies. */
export const rateSeriesFor = (currencies: readonly CurrencyCode[]): readonly string[] => [
  ...new Set(currencies.filter((code) => code !== PIVOT).map(currencySeries)),
]

/** The stored series that a comparison in these currencies reads. */
export const seriesFor = (...currencies: readonly CurrencyCode[]): readonly string[] => [
  ...COMPARED_INDEXES.map(({ series }) => series),
  ...rateSeriesFor([...currencies, ...COMPARED_INDEXES.map((index) => index.currency)]),
]

type StoredSeries = ReadonlyMap<string | undefined, Readonly<Record<string, unknown>>>

export const seriesIn = (rows: readonly unknown[]): StoredSeries =>
  new Map(
    rows.map((raw) => {
      const row = asRecord(raw)
      return [asNonEmptyString(row?.['series']), asRecord(row?.['days']) ?? {}]
    }),
  )

/** These rows of `market-history`, from the CMS. */
const readSeries = async (
  read: (path: string) => Promise<unknown>,
  series: readonly string[],
): Promise<readonly unknown[]> => {
  const query = new URLSearchParams({
    depth: '0',
    limit: String(series.length),
    'where[series][in]': series.join(','),
  })
  const answer = await read(`/api/market-history?${query.toString()}`)
  return asArray(asRecord(answer)?.['docs']) ?? []
}

/** The rows of `market-history` that a comparison in these currencies needs, from the CMS. */
export const readMarketHistory = (
  read: (path: string) => Promise<unknown>,
  currencies: readonly CurrencyCode[],
): Promise<readonly unknown[]> => readSeries(read, seriesFor(...currencies))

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

/** What one unit of a currency was worth in another on a day, or null when no rate is stored. */
export type FactorOn = (
  from: CurrencyCode,
  to: CurrencyCode,
  day: string,
  longest?: number,
) => number | null

const factorIn =
  (stored: StoredSeries): FactorOn =>
  (from, to, day, longest) => {
    const rateOf = (currency: CurrencyCode): number | null =>
      currency === PIVOT ? 1 : valueOn(stored.get(currencySeries(currency)) ?? {}, day, longest)
    if (from === to) {
      return 1
    }
    const [sold, bought] = [rateOf(from), rateOf(to)]
    return sold === null || bought === null ? null : bought / sold
  }

export const factorOnDay = (rows: readonly unknown[]): FactorOn => factorIn(seriesIn(rows))

/** The part of a return that the same money in an index is measured by. */
export type Measured = Pick<Performance, 'currency' | 'invested' | 'until' | 'yearly' | 'soldOn'>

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
  performance: Measured,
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

/** The same money in each index, from the rows of `market-history`. */
export const indexReturns = (
  rows: readonly unknown[],
  entries: readonly Transaction[],
  performance: Measured,
): readonly IndexReturn[] => {
  const stored = seriesIn(rows)
  const factorOn = factorIn(stored)
  return COMPARED_INDEXES.flatMap(({ series, name, currency }) => {
    const closes = stored.get(series) ?? {}
    const made = inIndex(entries, performance, (day, longest) => {
      const close = valueOn(closes, day, longest)
      const factor = factorOn(currency, performance.currency, day, longest)
      return close === null || factor === null ? null : close * factor
    })
    return made === null ? [] : [{ series, name, ...made }]
  })
}

const currenciesOf = (entries: readonly Transaction[]): readonly CurrencyCode[] => [
  ...new Set(entries.map(({ currency }) => currency)),
]

/**
 * The rate of each day between the currencies of each holding. Null when none has several, and
 * when the rates cannot be read: a return that needs one then says that it is missing.
 */
export const readFactorOn = async (
  read: (path: string) => Promise<unknown>,
  holdings: readonly (readonly CurrencyCode[])[],
): Promise<FactorOn | null> => {
  const mixed = holdings.filter((currencies) => new Set(currencies).size > 1).flat()
  return mixed.length === 0
    ? null
    : await readSeries(read, rateSeriesFor(mixed)).then(factorOnDay, () => null)
}

export interface HoldingReturn {
  readonly read: PerformanceRead
  /** The same money in each index. Empty when there is no return, or no index to compare with. */
  readonly indexes: readonly IndexReturn[]
}

/**
 * What a holding gained, and the same money in each index, with the rates and closes of the CMS.
 * The return stands without the indexes, so a failed read leaves them out.
 */
export const readHoldingReturn = async (
  read: (path: string) => Promise<unknown>,
  entries: readonly Transaction[],
  held: Held,
  today: string,
): Promise<HoldingReturn> => {
  // Without a purchase there is no return, so nothing to convert or to compare.
  const rows = entries.some(({ type }) => type === 'buy')
    ? await readMarketHistory(read, currenciesOf(entries)).catch(() => [])
    : []
  const factorOn = factorOnDay(rows)
  const own = performanceOf(entries, held, today, factorOn)
  return {
    read: own,
    indexes: own.ok
      ? indexReturns(rows, inOneCurrency(entries, factorOn) ?? [], own.performance)
      : [],
  }
}
