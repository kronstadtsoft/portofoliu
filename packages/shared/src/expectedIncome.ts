import { chunks } from './chunks'
import { calendarDay } from './closeDate'
import { roundTo } from './conversion'
import { toCurrencyCode } from './currencies'
import { gainOnCost } from './gain'
import { asArray, asFiniteNumber, asNonEmptyString, asRecord } from './json'
import { factorsTo, type HeldMarket, type LedgerTransaction } from './ledgerTransactions'
import { SYMBOLS_PER_READ } from './returnOverTime'
import { pendingSplitOf, type SplitCandidate } from './splits'
import { MS_PER_DAY, utcDay } from './time'
import { isIncome } from './transactions'
import { type CurrencyCode, type HoldingKind, LIABILITY_KIND } from './types'

const CENTS = 2

const PERCENT = 100

const MONTH = 'YYYY-MM'.length

const MONTHS_AHEAD = 12

const YEAR_DAYS = 365

/**
 * How far back from the latest one the dividends of the same year reach. It is short of a year, so
 * that the one of a year before is not counted as well when it came some weeks later in its year.
 */
const ROUND_DAYS = 310

/** The same for monthly dividends: the first of twelve is eleven months before the last. */
const MONTHLY_ROUND_DAYS = 340

const MONTHLY_FROM = 11

/** How late a dividend may be before the payments count as stopped. */
const LATE_DAYS = 45

/** Each dividend for one unit of today, by its ex-dividend day. Null when its amount is in doubt. */
export type Payouts = Readonly<Record<string, number | null>>

export interface PayoutHistory {
  readonly currency: CurrencyCode
  readonly payouts: Payouts
}

/** The stored dividends of these symbols, from the CMS, without the daily prices beside them. */
export const readPayouts = async (
  read: (path: string) => Promise<unknown>,
  symbols: readonly string[],
): Promise<ReadonlyMap<string, PayoutHistory>> => {
  const answers = await Promise.all(
    chunks([...new Set(symbols)], SYMBOLS_PER_READ).map((batch) =>
      read(
        `/api/price-history?${new URLSearchParams({
          depth: '0',
          limit: String(batch.length),
          'select[symbol]': 'true',
          'select[currency]': 'true',
          'select[payouts]': 'true',
          'where[symbol][in]': batch.join(','),
        }).toString()}`,
      ),
    ),
  )
  return new Map(
    answers.flatMap((answer) =>
      (asArray(asRecord(answer)?.['docs']) ?? []).flatMap((raw) => {
        const row = asRecord(raw)
        const symbol = asNonEmptyString(row?.['symbol'])
        const currency = toCurrencyCode(String(row?.['currency']))
        const stored = asRecord(row?.['payouts'])
        if (symbol === undefined || currency === undefined || stored === undefined) {
          return []
        }
        const payouts = Object.fromEntries(
          Object.entries(stored)
            .filter(([day]) => calendarDay(day) !== null)
            .map(([day, amount]) => [day, asFiniteNumber(amount) ?? null]),
        )
        return [[symbol, { currency, payouts }] as const]
      }),
    ),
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

export interface ExpectedIncome {
  readonly currency: CurrencyCode
  readonly total: number
  /** Of the holdings that pay, percent of what they are worth and of what they cost. */
  readonly yieldPct: number | null
  readonly yieldOnCostPct: number | null
  /** This month and the twelve after it. */
  readonly months: readonly { readonly month: string; readonly amount: number }[]
  /** The largest amount first. */
  readonly holdings: readonly ExpectedHolding[]
  /** Holdings whose income cannot be told: no known dividends or exchange rate, or a split to answer. */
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
  const within = (reach: number) => days.filter((day) => daysBetween(day, latest) < reach)
  const wide = within(MONTHLY_ROUND_DAYS)
  const round = wide.length >= MONTHLY_FROM ? wide : within(ROUND_DAYS)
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

/** The same a year later, and not before today for one that is late. */
const again = (day: string, today: string): string => {
  const next = utcDay((calendarDay(day) ?? 0) + YEAR_DAYS * MS_PER_DAY)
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
  const yearAgo = utcDay((calendarDay(today) ?? 0) - YEAR_DAYS * MS_PER_DAY)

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

  const read = (holding: EarningHolding): HoldingRead => {
    const valuation = valued.find(({ holdingId }) => holdingId === holding.id)
    const gain = gainOnCost(holding.costBasis, valuation, baseCurrency)
    const cost = gain === null ? null : gain.base.cost
    const value = valuation?.value ?? null
    const isFollowed = holding.valuation === 'price-feed' && holding.symbol !== null
    const history = isFollowed ? payouts.get(holding.symbol ?? '') : undefined
    const round = history === undefined ? [] : lastRound(history.payouts, today)
    const perUnit = round.map((day) => ({ day, amount: history?.payouts[day] ?? null }))
    const factor = history === undefined ? null : factorOf(history.currency)
    // Until a split is answered, the units are old ones and the dividends are for new ones.
    const isKnown =
      history !== undefined &&
      factor !== null &&
      perUnit.every(({ amount }) => amount !== null) &&
      pendingSplitOf(holding, market.splits) === undefined

    const answer = (
      expected: readonly Expected[],
      about: Pick<ExpectedHolding, 'basis' | 'payments' | 'perUnit' | 'currency'>,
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
      return { row, payments: expected, value, cost }
    }

    if (isKnown && round.length > 0) {
      const units = holding.quantity * (holding.unitMultiplier ?? 1)
      return answer(
        perUnit.map(({ day, amount }) => ({
          day: again(day, today),
          amount: (amount ?? 0) * units * factor,
        })),
        {
          basis: 'dividends',
          payments: round.length,
          perUnit: perUnit.reduce((sum, { amount }) => sum + (amount ?? 0), 0),
          currency: history.currency,
        },
      )
    }
    if (isKnown && Object.keys(history.payouts).length > 0) {
      // It paid once and stopped, so what the member received before says nothing about next year.
      return 'none'
    }
    const recorded = recordedFor(holding.id)
    if (recorded === null || (recorded.length === 0 && isFollowed && !isKnown)) {
      return 'unknown'
    }
    return recorded.length === 0
      ? 'none'
      : answer(recorded, { basis: 'recorded', payments: null, perUnit: null, currency: null })
  }

  const open = holdings.filter(({ closedAt, kind }) => closedAt === null && kind !== LIABILITY_KIND)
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
