import { roundTo } from './conversion'
import { asArray, asFiniteNumber, asNonEmptyString, asRecord } from './json'
import type { StockSplit } from './market'
import { knownSplitsOf, type SplitDecisions, type SplitHistory } from './splits'
import { MS_PER_DAY, utcDay } from './time'
import { type HoldingKind, isLiabilityKind } from './types'

export const SUMMARY_PERIODS = ['7d', '30d', 'last-month'] as const

export type SummaryPeriod = (typeof SUMMARY_PERIODS)[number]

export const summaryPeriodOf = (raw: string | null): SummaryPeriod =>
  SUMMARY_PERIODS.find((period) => period === raw) ?? '7d'

const DAYS = { '7d': 7, '30d': 30 } as const

/** A stored total this much older than the start still stands for it. */
export const OLDEST_START_DAYS = 7

export interface PeriodDays {
  /** The change counts from the close of this day, so the first day of the period is the next one. */
  readonly after: string
  readonly until: string
  /** Whether the period ends now, and not at the close of a day that is over. */
  readonly current: boolean
}

/** The days a period covers, for a member whose day is `today`. */
export const periodDays = (period: SummaryPeriod, today: string): PeriodDays => {
  if (period !== 'last-month') {
    return {
      after: utcDay(Date.parse(today) - DAYS[period] * MS_PER_DAY),
      until: today,
      current: true,
    }
  }
  const [year = 0, month = 1] = today.split('-').map(Number)
  return {
    after: utcDay(Date.UTC(year, month - 2, 0)),
    until: utcDay(Date.UTC(year, month - 1, 0)),
    current: false,
  }
}

/** One holding in a valuation, as it is now or as a day stored it. */
interface Valued {
  readonly holdingId: number
  readonly name: string
  readonly quoted: boolean
  readonly units: number
  /** Below zero for a debt. Null when it had no price or no exchange rate. */
  readonly value: number | null
}

const valuedIn = (breakdown: unknown): ReadonlyMap<number, Valued> | null => {
  const rows = asArray(asRecord(breakdown)?.['holdings'])
  if (rows === undefined || rows === null) {
    return null
  }
  return new Map(
    rows.flatMap((raw): [number, Valued][] => {
      const row = asRecord(raw)
      const holdingId = asFiniteNumber(row?.['holdingId'])
      if (holdingId === undefined) {
        return []
      }
      const value = asFiniteNumber(row?.['value'])
      const owed = isLiabilityKind(row?.['kind'] as HoldingKind)
      return [
        [
          holdingId,
          {
            holdingId,
            name: asNonEmptyString(row?.['name']) ?? '',
            quoted: row?.['valuation'] === 'price-feed',
            units:
              (asFiniteNumber(row?.['quantity']) ?? 0) *
              (asFiniteNumber(row?.['unitMultiplier']) ?? 1),
            value: value === undefined ? null : owed ? -value : value,
          },
        ],
      ]
    }),
  )
}

export interface SummaryHolding extends SplitHistory {
  readonly id: number
  readonly splitDecisions: SplitDecisions
}

export interface Mover {
  readonly holdingId: number
  readonly name: string
  /** In the base currency, for the units held when the period began. */
  readonly amount: number
  /** Percent, with the exchange rate in it. */
  readonly changePct: number
}

export interface PeriodChange {
  readonly from: number
  readonly to: number
  /** Percent of what there was. Null when that was nothing. */
  readonly changePct: number | null
  /** The three parts of the change. They add up to it. */
  readonly market: number
  readonly traded: number
  readonly revalued: number
  /** The holdings whose price did the most, each way, the largest first. */
  readonly up: readonly Mover[]
  readonly down: readonly Mover[]
  /** Holdings that had no value at one end, or a split between them that is not settled. */
  readonly leftOut: readonly string[]
}

const MOVERS = 3

const CENTS = 2

const PERCENT = 100

/** How many units now stand for one at the start. Null when a split was not applied. */
const splitFactor = (
  holding: SummaryHolding | undefined,
  splits: ReadonlyMap<string, StockSplit>,
  { after, until }: Pick<PeriodDays, 'after' | 'until'>,
): number | null => {
  const between =
    holding === undefined
      ? []
      : knownSplitsOf(holding, splits).filter(
          ({ at }) => at.slice(0, after.length) > after && at.slice(0, until.length) <= until,
        )
  return between.every(({ at }) => holding?.splitDecisions[at] === 'applied')
    ? between.reduce((factor, { ratio }) => factor * ratio, 1)
    : null
}

/**
 * What changed between two valuations of a ledger, and why: what prices and exchange rates did to
 * the units held at the start, what buying, selling, adding and removing did, and the values the
 * member entered by hand. Null when the earlier one has no holdings to compare.
 */
export const periodChange = (
  earlier: unknown,
  later: unknown,
  days: Pick<PeriodDays, 'after' | 'until'>,
  {
    holdings,
    splits,
  }: {
    readonly holdings: readonly SummaryHolding[]
    readonly splits: ReadonlyMap<string, StockSplit>
  },
): PeriodChange | null => {
  const before = valuedIn(earlier)
  const now = valuedIn(later)
  if (before === null || now === null) {
    return null
  }
  const known = new Map(holdings.map((holding) => [holding.id, holding]))
  const sums = { from: 0, to: 0, market: 0, traded: 0, revalued: 0 }
  const movers: Mover[] = []
  const leftOut: string[] = []
  for (const id of new Set([...before.keys(), ...now.keys()])) {
    const [start, end] = [before.get(id), now.get(id)]
    const from = start === undefined ? 0 : start.value
    const to = end === undefined ? 0 : end.value
    const quoted = start?.quoted === true && end?.quoted === true
    const factor = quoted ? splitFactor(known.get(id), splits, days) : 1
    if (from === null || to === null || factor === null) {
      leftOut.push((end ?? start)?.name ?? '')
      continue
    }
    sums.from += from
    sums.to += to
    if (start === undefined || end === undefined) {
      sums.traded += to - from
    } else if (!quoted || start.units === 0 || end.units === 0) {
      sums.revalued += to - from
    } else {
      // The units of the start at the price of the end: the rest is what changed hands.
      const moved = (start.units * factor * to) / end.units - from
      sums.market += moved
      sums.traded += to - from - moved
      if (from !== 0) {
        movers.push({
          holdingId: id,
          name: end.name,
          amount: roundTo(moved, CENTS),
          changePct: roundTo((moved / from) * PERCENT, CENTS),
        })
      }
    }
  }
  const most = (sign: 1 | -1) =>
    movers
      .filter(({ amount }) => amount * sign > 0)
      .sort((left, right) => (right.amount - left.amount) * sign)
      .slice(0, MOVERS)
  const { from, to, market, traded, revalued } = sums
  return {
    from: roundTo(from, CENTS),
    to: roundTo(to, CENTS),
    // Against the size of it, so that paying down a net debt reads as a rise.
    changePct: from === 0 ? null : roundTo(((to - from) / Math.abs(from)) * PERCENT, CENTS),
    market: roundTo(market, CENTS),
    traded: roundTo(traded, CENTS),
    revalued: roundTo(revalued, CENTS),
    up: most(1),
    down: most(-1),
    leftOut,
  }
}
