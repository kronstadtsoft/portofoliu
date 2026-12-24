import { roundTo } from './conversion'
import { type HoldingValuation, lacksReading } from './networth'

const CHANGE_PRECISION = 2

const PERCENT = 100

const NO_EARLIER_DAY = 'no stored valuation from an earlier day to compare against yet'

const UNDATED_BASELINE =
  'the stored valuation from the earlier day carries no write time, so the move cannot be honestly dated'

const BASE_CURRENCY_CHANGED =
  'the stored valuations from earlier days were recorded in a different base currency, so there is nothing comparable to measure against yet'

const PRICE_GAP =
  'a price or exchange rate was missing on one of the two days, so the totals cover different holdings and cannot be compared'

/** Which open holdings a total covers, and which it leaves out for want of a price or a rate. */
interface Coverage {
  readonly valued: ReadonlySet<number>
  readonly unpriced: ReadonlySet<number>
}

interface DayTotal {
  readonly netWorth: number
  readonly holdings: readonly HoldingValuation[]
}

/** Reads a breakdown, live or stored. Null when the stored one has no holdings to read. */
const coverageOf = (breakdown: unknown): Coverage | null => {
  const holdings = (breakdown as { holdings?: unknown } | null | undefined)?.holdings
  if (!Array.isArray(holdings)) {
    return null
  }
  const valued = new Set<number>()
  const unpriced = new Set<number>()
  for (const holding of holdings as readonly Partial<HoldingValuation>[]) {
    if (typeof holding.holdingId !== 'number') {
      continue
    }
    if (typeof holding.value === 'number') {
      valued.add(holding.holdingId)
    } else if (lacksReading(holding)) {
      unpriced.add(holding.holdingId)
    }
  }
  return { valued, unpriced }
}

/** Whether `day` leaves out, for want of a price or a rate, a holding that `other` values. */
const hasPriceGap = (day: Coverage | null, other: Coverage | null): boolean =>
  day !== null && other !== null && [...day.unpriced].some((id) => other.valued.has(id))

interface SnapshotBaseline {
  readonly coverage: Coverage | null
  readonly date: string
  readonly totalValue: number
  readonly observedAt: string | null
}

interface DailyMovement {
  readonly since: string
  readonly previousValue: number
  readonly change: number
  readonly changePct: number | null
}

/** Why there is no move to report, for a caller that words it in another language. */
type NoMovement = 'no-earlier-day' | 'undated' | 'price-gap'

type DailyMovementResult =
  | { readonly movement: DailyMovement; readonly note: null; readonly reason: null }
  | { readonly movement: null; readonly note: string; readonly reason: NoMovement }

const startOfUtcDayMs = (at: Date): number =>
  Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate())

const dayMsOf = (iso: string): number | null => {
  const at = new Date(iso)

  return Number.isNaN(at.getTime()) ? null : startOfUtcDayMs(at)
}

const previousDayClose = <T extends SnapshotBaseline>(
  points: readonly T[],
  asOf: Date,
): T | null => {
  const today = startOfUtcDayMs(asOf)
  const earlier = points
    .flatMap((point) => {
      const day = dayMsOf(point.date)

      return day === null || day >= today ? [] : [{ point, day }]
    })
    .sort((left, right) => left.day - right.day)

  return earlier.at(-1)?.point ?? null
}

const dailyMovement = (today: DayTotal, previous: SnapshotBaseline | null): DailyMovementResult => {
  if (previous === null) {
    return { movement: null, note: NO_EARLIER_DAY, reason: 'no-earlier-day' }
  }

  const since = previous.observedAt

  if (since === null) {
    return { movement: null, note: UNDATED_BASELINE, reason: 'undated' }
  }

  const covered = coverageOf(today)

  if (hasPriceGap(covered, previous.coverage) || hasPriceGap(previous.coverage, covered)) {
    return { movement: null, note: PRICE_GAP, reason: 'price-gap' }
  }

  const change = today.netWorth - previous.totalValue

  return {
    movement: {
      since,
      previousValue: previous.totalValue,
      change: roundTo(change, CHANGE_PRECISION),
      changePct:
        previous.totalValue === 0
          ? null
          : // Against the size of the earlier total, so paying down a net debt reads as a rise.
            roundTo((change / Math.abs(previous.totalValue)) * PERCENT, CHANGE_PRECISION),
    },
    note: null,
    reason: null,
  }
}

export type { Coverage, DailyMovement, DailyMovementResult, DayTotal, NoMovement, SnapshotBaseline }
export {
  BASE_CURRENCY_CHANGED,
  coverageOf,
  dailyMovement,
  hasPriceGap,
  NO_EARLIER_DAY,
  PRICE_GAP,
  previousDayClose,
  UNDATED_BASELINE,
}
