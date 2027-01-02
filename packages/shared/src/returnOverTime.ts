import { chunks } from './chunks'
import { calendarDay } from './closeDate'
import { toCurrencyCode } from './currencies'
import {
  COMPARED_INDEXES,
  type ComparedIndex,
  type FactorOn,
  LAST_CLOSE_DAYS,
  seriesIn,
  valueOn,
} from './indexReturn'
import { asArray, asFiniteNumber, asNonEmptyString, asRecord } from './json'
import { MS_PER_DAY, utcDay } from './time'
import { isTrade, type Transaction } from './transactions'
import type { CurrencyCode } from './types'

const PERCENT = 100

const DAYS_PER_YEAR = 365.25

/** Over one year and a leap day, a return is also stated per year. */
const YEARLY_FROM_DAYS = 367

const MONTHS_PER_YEAR = 12

/**
 * How far the price of one trade may be from the close of its day, and the middle one of all the
 * trades of a holding. Farther than this the units are not those of today, as when a split after
 * the last sale is not known, or nothing was paid. One trade can be far off for its fee alone.
 */
const LOWEST_PRICE_RATIO = 0.7

const LOWEST_USUAL_RATIO = 0.85

/** What is left of the units after a split and a sale of all of them, by rounding alone. */
const UNITS_SLACK = 1e-7

/** The same for each unit sold: a sum of many digits is less exact, but never by a whole coin. */
const UNITS_SLACK_EACH = 1e-12

/** Money between a sale and the next purchase. After a longer break the figures start over. */
const LONGEST_BREAK_DAYS = 10

/** The CMS adds a filter of its own as long as this one, and D1 takes 100 values in all. */
const SYMBOLS_PER_READ = 25

/** The spans a return is stated over, the shortest first. */
export const RETURN_PERIODS = [
  { key: '1m', label: '1 month', months: 1 },
  { key: '3m', label: '3 months', months: 3 },
  { key: 'ytd', label: 'This year', months: null },
  { key: '1y', label: '1 year', months: MONTHS_PER_YEAR },
  { key: '3y', label: '3 years', months: 3 * MONTHS_PER_YEAR },
  { key: '5y', label: '5 years', months: 5 * MONTHS_PER_YEAR },
  { key: 'all', label: 'From the start', months: null },
] as const satisfies readonly {
  readonly key: string
  readonly label: string
  readonly months: number | null
}[]

export type ReturnPeriodKey = (typeof RETURN_PERIODS)[number]['key']

/** The daily closes of one symbol, for one unit of today and without dividends. */
export interface PriceHistory {
  readonly currency: CurrencyCode
  readonly days: Readonly<Record<string, unknown>>
}

export type PriceHistories = ReadonlyMap<string, PriceHistory>

export const priceHistoriesIn = (rows: readonly unknown[]): PriceHistories =>
  new Map(
    rows.flatMap((raw) => {
      const row = asRecord(raw)
      const symbol = asNonEmptyString(row?.['symbol'])
      const currency = toCurrencyCode(String(row?.['currency']))
      const days = asRecord(row?.['days'])
      return symbol === undefined || currency === undefined || days === undefined
        ? []
        : [[symbol, { currency, days }] as const]
    }),
  )

/** The stored rows of these symbols, with the fields named, from the CMS. */
export const readHistoryRows = async (
  read: (path: string) => Promise<unknown>,
  symbols: readonly string[],
  fields: readonly string[],
): Promise<readonly unknown[]> => {
  const selected = Object.fromEntries(fields.map((field) => [`select[${field}]`, 'true']))
  const answers = await Promise.all(
    chunks([...new Set(symbols)], SYMBOLS_PER_READ).map((batch) =>
      read(
        `/api/price-history?${new URLSearchParams({
          depth: '0',
          limit: String(batch.length),
          ...selected,
          'where[symbol][in]': batch.join(','),
        }).toString()}`,
      ),
    ),
  )
  return answers.flatMap((answer) => asArray(asRecord(answer)?.['docs']) ?? [])
}

/** The stored daily prices of these symbols. */
export const readPriceHistories = async (
  read: (path: string) => Promise<unknown>,
  symbols: readonly string[],
): Promise<PriceHistories> =>
  priceHistoriesIn(await readHistoryRows(read, symbols, ['symbol', 'currency', 'days']))

/** A holding whose own return is stated, as its daily value needs it. */
export interface DailyPart {
  readonly holdingId: number
  readonly name: string
  readonly symbol: string | null
  /** What the price of one unit is multiplied by. */
  readonly multiplier: number
  /** In the base currency, and in the units that are held now. */
  readonly entries: readonly Transaction[]
  /** What is held is worth today, in the base currency. */
  readonly value: number
}

export interface PeriodRate {
  /** Percent over the whole period. */
  readonly total: number
  /** Percent per year, or null for a period of about a year or less. */
  readonly perYear: number | null
}

export interface ReturnPeriod extends PeriodRate {
  readonly key: ReturnPeriodKey
  /** The day whose close the period starts from. */
  readonly since: string
  readonly indexes: readonly (PeriodRate & {
    readonly series: ComparedIndex['series']
    readonly name: string
  })[]
}

export interface ReturnOverTime {
  readonly holdings: number
  /** Holdings that have a return of their own, and no daily prices to follow it with. */
  readonly withoutPrices: readonly { readonly holdingId: number; readonly name: string }[]
  /** Empty when no holding has daily prices. */
  readonly periods: readonly ReturnPeriod[]
  /** The last day of the figures: today, or the day the last of them was sold. */
  readonly until: string | null
  readonly days: readonly string[]
  /** What one unit of money at the start had become by each day. */
  readonly levels: readonly number[]
  /** The same for each index, from the first day it has a value for. */
  readonly indexes: readonly {
    readonly series: ComparedIndex['series']
    readonly name: string
    readonly levels: readonly (number | null)[]
  }[]
}

/** Every calendar day from one to another, both included. */
const daysFrom = (first: string, last: string): readonly string[] => {
  const start = calendarDay(first) ?? 0
  const count = Math.max(0, Math.round(((calendarDay(last) ?? 0) - start) / MS_PER_DAY)) + 1
  return Array.from({ length: count }, (_, index) => utcDay(start + index * MS_PER_DAY))
}

/** The value of each day, or the last one before it. Null until the series starts. */
const carried = (
  days: readonly string[],
  series: Readonly<Record<string, unknown>>,
): readonly (number | null)[] => {
  let last = valueOn(series, days[0] ?? '')
  return days.map((day) => {
    const value = asFiniteNumber(series[day])
    if (value !== undefined && value > 0) {
      last = value
    }
    return last
  })
}

/** The rate of each day from one currency to another, read once for each currency. */
const ratesFor = (days: readonly string[], factorOn: FactorOn, to: CurrencyCode) => {
  const read = new Map<CurrencyCode, readonly (number | null)[]>()
  return (from: CurrencyCode): readonly (number | null)[] => {
    const known = read.get(from)
    if (known !== undefined) {
      return known
    }
    let last: number | null = null
    const rates = days.map((day) => {
      last = factorOn(from, to, day) ?? last
      return last
    })
    read.set(from, rates)
    return rates
  }
}

const times = (left: number | null | undefined, right: number | null | undefined) =>
  left === null || left === undefined || right === null || right === undefined ? null : left * right

const isNear = (ratio: number, lowest: number): boolean => ratio >= lowest && ratio <= 1 / lowest

/** Whether the closes are for the units of the trades: they were made near the price of their day. */
const isPricedLike = (
  { entries }: DailyPart,
  closes: readonly (number | null)[],
  at: (day: string) => number,
): boolean => {
  const ratios = entries
    .filter(({ type }) => isTrade(type))
    .map(({ day, quantity, amount }) => {
      const close = closes[at(day)] ?? null
      return close === null || !quantity ? 0 : amount / (quantity * close)
    })
    .sort((left, right) => left - right)
  const middle = ratios[Math.floor(ratios.length / 2)] ?? 0
  return (
    ratios.every((ratio) => isNear(ratio, LOWEST_PRICE_RATIO)) && isNear(middle, LOWEST_USUAL_RATIO)
  )
}

interface DayFlow {
  bought: number
  /** Received for units that were already held when the day began. */
  soldFromBefore: number
  soldSameDay: number
  /** Income, less fees. */
  income: number
}

/** The money of all the followed holdings, day by day. */
interface Course {
  readonly values: number[]
  readonly flows: DayFlow[]
  /** Whether anything was held at some time of the day. */
  readonly held: boolean[]
}

const courseOf = (count: number): Course => ({
  values: new Array<number>(count).fill(0),
  flows: Array.from({ length: count }, () => ({
    bought: 0,
    soldFromBefore: 0,
    soldSameDay: 0,
    income: 0,
  })),
  held: new Array<boolean>(count).fill(false),
})

interface TradedDay {
  bought: number
  boughtUnits: number
  sold: number
  soldUnits: number
}

const tradesByDay = (
  entries: readonly Transaction[],
  at: (day: string) => number,
): ReadonlyMap<number, TradedDay> => {
  const days = new Map<number, TradedDay>()
  for (const { type, day, quantity, amount } of entries) {
    if (isTrade(type)) {
      const index = at(day)
      const of = days.get(index) ?? { bought: 0, boughtUnits: 0, sold: 0, soldUnits: 0 }
      const units = quantity ?? 0
      days.set(
        index,
        type === 'buy'
          ? { ...of, bought: of.bought + amount, boughtUnits: of.boughtUnits + units }
          : { ...of, sold: of.sold + amount, soldUnits: of.soldUnits + units },
      )
    }
  }
  return days
}

/**
 * Adds one holding to the course of all. Income that arrives, or a fee that is paid, once nothing
 * is held counts on the last day something was: it is what those units earned, and set against
 * what is left of the other holdings it would move the return of those.
 */
const follow = (
  course: Course,
  part: DailyPart,
  closes: readonly (number | null)[],
  at: (day: string) => number,
): void => {
  const { values, flows, held } = course
  const last = values.length - 1
  const traded = tradesByDay(part.entries, at)
  const heldOn = new Array<number>(values.length).fill(-1)
  let units = 0
  let lastHeld = -1
  for (let index = 0; index <= last; index += 1) {
    const day = traded.get(index)
    const flow = flows[index]
    if (day !== undefined && flow !== undefined) {
      const fromBefore = day.soldUnits === 0 ? 0 : Math.min(1, units / day.soldUnits) * day.sold
      flow.bought += day.bought
      flow.soldFromBefore += fromBefore
      flow.soldSameDay += day.sold - fromBefore
      units += day.boughtUnits - day.soldUnits
      units = units <= UNITS_SLACK + UNITS_SLACK_EACH * day.soldUnits ? 0 : units
    }
    if (units > 0 || day !== undefined) {
      lastHeld = index
      held[index] = true
    }
    heldOn[index] = lastHeld
    // Today it is the value that the rest of the page states.
    values[index] =
      (values[index] ?? 0) + (index === last ? part.value : units * (closes[index] ?? 0))
  }
  const first = heldOn.findIndex((index) => index >= 0)
  for (const { type, day, amount } of part.entries) {
    const flow = flows[heldOn[at(day)] ?? -1] ?? flows[first]
    if (!isTrade(type) && flow !== undefined) {
      flow.income += type === 'fee' ? -amount : amount
    }
  }
}

/**
 * How much one unit of money grows. The purchases of a day count from its start and its sales and
 * income at its end, so that money put in or taken out changes no return. What one holding was
 * sold for and another bought with on the same day was neither.
 */
const levelsOf = ({ values, flows }: Course): readonly number[] => {
  let level = 1
  return values.map((value, index) => {
    const { bought = 0, soldFromBefore = 0, soldSameDay = 0, income = 0 } = flows[index] ?? {}
    const moved = Math.min(bought, soldFromBefore)
    const before = (values[index - 1] ?? 0) + bought - moved
    if (before > 0) {
      level *= Math.max(0, value + soldFromBefore + soldSameDay - moved + income) / before
    }
    return level
  })
}

/** The first and last day of the latest stretch in which something was held, short breaks aside. */
const latestStretch = (held: readonly boolean[]): readonly [number, number] => {
  const end = held.lastIndexOf(true)
  let start = end
  for (let index = end; index >= 0 && start - index <= LONGEST_BREAK_DAYS; index -= 1) {
    if (held[index] === true) {
      start = index
    }
  }
  return [start, end]
}

const rateOver = (from: number, to: number, days: number): PeriodRate => {
  const grown = to / from
  return {
    total: (grown - 1) * PERCENT,
    perYear: days < YEARLY_FROM_DAYS ? null : (grown ** (DAYS_PER_YEAR / days) - 1) * PERCENT,
  }
}

/** The same day some months before, or the last day of a shorter month. */
const monthsBefore = (day: string, months: number): string => {
  const date = new Date(calendarDay(day) ?? 0)
  const wanted = date.getUTCDate()
  date.setUTCDate(1)
  date.setUTCMonth(date.getUTCMonth() - months)
  const longest = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
  date.setUTCDate(Math.min(wanted, longest))
  return utcDay(date)
}

const startOf = (
  { key, months }: (typeof RETURN_PERIODS)[number],
  first: string,
  today: string,
): string => {
  if (months !== null) {
    return monthsBefore(today, months)
  }
  return key === 'all' ? first : `${Number(today.slice(0, 4)) - 1}-12-31`
}

const periodsOf = (
  { days, levels, indexes }: Pick<ReturnOverTime, 'days' | 'levels' | 'indexes'>,
  today: string,
): readonly ReturnPeriod[] => {
  const [first = today] = days
  const last = days.length - 1
  return RETURN_PERIODS.flatMap((period) => {
    const since = startOf(period, first, today)
    const from = days.indexOf(since)
    const start = levels[from]
    const end = levels[last]
    // Once everything is sold there is no last month to speak of, only the whole.
    const isOver = today !== days[last] && period.key !== 'all'
    if (start === undefined || end === undefined || start <= 0 || from === last || isOver) {
      return []
    }
    return [
      {
        key: period.key,
        since,
        ...rateOver(start, end, last - from),
        indexes: indexes.flatMap(({ series, name, levels: own }) => {
          const [before, after] = [own[from] ?? null, own[last] ?? null]
          return before === null || after === null
            ? []
            : [{ series, name, ...rateOver(before, after, last - from) }]
        }),
      },
    ]
  })
}

/**
 * The time-weighted return of the holdings that have daily prices, and of each index over the same
 * days. It says how the investments did, whatever the member paid in or took out on the way.
 */
export const returnOverTime = (
  parts: readonly DailyPart[],
  prices: PriceHistories,
  market: {
    readonly rows: readonly unknown[]
    readonly factorOn: FactorOn
    readonly currency: CurrencyCode
    readonly today: string
  },
): ReturnOverTime => {
  const { rows, factorOn, currency, today } = market
  const withoutPrices: ReturnOverTime['withoutPrices'][number][] = []
  const leaveOut = ({ holdingId, name }: DailyPart): void => {
    withoutPrices.push({ holdingId, name })
  }
  const priced = parts.flatMap((part) => {
    const history = part.symbol === null ? undefined : prices.get(part.symbol)
    if (history === undefined) {
      leaveOut(part)
      return []
    }
    return [{ part, history }]
  })
  const [bought = today] = priced.flatMap(({ part }) => part.entries.map(({ day }) => day)).sort()
  // The day before the first purchase, when nothing had been gained or lost.
  const every = daysFrom(utcDay((calendarDay(bought) ?? 0) - MS_PER_DAY), today)
  const places = new Map(every.map((day, index) => [day, index]))
  const at = (day: string): number => places.get(day) ?? every.length - 1
  const rateOn = ratesFor(every, factorOn, currency)
  const course = courseOf(every.length)
  let holdings = 0
  for (const { part, history } of priced) {
    const rates = rateOn(history.currency)
    const closes = carried(every, history.days).map((close, index) =>
      times(times(close, rates[index]), part.multiplier),
    )
    // Past the last close, days or months of change would all land on today.
    const traded = part.entries.filter(({ type }) => isTrade(type)).map(({ day }) => day)
    const end = part.value > 0 ? today : (traded.sort().at(-1) ?? today)
    const isFresh =
      valueOn(history.days, end) !== null && factorOn(history.currency, currency, end) !== null
    if (isFresh && isPricedLike(part, closes, at)) {
      follow(course, part, closes, at)
      holdings += 1
    } else {
      leaveOut(part)
    }
  }
  if (holdings === 0) {
    return {
      holdings,
      withoutPrices,
      periods: [],
      until: null,
      days: [],
      levels: [],
      indexes: [],
    }
  }
  const [from, end] = latestStretch(course.held)
  const days = every.slice(Math.max(0, from - 1), end + 1)
  const until = every[end] ?? today
  const stored = seriesIn(rows)
  const shown = {
    until,
    days,
    levels: levelsOf(course).slice(Math.max(0, from - 1), end + 1),
    indexes: COMPARED_INDEXES.flatMap(({ series, name, currency: quoted }) => {
      const closes = stored.get(series) ?? {}
      if (
        valueOn(closes, until, LAST_CLOSE_DAYS) === null ||
        factorOn(quoted, currency, until, LAST_CLOSE_DAYS) === null
      ) {
        return []
      }
      const rates = rateOn(quoted).slice(Math.max(0, from - 1), end + 1)
      const levels = carried(days, closes).map((close, index) => times(close, rates[index]))
      return [{ series, name, levels }]
    }),
  }
  return { holdings, withoutPrices, periods: periodsOf(shown, today), ...shown }
}

export interface TrendDay {
  readonly day: string
  /** Percent since the start of the period. */
  readonly own: number
  readonly index: number | null
}

/**
 * One period as a line, in percent from its start, with an index beside it. Long periods keep
 * about `most` evenly spaced days, the last one always among them.
 */
export const trendOf = (
  { days, levels, indexes }: Pick<ReturnOverTime, 'days' | 'levels' | 'indexes'>,
  since: string,
  series: string,
  most: number,
): readonly TrendDay[] => {
  const from = days.indexOf(since)
  const start = levels[from]
  if (start === undefined || start <= 0) {
    return []
  }
  const compared = indexes.find((index) => index.series === series)?.levels
  const compareFrom = compared?.[from] ?? null
  const last = days.length - 1
  const step = Math.max(1, Math.ceil((last - from) / most))
  return days.flatMap((day, index) => {
    if (index < from || (index > from && (last - index) % step !== 0)) {
      return []
    }
    const level = compared?.[index] ?? null
    return [
      {
        day,
        own: ((levels[index] ?? start) / start - 1) * PERCENT,
        index: level === null || compareFrom === null ? null : (level / compareFrom - 1) * PERCENT,
      },
    ]
  })
}

/** Enough for a smooth line on a wide screen. */
const TREND_DAYS = 260

/**
 * The period and index that were asked for, or else a year and the first index. The days of the
 * other periods stay behind: ten years of them are most of a megabyte.
 */
export const shownOverTime = (
  overTime: ReturnOverTime | null,
  asked: Pick<URLSearchParams, 'get'>,
) => {
  if (overTime === null) {
    return null
  }
  const { holdings, withoutPrices, periods, indexes, until } = overTime
  const period =
    periods.find(({ key }) => key === asked.get('period')) ??
    periods.find(({ key }) => key === '1y') ??
    periods.at(-1)
  const compared = indexes.find(({ series }) => series === asked.get('index')) ?? indexes[0] ?? null
  return {
    holdings,
    withoutPrices,
    periods,
    until: periods.length > 0 && periods.every(({ key }) => key === 'all') ? until : null,
    indexes: indexes.map(({ series, name }) => ({ series, name })),
    period: period?.key ?? null,
    index: compared?.series ?? null,
    trend:
      period === undefined
        ? []
        : trendOf(overTime, period.since, compared?.series ?? '', TREND_DAYS),
  }
}

export type ShownOverTime = NonNullable<ReturnType<typeof shownOverTime>>
