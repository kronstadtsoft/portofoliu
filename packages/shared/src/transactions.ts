import { calendarDay } from './closeDate'
import { roundTo } from './conversion'
import type { FactorOn } from './indexReturn'
import type { StockSplit } from './market'
import { MS_PER_DAY, utcDay } from './time'
import type { CurrencyCode } from './types'

const DAYS_PER_YEAR = 365.25

const PERCENT = 100

const CENTS = 2

const QUANTITY_DIGITS = 10

/** Far below any unit a member can hold, and above what adding decimals in binary loses. */
const QUANTITY_SLACK = 1e-9

/** A quantity is rounded to eight decimals when a split is applied to it. */
const SPLIT_SLACK = 1e-7

export const TRANSACTION_TYPES = ['buy', 'sell', 'dividend', 'interest', 'fee'] as const

export type TransactionType = (typeof TRANSACTION_TYPES)[number]

export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  buy: 'Buy',
  sell: 'Sell',
  dividend: 'Dividend',
  interest: 'Interest',
  fee: 'Fee',
}

export type TradeType = 'buy' | 'sell'

export const isTrade = (type: TransactionType): type is TradeType =>
  type === 'buy' || type === 'sell'

export const isIncome = (type: TransactionType): boolean =>
  type === 'dividend' || type === 'interest'

export interface Paid {
  readonly amount: number
  readonly currency: CurrencyCode
}

/** A dated entry on one holding. A buy's amount includes its fees; a sell's is after them. */
export interface Transaction {
  readonly id: number
  readonly type: TransactionType
  /** The day, as YYYY-MM-DD. */
  readonly day: string
  /** The units traded, or null for an entry that is not a trade. */
  readonly quantity: number | null
  readonly amount: number
  readonly currency: CurrencyCode
}

export interface Position {
  readonly quantity: number
  readonly cost: Paid | null
}

export type TradeProblem = 'too-many' | 'currency'

export interface Trade extends Paid {
  readonly type: TradeType
  readonly quantity: number
}

/** What the units sold cost, at the average cost of the units held. */
const averageCost = (cost: number, sold: number, held: number): number =>
  sold >= held ? cost : (cost * sold) / held

/**
 * What is held after a trade. A cost that was not known before a buy stays unknown, because the
 * cost of the new units alone would read as the cost of all of them.
 */
export const positionAfter = (
  { quantity: held, cost }: Position,
  trade: Trade,
): Position | TradeProblem => {
  const { type, quantity, amount, currency } = trade
  if (type === 'buy') {
    const total = roundTo(held + quantity, QUANTITY_DIGITS)
    if (held <= QUANTITY_SLACK) {
      return { quantity: total, cost: { amount, currency } }
    }
    if (cost === null) {
      return { quantity: total, cost: null }
    }
    return cost.currency === currency
      ? { quantity: total, cost: { amount: roundTo(cost.amount + amount, CENTS), currency } }
      : 'currency'
  }
  if (quantity > held + QUANTITY_SLACK) {
    return 'too-many'
  }
  const left = Math.max(0, roundTo(held - quantity, QUANTITY_DIGITS))
  return {
    quantity: left,
    cost:
      cost === null
        ? null
        : {
            amount: roundTo(cost.amount - averageCost(cost.amount, quantity, held), CENTS),
            currency: cost.currency,
          },
  }
}

/** Why no return can be stated from the entries. `currencies`: several, and not a rate for each day. */
export type ReturnGap = 'no-trades' | 'currencies' | 'split' | 'quantity' | 'outdated' | 'value'

export interface Performance {
  readonly currency: CurrencyCode
  /** Entries in other currencies are in it at the rate of their day. */
  readonly converted?: true
  readonly invested: number
  readonly income: number
  readonly fees: number
  /** Received for the units sold, less their average cost. */
  readonly realised: number
  /** The value of what is held, less its average cost. */
  readonly unrealised: number
  /** Everything gained or lost: both of the above and income, less fees. */
  readonly total: number
  /** Percent: yearly and money-weighted over a year or more, and plain over less. */
  readonly rate: number | null
  readonly yearly: boolean
  readonly since: string
  /** The day the figures reach: today, or the last entry when nothing is held. */
  readonly until: string
  /** The day of the last trade when nothing is held any more, or null while something is. */
  readonly soldOn: string | null
}

export type PerformanceRead =
  | { readonly ok: true; readonly performance: Performance }
  | { readonly ok: false; readonly gap: ReturnGap }

const dayNumber = (day: string): number => (calendarDay(day) ?? 0) / MS_PER_DAY

/** In the order they happened, and within a day in the order they were recorded. */
const inOrder = (entries: readonly Transaction[]): readonly Transaction[] =>
  [...entries].sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id)

interface Flow {
  readonly day: number
  readonly amount: number
}

const LOWEST_RATE = -0.9999

const HIGHEST_RATE = 1000

const RATE_STEP = 1.05

const HALVINGS = 60

/** The first pair of rates, going out from zero, that the value changes sign between. */
const bracketOf = (valueAt: (rate: number) => number): readonly [number, number] | null => {
  const sign = Math.sign(valueAt(0))
  const step = sign > 0 ? RATE_STEP : 1 / RATE_STEP
  let near = 0
  while (near > LOWEST_RATE && near < HIGHEST_RATE) {
    const far = (1 + near) * step - 1
    if (Math.sign(valueAt(far)) !== sign) {
      return [near, far]
    }
    near = far
  }
  return null
}

/**
 * The yearly rate at which the dated amounts add up to nothing, paid in below zero and received
 * above it: the one nearest to zero, since a late fee can make a second one far below it. Losing
 * everything is -1. Null when no rate between that and a thousandfold gain does.
 */
export const moneyWeightedRate = (flows: readonly Flow[]): number | null => {
  if (!flows.some(({ amount }) => amount > 0)) {
    return flows.some(({ amount }) => amount < 0) ? -1 : null
  }
  const start = Math.min(...flows.map((flow) => flow.day))
  const dated = flows.map(({ day, amount }) => ({ amount, years: (day - start) / DAYS_PER_YEAR }))
  const valueAt = (rate: number): number =>
    dated.reduce((sum, { amount, years }) => sum + amount / (1 + rate) ** years, 0)
  if (valueAt(0) === 0) {
    return 0
  }
  const bracket = bracketOf(valueAt)
  if (bracket === null) {
    return null
  }
  let [near, far] = bracket
  const sign = Math.sign(valueAt(near))
  for (let step = 0; step < HALVINGS; step += 1) {
    const middle = (near + far) / 2
    if (Math.sign(valueAt(middle)) === sign) {
      near = middle
    } else {
      far = middle
    }
  }
  return (near + far) / 2
}

/** What an entry moved: paid in below zero, received above it. */
export const signed = ({ type, amount }: Transaction): number =>
  type === 'buy' || type === 'fee' ? -amount : amount

interface Walked {
  readonly held: number
  readonly cost: number
  readonly realised: number
}

/**
 * The units and average cost the trades lead to, or null when they sell what was not bought. A
 * sale recorded before a purchase of the same day waits for it when it needs those units.
 */
const walk = (entries: readonly Transaction[], slack = QUANTITY_SLACK): Walked | null => {
  let waiting: Transaction[] = []
  let held = 0
  let cost = 0
  let realised = 0
  const play = ({ type, quantity, amount }: Transaction): boolean => {
    const units = quantity ?? 0
    if (type === 'buy') {
      held += units
      cost += amount
      return true
    }
    if (units > held + slack) {
      return false
    }
    const sold = averageCost(cost, units, held)
    realised += amount - sold
    cost -= sold
    held = Math.max(0, held - units)
    return true
  }
  for (const entry of entries.filter(({ type }) => isTrade(type))) {
    if (waiting.some(({ day }) => day !== entry.day)) {
      return null
    }
    if (!play(entry)) {
      waiting.push(entry)
    }
    waiting = waiting.filter((sale) => !play(sale))
  }
  return waiting.length === 0 ? { held, cost, realised } : null
}

/** What is held after the trades of one holding, in the order given. */
export interface TradedPosition {
  readonly quantity: number
  /** What the units that are left cost, or null when the trades are in several currencies. */
  readonly cost: Paid | null
  /** That of the first purchase. */
  readonly currency: CurrencyCode
  readonly lastDay: string
}

/** Null without a purchase, or when the trades sell what they did not buy. */
export const tradedPosition = (
  entries: readonly Omit<Transaction, 'id'>[],
): TradedPosition | null => {
  const trades = entries
    .filter(({ type }) => isTrade(type))
    .map((entry, id): Transaction => ({ ...entry, id }))
  const [first] = trades.filter(({ type }) => type === 'buy')
  const last = trades.at(-1)
  const walked = walk(trades)
  if (first === undefined || last === undefined || walked === null) {
    return null
  }
  const held = walked.held <= QUANTITY_SLACK ? 0 : roundTo(walked.held, QUANTITY_DIGITS)
  return {
    quantity: held,
    cost: trades.every(({ currency }) => currency === first.currency)
      ? { amount: roundTo(walked.cost, CENTS), currency: first.currency }
      : null,
    currency: first.currency,
    lastDay: last.day,
  }
}

export const sumOf = (
  entries: readonly Transaction[],
  wanted: (type: TransactionType) => boolean,
) => entries.reduce((sum, { type, amount }) => sum + (wanted(type) ? amount : 0), 0)

const closeTo = (left: number, right: number, slack: number): boolean =>
  Math.abs(left - right) <= slack * Math.max(1, Math.abs(right))

/** The trades from before each split, in the units there are after it. The amounts stay. */
const inUnitsAfter = (
  entries: readonly Transaction[],
  splits: readonly StockSplit[],
): readonly Transaction[] =>
  entries.map((entry) => ({
    ...entry,
    quantity:
      entry.quantity === null
        ? null
        : splits
            .filter(({ at }) => entry.day < utcDay(Date.parse(at)))
            .reduce((units, { ratio }) => units * ratio, entry.quantity),
  }))

interface Explained extends Walked {
  readonly trades: readonly Transaction[]
  readonly nothingLeft: boolean
}

/**
 * The trades as they were written, or else in the units after the latest split, the latest two,
 * and so on: a member copies them from old statements, or from a broker that has restated them for
 * the splits of its time. They have to lead to what is held, so the reading that does is right.
 */
const explain = (
  entries: readonly Transaction[],
  quantity: number,
  splits: readonly StockSplit[],
): Explained | null => {
  const reach = (trades: readonly Transaction[], slack: number): Explained | null => {
    const walked = walk(trades, slack)
    return walked !== null && closeTo(walked.held, quantity, slack)
      ? { ...walked, trades, nothingLeft: walked.held <= slack }
      : null
  }
  let explained = reach(entries, QUANTITY_SLACK)
  for (let from = splits.length - 1; explained === null && from >= 0; from -= 1) {
    explained = reach(inUnitsAfter(entries, splits.slice(from)), SPLIT_SLACK)
  }
  return explained
}

/** The entries in the units that are held now, or null when they do not lead to what is held. */
export const inUnitsHeld = (
  transactions: readonly Transaction[],
  { quantity, splits }: Pick<Held, 'quantity' | 'splits'>,
): readonly Transaction[] | null => explain(inOrder(transactions), quantity, splits)?.trades ?? null

/** Whether a return over these days is stated per year. */
export const spansYear = (since: string, until: string): boolean =>
  dayNumber(until) - dayNumber(since) >= DAYS_PER_YEAR

/**
 * The rate that the entries and a last value make, in percent: money-weighted per year when it is
 * a yearly one, and otherwise everything gained on what was paid in.
 */
export const ratePctOf = (
  entries: readonly Transaction[],
  { invested, until, yearly }: Pick<Performance, 'invested' | 'until' | 'yearly'>,
  value: number,
): number | null => {
  if (!yearly) {
    const total = entries.reduce((sum, entry) => sum + signed(entry), value)
    return invested > 0 ? (total / invested) * PERCENT : null
  }
  const rate = moneyWeightedRate([
    ...entries.map((entry) => ({ day: dayNumber(entry.day), amount: signed(entry) })),
    { day: dayNumber(until), amount: value },
  ])
  return rate === null ? null : rate * PERCENT
}

/** What is held now: nothing once the holding is closed, whatever quantity it still records. */
export interface Held {
  readonly quantity: number
  /** A stock split the member has not answered: the price is per new unit, the quantity old. */
  readonly splitPending: boolean
  /** The splits so far, the oldest first, for trades written in the units from before them. */
  readonly splits: readonly StockSplit[]
  /** A value written by hand before the last trade, so it is the value of other units. */
  readonly outdated: boolean
  /** The value of the holding in the currency of the entries, or null when it is not known. */
  readonly valueIn: (currency: CurrencyCode) => number | null
}

const hasSeveral = (entries: readonly Transaction[]): boolean =>
  new Set(entries.map(({ currency }) => currency)).size > 1

/** The entries in this currency, each at the rate of its day. Null when one has no rate. */
export const convertedTo = <Entry extends Transaction>(
  currency: CurrencyCode,
  entries: readonly Entry[],
  factorOn: FactorOn,
): readonly Entry[] | null => {
  const converted = entries.flatMap((entry) => {
    const factor = factorOn(entry.currency, currency, entry.day)
    return factor === null ? [] : [{ ...entry, amount: entry.amount * factor, currency }]
  })
  return converted.length === entries.length ? converted : null
}

/**
 * The entries in the currency of the first purchase, each at the rate of its own day, so that what
 * a currency gained or lost is part of the return. Null when a day has no rate.
 */
export const inOneCurrency = <Entry extends Transaction>(
  entries: readonly Entry[],
  factorOn: FactorOn | null,
): readonly Entry[] | null => {
  const currency = inOrder(entries).find(({ type }) => type === 'buy')?.currency
  if (currency === undefined || !hasSeveral(entries)) {
    return entries
  }
  return factorOn === null ? null : convertedTo(currency, entries, factorOn)
}

/**
 * What a holding gained, when its entries explain it: they can be put in one currency and they add
 * up to what is held. Anything else would state a figure that leaves a part out.
 */
export const performanceOf = (
  transactions: readonly Transaction[],
  { quantity, splitPending, splits, outdated, valueIn }: Held,
  today: string,
  factorOn: FactorOn | null = null,
): PerformanceRead => {
  if (!transactions.some(({ type }) => type === 'buy')) {
    return { ok: false, gap: 'no-trades' }
  }
  const entries = inOrder(inOneCurrency(transactions, factorOn) ?? [])
  const first = entries[0]
  if (first === undefined) {
    return { ok: false, gap: 'currencies' }
  }
  const { currency, day: since } = first
  if (splitPending) {
    return { ok: false, gap: 'split' }
  }
  const walked = explain(entries, quantity, splits)
  if (walked === null) {
    return { ok: false, gap: 'quantity' }
  }
  const { nothingLeft } = walked
  if (outdated && !nothingLeft) {
    return { ok: false, gap: 'outdated' }
  }
  const value = nothingLeft ? 0 : valueIn(currency)
  if (value === null) {
    return { ok: false, gap: 'value' }
  }
  const invested = sumOf(entries, (type) => type === 'buy')
  const income = sumOf(entries, isIncome)
  const fees = sumOf(entries, (type) => type === 'fee')
  const unrealised = value - walked.cost
  const total = walked.realised + unrealised + income - fees
  const last = entries.at(-1)?.day ?? since
  const until = nothingLeft || last > today ? last : today
  const yearly = spansYear(since, until)
  return {
    ok: true,
    performance: {
      currency,
      ...(hasSeveral(transactions) ? { converted: true as const } : {}),
      invested: roundTo(invested, CENTS),
      income: roundTo(income, CENTS),
      fees: roundTo(fees, CENTS),
      realised: roundTo(walked.realised, CENTS),
      unrealised: roundTo(unrealised, CENTS),
      total: roundTo(total, CENTS),
      rate: ratePctOf(entries, { invested, until, yearly }, value),
      yearly,
      since,
      until,
      soldOn: nothingLeft
        ? (entries.filter(({ type }) => isTrade(type)).at(-1)?.day ?? since)
        : null,
    },
  }
}
