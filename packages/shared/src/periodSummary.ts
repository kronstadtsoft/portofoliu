import { roundTo } from './conversion'
import { asArray, asFiniteNumber, asNonEmptyString, asRecord } from './json'
import type { StockSplit } from './market'
import type { NetWorthBreakdown } from './networth'
import { knownSplitsOf, type SplitHistory } from './splits'
import { addDays, utcDay } from './time'
import { type HoldingKind, isLiabilityKind } from './types'

export const SUMMARY_PERIODS = ['7d', '30d', 'last-month'] as const

export type SummaryPeriod = (typeof SUMMARY_PERIODS)[number]

export const summaryPeriodOf = (raw: string | null): SummaryPeriod =>
  SUMMARY_PERIODS.find((period) => period === raw) ?? '7d'

const DAYS = { '7d': 7, '30d': 30 } as const

/** A stored total this much older than the start still stands for it. */
const OLDEST_START_DAYS = 7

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
      after: addDays(today, -DAYS[period]),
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
  /** What its price is read by, or null when the member enters its value. */
  readonly quotedAs: string | null
  readonly units: number
  /** In the base currency, below zero for a debt. Null without a price or an exchange rate. */
  readonly value: number | null
  /** The same in its own currency. */
  readonly native: number | null
  /** What one of that currency was worth in the base currency. */
  readonly rate: number | null
  /** What one unit was worth in the base currency. A small value has lost its cents to rounding. */
  readonly unitValue: number | null
  readonly currency: string | null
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
      const sign = isLiabilityKind(row?.['kind'] as HoldingKind) ? -1 : 1
      const rate = asFiniteNumber(row?.['fxRate'])
      const unitPrice = asFiniteNumber(row?.['unitPrice'])
      const signed = (amount: number | undefined) => (amount === undefined ? null : amount * sign)
      return [
        [
          holdingId,
          {
            holdingId,
            name: asNonEmptyString(row?.['name']) ?? '',
            quotedAs:
              row?.['valuation'] === 'price-feed' ? (asNonEmptyString(row['symbol']) ?? '') : null,
            units:
              (asFiniteNumber(row?.['quantity']) ?? 0) *
              (asFiniteNumber(row?.['unitMultiplier']) ?? 1),
            value: signed(value),
            native: signed(asFiniteNumber(row?.['nativeValue'])),
            rate: rate ?? null,
            unitValue: unitPrice === undefined || rate === undefined ? null : unitPrice * rate,
            currency: asNonEmptyString(row?.['nativeCurrency']) ?? null,
          },
        ],
      ]
    }),
  )
}

export interface SummaryHolding extends SplitHistory {
  readonly id: number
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
  /** Holdings that had no value at one end, or a split that makes the two not comparable. */
  readonly leftOut: readonly string[]
}

const MOVERS = 3

const CENTS = 2

const PERCENT = 100

/** As long as a price keeps a split that its member has not answered. */
const OPEN_SPLIT_DAYS = 31

/** Cash paid for a part of a share can move the count a little from the exact ratio. */
const RATIO_SLACK = 0.01

/**
 * How many units now stand for one at the start. A member answers a split days after the price
 * changed, so neither its date nor the answer says which units a stored day counted: only the
 * counts do. Null when they leave it open.
 */
const splitFactor = (
  holding: SummaryHolding | undefined,
  splits: ReadonlyMap<string, StockSplit>,
  { after, until }: Pick<PeriodDays, 'after' | 'until'>,
  grown: number,
): number | null => {
  // Deleted since, and its splits with it.
  if (holding === undefined) {
    return grown === 1 ? 1 : null
  }
  const recent = knownSplitsOf(holding, splits)
    .map(({ at, ratio }) => ({ day: at.slice(0, after.length), ratio }))
    .filter(({ day }) => day > addDays(after, -OPEN_SPLIT_DAYS) && day <= until)
  const within = recent.filter(({ day }) => day > after)
  const ratioOf = (some: typeof recent) => some.reduce((product, { ratio }) => product * ratio, 1)
  const follows = (ratio: number) => Math.abs(grown / ratio - 1) <= RATIO_SLACK
  if (within.length > 0) {
    return within.length === recent.length && follows(ratioOf(within)) ? ratioOf(within) : null
  }
  // A trade can come on top of the answer, so the nearer of the two explanations counts.
  const off = (ratio: number) => Math.abs(Math.log(grown / ratio))
  return recent.length > 0 && off(ratioOf(recent)) < off(1) ? null : 1
}

type Parts = Record<'market' | 'traded' | 'revalued', number>

/** The parts of the change in whole cents. The largest takes the cent that rounding each leaves. */
const partsInCents = ({
  from,
  to,
  market,
  traded,
  revalued,
}: Parts & Record<'from' | 'to', number>) => {
  const parts: Parts = {
    market: roundTo(market, CENTS),
    traded: roundTo(traded, CENTS),
    revalued: roundTo(revalued, CENTS),
  }
  const largest = (['traded', 'revalued'] as const).reduce<keyof Parts>(
    (most, part) => (Math.abs(parts[part]) > Math.abs(parts[most]) ? part : most),
    'market',
  )
  const whole = roundTo(to, CENTS) - roundTo(from, CENTS)
  const left = roundTo(whole - parts.market - parts.traded - parts.revalued, CENTS)
  return { ...parts, [largest]: roundTo(parts[largest] + left, CENTS) }
}

/** What the exchange rate alone did to a value kept by hand. */
const movedByRate = (start: Valued, end: Valued): number =>
  start.currency !== null &&
  start.currency === end.currency &&
  start.native !== null &&
  start.value !== null &&
  end.rate !== null
    ? start.native * end.rate - start.value
    : 0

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
    if (from === null && to === null) {
      continue
    }
    const sameShare =
      start !== undefined &&
      end !== undefined &&
      start.quotedAs !== null &&
      start.quotedAs === end.quotedAs &&
      start.units !== 0 &&
      end.units !== 0
    const factor = sameShare ? splitFactor(known.get(id), splits, days, end.units / start.units) : 1
    if (from === null || to === null || factor === null) {
      leftOut.push((end ?? start)?.name ?? '')
      continue
    }
    sums.from += from
    sums.to += to
    if (sameShare) {
      // The units of the start at the price of the end: the rest is what changed hands.
      const moved = start.units * factor * (end.unitValue ?? to / end.units) - from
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
    } else if (start !== undefined && end?.quotedAs === null) {
      const moved = start.quotedAs === null ? movedByRate(start, end) : 0
      sums.market += moved
      sums.revalued += to - from - moved
    } else {
      sums.traded += to - from
    }
  }
  const most = (sign: 1 | -1) =>
    movers
      .filter(({ amount }) => amount * sign > 0)
      .sort((left, right) => (right.amount - left.amount) * sign)
      .slice(0, MOVERS)
  const { from, to } = sums
  return {
    from: roundTo(from, CENTS),
    to: roundTo(to, CENTS),
    // Against the size of it, so that paying down a net debt reads as a rise.
    changePct: from === 0 ? null : roundTo(((to - from) / Math.abs(from)) * PERCENT, CENTS),
    ...partsInCents(sums),
    up: most(1),
    down: most(-1),
    leftOut,
  }
}

// Never a bare day as a bound: the CMS reads one as a whole day, and then skips the other bound.
export const FIRST_INSTANT = 'T00:00:00.000Z'

export const LAST_INSTANT = 'T23:59:59.999Z'

type Read = (path: string) => Promise<unknown>

interface StoredDay {
  readonly date: string
  readonly breakdown: unknown
}

const storedDay = async (
  read: Read,
  currency: string,
  sort: 'date' | '-date',
  between: readonly [string, string],
): Promise<StoredDay | null> => {
  const body = await read(
    `/api/snapshots?${new URLSearchParams({
      depth: '0',
      limit: '1',
      sort,
      'where[baseCurrency][equals]': currency,
      'where[date][greater_than_equal]': `${between[0]}${FIRST_INSTANT}`,
      'where[date][less_than_equal]': `${between[1]}${LAST_INSTANT}`,
    })}`,
  )
  const row = asRecord(asArray(asRecord(body)?.['docs'])?.[0])
  const date = asNonEmptyString(row?.['date'])?.slice(0, 10)
  return date === undefined ? null : { date, breakdown: row?.['breakdown'] }
}

/** The ledger of today: its value now, and every holding, closed ones included. */
export interface SummaryLedger {
  readonly breakdown: Pick<NetWorthBreakdown, 'baseCurrency' | 'holdings'>
  readonly holdings: readonly SummaryHolding[]
  readonly splits: ReadonlyMap<string, StockSplit>
}

/** The change between the stored day the period starts from and its end, or null without both. */
export const readPeriodChange = async (read: Read, ledger: SummaryLedger, days: PeriodDays) => {
  const { breakdown } = ledger
  const near = (day: string) =>
    storedDay(read, breakdown.baseCurrency, '-date', [addDays(day, -OLDEST_START_DAYS), day])
  const [before, end] = await Promise.all([
    near(days.after),
    days.current ? { date: days.until, breakdown } : near(days.until),
  ])
  // A ledger that is younger than the period is compared with its first day.
  const start =
    before ??
    (await storedDay(read, breakdown.baseCurrency, 'date', [
      addDays(days.after, 1),
      addDays(days.until, -1),
    ]))
  if (start === null || end === null || start.date >= end.date) {
    return null
  }
  const change = periodChange(
    start.breakdown,
    end.breakdown,
    { after: start.date, until: end.date },
    ledger,
  )
  if (change === null) {
    return null
  }
  // A holding in a stored day can have been deleted since.
  const ids = new Set(ledger.holdings.map(({ id }) => id))
  const linked = (movers: readonly Mover[]) =>
    movers.map((mover) => ({ ...mover, exists: ids.has(mover.holdingId) }))
  return {
    ...change,
    up: linked(change.up),
    down: linked(change.down),
    since: start.date,
    until: end.date,
  }
}
