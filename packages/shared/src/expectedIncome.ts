import { calendarDay } from './closeDate'
import { roundTo } from './conversion'
import { toCurrencyCode } from './currencies'
import { gainOnCost } from './gain'
import { asFiniteNumber, asNonEmptyString, asRecord } from './json'
import { factorsTo, type HeldMarket, type LedgerTransaction } from './ledgerTransactions'
import { readHistoryRows } from './returnOverTime'
import { pendingSplitOf, type SplitCandidate } from './splits'
import { MS_PER_DAY, utcDay, yearBefore } from './time'
import { isIncome } from './transactions'
import { type CurrencyCode, type HoldingKind, LIABILITY_KIND } from './types'

const CENTS = 2

const PERCENT = 100

const MONTH = 'YYYY-MM'.length

const DAY = 'YYYY-MM-DD'.length

const MONTHS_AHEAD = 12

const YEAR_DAYS = 365

const SUNDAY = 0

const SATURDAY = 6

/** Over which the number of dividends in a year is counted. */
const RHYTHM_YEARS = 3

/**
 * How much nearer than a year the oldest dividend of a round must be, as a part of the usual time
 * between two. Companies move their days by some weeks, and the dividend of the year before must
 * not count beside the one that replaced it.
 */
const ROUND_MARGIN = 0.4

/** How late a dividend may be before the payments count as stopped. */
const LATE_DAYS = 45

/** Every symbol is read again within some nights, unless the source stopped answering for it. */
const OLD_ROW_DAYS = 14

/** What usually pays something, so that silence about it is worth a word. */
const PAYING_KINDS: ReadonlySet<HoldingKind> = new Set(['stock', 'etf', 'fund', 'bond'])

/** Each dividend for one unit of today, by its ex-dividend day. Null when its amount is in doubt. */
export type Payouts = Readonly<Record<string, number | null>>

export interface PayoutHistory {
  readonly currency: CurrencyCode
  readonly payouts: Payouts
  /** When they were last read from the source. */
  readonly readAt: string
}

/** The stored dividends of these symbols, from the CMS, without the daily prices beside them. */
export const readPayouts = async (
  read: (path: string) => Promise<unknown>,
  symbols: readonly string[],
): Promise<ReadonlyMap<string, PayoutHistory>> => {
  const rows = await readHistoryRows(read, symbols, ['symbol', 'currency', 'payouts', 'updatedAt'])
  return new Map(
    rows.flatMap((raw) => {
      const row = asRecord(raw)
      const symbol = asNonEmptyString(row?.['symbol'])
      const currency = toCurrencyCode(String(row?.['currency']))
      const stored = asRecord(row?.['payouts'])
      const readAt = asNonEmptyString(row?.['updatedAt'])
      if (
        symbol === undefined ||
        currency === undefined ||
        stored === undefined ||
        readAt === undefined
      ) {
        return []
      }
      const payouts = Object.fromEntries(
        Object.entries(stored)
          .filter(([day]) => calendarDay(day) !== null)
          .map(([day, amount]) => [day, asFiniteNumber(amount) ?? null]),
      )
      return [[symbol, { currency, payouts, readAt }] as const]
    }),
  )
}

export interface EarningHolding extends SplitCandidate {
  readonly id: number
  readonly name: string
  readonly kind: HoldingKind
  readonly quantity: number
  readonly unitMultiplier: number | null
  readonly costBasis: { readonly amount: number; readonly currency: CurrencyCode | null } | null
}

export interface ExpectedHolding {
  readonly holdingId: number
  readonly name: string
  /** The dividends its symbol paid, or the income the member recorded. */
  readonly basis: 'dividends' | 'recorded'
  /** How many dividends one year has. Null for recorded income. */
  readonly payments: number | null
  /** For one unit over a year, in `currency`. Null for recorded income. */
  readonly perUnit: number | null
  readonly currency: CurrencyCode | null
  /** Over the next twelve months, in the base currency at today's rates and before tax. */
  readonly amount: number
  /** Percent of what the holding is worth now. */
  readonly yieldPct: number | null
  /** Percent of what it cost. */
  readonly yieldOnCostPct: number | null
}

export interface ExpectedDividend {
  readonly holdingId: number
  readonly name: string
  /** About when it goes ex-dividend: a year after the last one. */
  readonly day: string
  readonly amount: number
}

export interface ExpectedIncome {
  readonly currency: CurrencyCode
  readonly total: number
  /** Of the holdings that pay, percent of what they are worth and of what they cost. */
  readonly yieldPct: number | null
  readonly yieldOnCostPct: number | null
  /** This month and the twelve after it. */
  readonly months: readonly { readonly month: string; readonly amount: number }[]
  /**
   * Each dividend from today on, the nearest first. One that is late has no day to name, and
   * recorded income is left out because its day is when the money came.
   */
  readonly dividends: readonly ExpectedDividend[]
  /** The largest amount first. */
  readonly holdings: readonly ExpectedHolding[]
  /** Holdings that usually pay something, and whose income cannot be told. */
  readonly unknown: readonly { readonly holdingId: number; readonly name: string }[]
}

const daysBetween = (from: string, to: string): number =>
  ((calendarDay(to) ?? 0) - (calendarDay(from) ?? 0)) / MS_PER_DAY

/** The dividends of the last full round, or none when the next one is long overdue. */
const lastRound = (payouts: Payouts, today: string): readonly string[] => {
  const days = Object.keys(payouts)
    .filter((day) => day <= today)
    .sort()
  const latest = days.at(-1)
  if (latest === undefined) {
    return []
  }
  const recent = days.filter((day) => daysBetween(day, latest) < RHYTHM_YEARS * YEAR_DAYS)
  const years = daysBetween(recent[0] ?? latest, latest) / YEAR_DAYS
  const inYear = years === 0 ? 1 : Math.max(1, Math.round((recent.length - 1) / years))
  const reach = YEAR_DAYS * (1 - ROUND_MARGIN / inYear)
  const round = days.filter((day) => daysBetween(day, latest) < reach)
  const [first = latest] = round
  const longest = Math.max(
    YEAR_DAYS - daysBetween(first, latest),
    ...round.slice(1).map((day, index) => daysBetween(round[index] ?? day, day)),
  )
  return daysBetween(latest, today) > longest + LATE_DAYS ? [] : round
}

interface Expected {
  readonly day: string
  readonly amount: number
}

/**
 * The same date a year later. No share goes ex-dividend at a weekend, so from there it moves to the
 * nearest weekday of the same month, which keeps every month of a monthly dividend.
 */
const yearLater = (day: string): string => {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number)
  const lastDate = new Date(Date.UTC(year + 1, month, 0)).getUTCDate()
  const same = Math.min(date, lastDate)
  const weekday = new Date(Date.UTC(year + 1, month - 1, same)).getUTCDay()
  const nearest = weekday === SATURDAY ? [-1, 2] : weekday === SUNDAY ? [1, -2] : [0]
  const move = nearest.find((days) => same + days >= 1 && same + days <= lastDate) ?? 0
  return utcDay(Date.UTC(year + 1, month - 1, same + move))
}

/** The same a year later, and not before today for one that is late. */
const again = (day: string, today: string): string => {
  const next = yearLater(day)
  return next < today ? today : next
}

const monthsFrom = (today: string): readonly string[] =>
  Array.from({ length: MONTHS_AHEAD + 1 }, (_, ahead) => {
    const [year = 0, month = 1] = today.split('-').map(Number)
    return utcDay(new Date(Date.UTC(year, month - 1 + ahead, 1))).slice(0, MONTH)
  })

const sumOfAmounts = (rows: readonly { readonly amount: number }[]): number =>
  rows.reduce((sum, { amount }) => sum + amount, 0)

type HoldingRead =
  | {
      readonly row: ExpectedHolding
      readonly payments: readonly Expected[]
      readonly dividends: readonly Expected[]
      readonly value: number | null
      readonly cost: number | null
    }
  | 'unknown'
  | 'none'

/**
 * What the holdings would bring in the next twelve months if each one paid as it did in its last
 * full year, for the units held now. It is an estimate from the past, before tax: a company can
 * change or stop its dividend. A holding without known dividends counts with the income that the
 * member recorded for it in the last twelve months.
 */
export const expectedIncome = (
  holdings: readonly EarningHolding[],
  received: readonly LedgerTransaction[],
  market: HeldMarket,
  payouts: ReadonlyMap<string, PayoutHistory>,
  today: string,
): ExpectedIncome => {
  const { baseCurrency, holdings: valued } = market.breakdown
  const factorOf = factorsTo(market.fxRates, baseCurrency)
  const yearAgo = yearBefore(today)

  const recordedFor = (id: number): readonly Expected[] | null => {
    const converted = received
      .filter(
        ({ holdingId, type, day }) =>
          holdingId === id && isIncome(type) && day > yearAgo && day <= today,
      )
      .map(({ day, amount, currency }) => {
        const factor = factorOf(currency)
        return factor === null ? null : { day: again(day, today), amount: amount * factor }
      })
    const known = converted.filter((entry) => entry !== null)
    return known.length === converted.length ? known : null
  }

  /** What its symbol paid in its last year, or why that says nothing. */
  const paidBy = (holding: EarningHolding) => {
    const { symbol, valuation } = holding
    if (symbol === null || valuation !== 'price-feed') {
      return 'unknown'
    }
    const history = payouts.get(symbol)
    const factor = history === undefined ? null : factorOf(history.currency)
    if (
      history === undefined ||
      factor === null ||
      daysBetween(history.readAt.slice(0, DAY), today) > OLD_ROW_DAYS ||
      // The stored dividends are for one unit of the night they were read.
      (market.splits.get(symbol)?.at ?? '') > history.readAt ||
      pendingSplitOf(holding, market.splits) !== undefined
    ) {
      return 'unknown'
    }
    if (Object.keys(history.payouts).length === 0) {
      return 'never'
    }
    const round = lastRound(history.payouts, today)
    const dividends = round.flatMap((day) => {
      const amount = history.payouts[day] ?? null
      return amount === null ? [] : [{ day, amount }]
    })
    if (dividends.length < round.length) {
      return 'unknown'
    }
    return round.length === 0 ? 'stopped' : { dividends, factor, currency: history.currency }
  }

  const read = (holding: EarningHolding): HoldingRead => {
    const valuation = valued.find(({ holdingId }) => holdingId === holding.id)
    const gain = gainOnCost(holding.costBasis, valuation, baseCurrency)
    const cost = gain === null ? null : gain.base.cost
    const value = valuation?.value ?? null

    const answer = (
      expected: readonly Expected[],
      about: Pick<ExpectedHolding, 'basis' | 'payments' | 'perUnit' | 'currency'>,
      dividends: readonly Expected[] = [],
    ): HoldingRead => {
      const amount = sumOfAmounts(expected)
      const row = {
        holdingId: holding.id,
        name: holding.name,
        ...about,
        amount: roundTo(amount, CENTS),
        yieldPct: value !== null && value > 0 ? (amount / value) * PERCENT : null,
        yieldOnCostPct: cost === null ? null : (amount / cost) * PERCENT,
      }
      return { row, payments: expected, dividends, value, cost }
    }

    const paid = paidBy(holding)
    if (paid === 'stopped') {
      // What the member received before says nothing about next year.
      return 'none'
    }
    if (typeof paid === 'object') {
      const { dividends, factor, currency } = paid
      const units = holding.quantity * (holding.unitMultiplier ?? 1)
      const inBase = dividends.map(({ day, amount }) => ({ day, amount: amount * units * factor }))
      return answer(
        inBase.map(({ day, amount }) => ({ day: again(day, today), amount })),
        {
          basis: 'dividends',
          payments: dividends.length,
          perUnit: sumOfAmounts(dividends),
          currency,
        },
        inBase
          .map(({ day, amount }) => ({ day: yearLater(day), amount }))
          .filter(({ day }) => day >= today),
      )
    }
    const recorded = recordedFor(holding.id)
    if (recorded === null) {
      return 'unknown'
    }
    if (recorded.length > 0) {
      return answer(recorded, { basis: 'recorded', payments: null, perUnit: null, currency: null })
    }
    return paid === 'unknown' && PAYING_KINDS.has(holding.kind) ? 'unknown' : 'none'
  }

  const open = holdings.filter(
    ({ closedAt, kind, lifecycle }) =>
      closedAt === null && kind !== LIABILITY_KIND && lifecycle !== 'delisted',
  )
  const reads = open.map((holding) => ({ holding, result: read(holding) }))
  const paying = reads.flatMap(({ result }) => (typeof result === 'object' ? [result] : []))
  const payments = paying.flatMap((one) => one.payments)
  const shareOf = (part: 'value' | 'cost'): number | null => {
    const known = paying.filter((one) => (one[part] ?? 0) > 0)
    const whole = known.reduce((sum, one) => sum + (one[part] ?? 0), 0)
    return whole > 0 ? (sumOfAmounts(known.map(({ row }) => row)) / whole) * PERCENT : null
  }
  return {
    currency: baseCurrency,
    total: roundTo(sumOfAmounts(payments), CENTS),
    yieldPct: shareOf('value'),
    yieldOnCostPct: shareOf('cost'),
    months: monthsFrom(today).map((month) => ({
      month,
      amount: roundTo(sumOfAmounts(payments.filter(({ day }) => day.startsWith(month))), CENTS),
    })),
    dividends: paying
      .flatMap(({ row: { holdingId, name }, dividends }) =>
        dividends.map(({ day, amount }) => ({
          holdingId,
          name,
          day,
          amount: roundTo(amount, CENTS),
        })),
      )
      .sort((left, right) => left.day.localeCompare(right.day)),
    holdings: paying.map(({ row }) => row).sort((left, right) => right.amount - left.amount),
    unknown: reads.flatMap(({ holding, result }) =>
      result === 'unknown' ? [{ holdingId: holding.id, name: holding.name }] : [],
    ),
  }
}

/** The same, with the dividends from the CMS. */
export const readExpectedIncome = async (
  read: (path: string) => Promise<unknown>,
  holdings: readonly EarningHolding[],
  received: readonly LedgerTransaction[],
  market: HeldMarket,
  today: string,
): Promise<ExpectedIncome> => {
  const symbols = holdings.flatMap(({ symbol, valuation, closedAt }) =>
    symbol !== null && valuation === 'price-feed' && closedAt === null ? [symbol] : [],
  )
  return expectedIncome(holdings, received, market, await readPayouts(read, symbols), today)
}

/** How far a company may move its day for an event to still be about the same dividend. */
const SAME_DIVIDEND_DAYS = 45

/** A day the member has as an event, for a holding. */
export interface AnnouncedDividend {
  readonly holdingId: number
  readonly day: string
}

const distance = (left: string, right: string): number => Math.abs(daysBetween(left, right))

/**
 * Without the ones the member already has in the calendar. Each event stands for the nearest, unless
 * that is further than half the usual time between two: then it is about one that is late.
 */
export function withoutAnnounced(
  { dividends, holdings }: Pick<ExpectedIncome, 'dividends' | 'holdings'>,
  announced: readonly AnnouncedDividend[],
): readonly ExpectedDividend[] {
  const inYear = new Map(holdings.map(({ holdingId, payments }) => [holdingId, payments ?? 1]))
  return announced.reduce((left, { holdingId, day }) => {
    const reach = Math.min(SAME_DIVIDEND_DAYS, YEAR_DAYS / (inYear.get(holdingId) ?? 1) / 2)
    const [nearest] = left
      .filter((one) => one.holdingId === holdingId && distance(one.day, day) <= reach)
      .sort((one, other) => distance(one.day, day) - distance(other.day, day))
    return nearest === undefined ? left : left.filter((one) => one !== nearest)
  }, dividends)
}
