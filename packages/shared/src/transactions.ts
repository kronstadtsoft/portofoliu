import { calendarDay } from './closeDate'
import { roundTo } from './conversion'
import type { CurrencyCode } from './types'

const MS_PER_DAY = 86_400_000

const DAYS_PER_YEAR = 365.25

const PERCENT = 100

const CENTS = 2

const QUANTITY_DIGITS = 10

/** Far below any unit a member can hold, and above what adding decimals in binary loses. */
const QUANTITY_SLACK = 1e-9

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

/** Why no return can be stated from the entries. */
export type ReturnGap = 'no-trades' | 'currencies' | 'split' | 'quantity' | 'value'

export interface Performance {
  readonly currency: CurrencyCode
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
}

export type PerformanceRead =
  | { readonly ok: true; readonly performance: Performance }
  | { readonly ok: false; readonly gap: ReturnGap }

const dayNumber = (day: string): number => (calendarDay(day) ?? 0) / MS_PER_DAY

/** In the order they happened. Units bought on a day can be sold on it, so buys come first. */
const ORDER: Record<TransactionType, number> = { buy: 0, dividend: 1, interest: 1, fee: 1, sell: 2 }

export const inOrder = (entries: readonly Transaction[]): readonly Transaction[] =>
  [...entries].sort(
    (a, b) => a.day.localeCompare(b.day) || ORDER[a.type] - ORDER[b.type] || a.id - b.id,
  )

interface Flow {
  readonly day: number
  readonly amount: number
}

const LOWEST_RATE = -0.9999

const HIGHEST_RATE = 1000

const HALVINGS = 100

/**
 * The yearly rate at which the dated amounts add up to nothing, paid in below zero and received
 * above it. Null when no rate between losing nearly everything and a thousandfold gain does.
 */
export const moneyWeightedRate = (flows: readonly Flow[]): number | null => {
  const start = Math.min(...flows.map((flow) => flow.day))
  const valueAt = (rate: number): number =>
    flows.reduce(
      (sum, { day, amount }) => sum + amount / (1 + rate) ** ((day - start) / DAYS_PER_YEAR),
      0,
    )
  let low = LOWEST_RATE
  let high = HIGHEST_RATE
  const sign = Math.sign(valueAt(low))
  if (sign === 0 || sign === Math.sign(valueAt(high))) {
    return null
  }
  for (let step = 0; step < HALVINGS; step += 1) {
    const middle = (low + high) / 2
    if (Math.sign(valueAt(middle)) === sign) {
      low = middle
    } else {
      high = middle
    }
  }
  return (low + high) / 2
}

const signed = ({ type, amount }: Transaction): number =>
  type === 'buy' || type === 'fee' ? -amount : amount

interface Walked {
  readonly held: number
  readonly cost: number
  readonly realised: number
}

/** The units and average cost the trades lead to, or null when they sell what was not bought. */
const walk = (entries: readonly Transaction[]): Walked | null => {
  let held = 0
  let cost = 0
  let realised = 0
  for (const { type, quantity, amount } of entries) {
    const units = quantity ?? 0
    if (type === 'buy') {
      held += units
      cost += amount
    }
    if (type === 'sell') {
      if (units > held + QUANTITY_SLACK) {
        return null
      }
      const sold = averageCost(cost, units, held)
      realised += amount - sold
      cost -= sold
      held = Math.max(0, held - units)
    }
  }
  return { held, cost, realised }
}

const sumOf = (entries: readonly Transaction[], wanted: (type: TransactionType) => boolean) =>
  entries.reduce((sum, { type, amount }) => sum + (wanted(type) ? amount : 0), 0)

const closeTo = (left: number, right: number): boolean =>
  Math.abs(left - right) <= QUANTITY_SLACK * Math.max(1, Math.abs(right))

/** What is held now: nothing once the holding is closed, whatever quantity it still records. */
export interface Held {
  readonly quantity: number
  /** A stock split the member has not answered: the price is per new unit, the quantity old. */
  readonly splitPending: boolean
  /** The value of the holding in the currency of the entries, or null when it is not known. */
  readonly valueIn: (currency: CurrencyCode) => number | null
}

/**
 * What a holding gained, when its entries explain it: they are in one currency and they add up to
 * what is held. Anything else would state a figure that leaves a part out.
 */
export const performanceOf = (
  transactions: readonly Transaction[],
  { quantity, splitPending, valueIn }: Held,
  today: string,
): PerformanceRead => {
  const entries = inOrder(transactions)
  const first = entries[0]
  if (first === undefined || !entries.some(({ type }) => type === 'buy')) {
    return { ok: false, gap: 'no-trades' }
  }
  const { currency, day: since } = first
  if (entries.some((entry) => entry.currency !== currency)) {
    return { ok: false, gap: 'currencies' }
  }
  if (splitPending) {
    return { ok: false, gap: 'split' }
  }
  const walked = walk(entries)
  if (walked === null || !closeTo(walked.held, quantity)) {
    return { ok: false, gap: 'quantity' }
  }
  const nothingLeft = walked.held <= QUANTITY_SLACK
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
  const yearly = dayNumber(until) - dayNumber(since) >= DAYS_PER_YEAR
  const flows = [
    ...entries.map((entry) => ({ day: dayNumber(entry.day), amount: signed(entry) })),
    { day: dayNumber(until), amount: value },
  ]
  const plain = invested > 0 ? total / invested : null
  const rate = yearly ? moneyWeightedRate(flows) : plain
  return {
    ok: true,
    performance: {
      currency,
      invested: roundTo(invested, CENTS),
      income: roundTo(income, CENTS),
      fees: roundTo(fees, CENTS),
      realised: roundTo(walked.realised, CENTS),
      unrealised: roundTo(unrealised, CENTS),
      total: roundTo(total, CENTS),
      rate: rate === null ? null : rate * PERCENT,
      yearly,
      since,
    },
  }
}
