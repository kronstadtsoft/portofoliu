import { roundTo } from './conversion'
import {
  type FactorOn,
  factorOnDay,
  type IndexReturn,
  indexReturns,
  readMarketHistory,
  seriesFor,
} from './indexReturn'
import {
  type HeldHolding,
  type HeldMarket,
  heldOf,
  type LedgerTransaction,
} from './ledgerTransactions'
import {
  type DailyPart,
  type PriceHistories,
  type ReturnOverTime,
  readPriceHistories,
  returnOverTime,
} from './returnOverTime'
import {
  inUnitsHeld,
  isIncome,
  type Performance,
  performanceOf,
  type ReturnGap,
  ratePctOf,
  spansYear,
  sumOf,
  type Transaction,
} from './transactions'
import { type CurrencyCode, type HoldingKind, LIABILITY_KIND } from './types'

const CENTS = 2

export interface ReturnFigures {
  /** Everything bought, also with the money of an earlier sale. */
  readonly invested: number
  readonly income: number
  readonly fees: number
  /** What is held now. */
  readonly value: number
  readonly total: number
  /** Percent: money-weighted per year when `yearly`, and otherwise the total on `invested`. */
  readonly rate: number | null
  readonly yearly: boolean
  readonly since: string
  readonly until: string
}

export interface NamedHolding {
  readonly holdingId: number
  readonly name: string
}

/** Why a holding is not in the return: its own cannot be stated, or an amount not converted. */
export type LeftOutGap = ReturnGap | 'rate'

export interface PortfolioReturn {
  readonly currency: CurrencyCode
  /** Null when no holding has a return. */
  readonly whole: ReturnFigures | null
  /** The part of each holding, the largest gain first. */
  readonly counted: readonly CountedHolding[]
  readonly leftOut: readonly (NamedHolding & { readonly gap: LeftOutGap })[]
  readonly indexes: readonly IndexReturn[]
  /** Null when it was not asked for, or the daily prices could not be read. */
  readonly overTime: ReturnOverTime | null
}

export interface ReturnHolding extends HeldHolding {
  readonly name: string
  readonly kind: HoldingKind
  readonly unitMultiplier: number | null
}

/** What one holding added to the whole. */
export interface CountedHolding extends NamedHolding, ReturnFigures {
  /** Its price, value or exchange rate is old, or its trading is suspended. */
  readonly stale: boolean
}

interface Part extends DailyPart {
  readonly stale: boolean
  readonly span: Pick<Performance, 'since' | 'until' | 'soldOn'>
}

type PartRead = { readonly part: Part } | { readonly gap: LeftOutGap }

const partOf = (
  holding: ReturnHolding,
  entries: readonly LedgerTransaction[],
  market: HeldMarket,
  { today, factorOn }: { readonly today: string; readonly factorOn: FactorOn },
): PartRead => {
  const held = heldOf(holding, market, entries)
  const read = performanceOf(entries, held, today, factorOn)
  if (!read.ok) {
    return { gap: read.gap }
  }
  const { baseCurrency } = market.breakdown
  const value = read.performance.soldOn === null ? held.valueIn(baseCurrency) : 0
  // The holding has a value, or it would have no return of its own: only today's rate is missing.
  if (value === null) {
    return { gap: 'rate' }
  }
  const converted: Transaction[] = []
  // Each entry in the units of now: its money is the same, and the daily prices are for those.
  for (const entry of inUnitsHeld(entries, held) ?? entries) {
    const factor = factorOn(entry.currency, baseCurrency, entry.day)
    if (factor === null) {
      return { gap: 'rate' }
    }
    converted.push({ ...entry, amount: entry.amount * factor, currency: baseCurrency })
  }
  const { id: holdingId, name } = holding
  const valued = market.breakdown.holdings.find((row) => row.holdingId === holdingId)
  const stale =
    read.performance.soldOn === null &&
    (valued?.stale === true || valued?.lifecycle === 'suspended')
  return {
    part: {
      holdingId,
      name,
      symbol: holding.valuation === 'price-feed' ? holding.symbol : null,
      multiplier: holding.unitMultiplier ?? 1,
      stale,
      entries: converted,
      value,
      span: read.performance,
    },
  }
}

const figuresOf = (
  entries: readonly Transaction[],
  value: number,
  { since, until }: Pick<Performance, 'since' | 'until'>,
): ReturnFigures => {
  const invested = sumOf(entries, (type) => type === 'buy')
  const sold = sumOf(entries, (type) => type === 'sell')
  const income = sumOf(entries, isIncome)
  const fees = sumOf(entries, (type) => type === 'fee')
  const yearly = spansYear(since, until)
  return {
    invested: roundTo(invested, CENTS),
    income: roundTo(income, CENTS),
    fees: roundTo(fees, CENTS),
    value: roundTo(value, CENTS),
    total: roundTo(value + sold + income - fees - invested, CENTS),
    rate: ratePctOf(entries, { invested, until, yearly }, value),
    yearly,
    since,
    until,
  }
}

const latest = (days: readonly string[]): string =>
  days.reduce((last, day) => (day > last ? day : last))

/** All the parts as one: from the first purchase, and to today unless everything is sold. */
const spanOf = (parts: readonly Part[]): Part['span'] => {
  const sold = parts.flatMap(({ span }) => (span.soldOn === null ? [] : [span.soldOn]))
  return {
    since: parts.map(({ span }) => span.since).reduce((first, day) => (day < first ? day : first)),
    until: latest(parts.map(({ span }) => span.until)),
    soldOn: sold.length === parts.length ? latest(sold) : null,
  }
}

const byHolding = (
  entries: readonly LedgerTransaction[],
): ReadonlyMap<number, readonly LedgerTransaction[]> => {
  const groups = new Map<number, LedgerTransaction[]>()
  for (const entry of entries) {
    const group = groups.get(entry.holdingId)
    if (group === undefined) {
      groups.set(entry.holdingId, [entry])
    } else {
      group.push(entry)
    }
  }
  return groups
}

/**
 * What all the holdings that explain themselves earned together, in the base currency. Each amount
 * is converted at the rate of its own day, so what a currency gained or lost is part of the
 * return. A debt has no return, and neither has cash without a recorded purchase.
 */
export const portfolioReturnOf = (
  holdings: readonly ReturnHolding[],
  entries: readonly LedgerTransaction[],
  market: HeldMarket,
  {
    rows,
    today,
    prices = null,
  }: {
    readonly rows: readonly unknown[]
    readonly today: string
    readonly prices?: PriceHistories | null
  },
): PortfolioReturn => {
  const currency = market.breakdown.baseCurrency
  const recorded = byHolding(entries)
  const reading = { today, factorOn: factorOnDay(rows) }
  const parts: Part[] = []
  const leftOut: PortfolioReturn['leftOut'][number][] = []
  for (const holding of holdings) {
    if (holding.kind === LIABILITY_KIND) {
      continue
    }
    const read = partOf(holding, recorded.get(holding.id) ?? [], market, reading)
    if ('part' in read) {
      parts.push(read.part)
    } else if (holding.kind !== 'cash' || read.gap !== 'no-trades') {
      leftOut.push({ holdingId: holding.id, name: holding.name, gap: read.gap })
    }
  }
  if (parts.length === 0) {
    return { currency, whole: null, counted: [], leftOut, indexes: [], overTime: null }
  }
  const span = spanOf(parts)
  const all = parts.flatMap((part) => part.entries)
  const whole = figuresOf(
    all,
    parts.reduce((sum, { value }) => sum + value, 0),
    span,
  )
  return {
    currency,
    whole,
    counted: parts
      .map((part) => ({
        holdingId: part.holdingId,
        name: part.name,
        stale: part.stale,
        ...figuresOf(part.entries, part.value, part.span),
      }))
      .sort((a, b) => b.total - a.total),
    leftOut,
    indexes: indexReturns(rows, all, { ...whole, currency, soldOn: span.soldOn }),
    overTime:
      prices === null
        ? null
        : returnOverTime(parts, prices, { rows, factorOn: reading.factorOn, currency, today }),
  }
}

/**
 * The same, with the rates and indexes from the CMS. Without the rates the holdings in another
 * currency would drop out of the sum, so a failed read is an error once one is needed.
 */
export const readPortfolioReturn = async (
  read: (path: string) => Promise<unknown>,
  holdings: readonly ReturnHolding[],
  entries: readonly LedgerTransaction[],
  market: HeldMarket,
  today: string,
  { overTime = false }: { readonly overTime?: boolean } = {},
): Promise<PortfolioReturn> => {
  const { baseCurrency } = market.breakdown
  const currencies = [...new Set([baseCurrency, ...entries.map(({ currency }) => currency)])]
  const history = readMarketHistory(read, currencies)
  const traded = new Set(entries.map(({ holdingId }) => holdingId))
  const symbols = holdings.flatMap(({ id, symbol, valuation }) =>
    symbol !== null && valuation === 'price-feed' && traded.has(id) ? [symbol] : [],
  )
  const [known, prices] = await Promise.all([
    currencies.length === 1 ? history.catch(() => []) : history,
    // The return stands without them, so a failed read leaves only the periods out.
    overTime ? readPriceHistories(read, symbols).catch(() => null) : null,
  ])
  // A share can be quoted in a currency that no entry is in, as one from London bought in euros.
  const quoted = [...(prices?.values() ?? [])].map(({ currency }) => currency)
  const all = [...new Set([...currencies, ...quoted])]
  const rows =
    seriesFor(...all).length === seriesFor(...currencies).length
      ? known
      : await readMarketHistory(read, all).catch(() => known)
  return portfolioReturnOf(holdings, entries, market, { rows, today, prices })
}
