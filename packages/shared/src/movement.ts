import { roundTo } from './conversion'

const CHANGE_PRECISION = 2

const PERCENT = 100

const NO_EARLIER_DAY = 'no stored valuation from an earlier day to compare against yet'

const UNDATED_BASELINE =
  'the stored valuation from the earlier day carries no write time, so the move cannot be honestly dated'

const BASE_CURRENCY_CHANGED =
  'the stored valuations from earlier days were recorded in a different base currency, so there is nothing comparable to measure against yet'

const PRICE_GAP =
  'a price or exchange rate was missing on one of the two days, so the totals cover different holdings and cannot be compared'

/** How many open holdings a stored total covers. Rows written before the counts have neither. */
interface Coverage {
  readonly valuedCount: number | null
  readonly unvaluedCount: number | null
}

interface DayTotal extends Coverage {
  readonly netWorth: number
}

/**
 * Whether `day` leaves out holdings that `other` values, because a price or a rate was missing.
 * Closing a holding lowers the valued count alone, so it is not a gap.
 */
const hasPriceGap = (day: Coverage, other: Coverage): boolean =>
  day.valuedCount !== null &&
  other.valuedCount !== null &&
  day.unvaluedCount !== null &&
  other.unvaluedCount !== null &&
  day.valuedCount < other.valuedCount &&
  day.unvaluedCount > other.unvaluedCount

interface SnapshotBaseline extends Coverage {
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

type DailyMovementResult =
  | { readonly movement: DailyMovement; readonly note: null }
  | { readonly movement: null; readonly note: string }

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
    return { movement: null, note: NO_EARLIER_DAY }
  }

  const since = previous.observedAt

  if (since === null) {
    return { movement: null, note: UNDATED_BASELINE }
  }

  if (hasPriceGap(today, previous) || hasPriceGap(previous, today)) {
    return { movement: null, note: PRICE_GAP }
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
  }
}

export type { Coverage, DailyMovement, DailyMovementResult, DayTotal, SnapshotBaseline }
export {
  BASE_CURRENCY_CHANGED,
  dailyMovement,
  hasPriceGap,
  NO_EARLIER_DAY,
  PRICE_GAP,
  previousDayClose,
  UNDATED_BASELINE,
}
