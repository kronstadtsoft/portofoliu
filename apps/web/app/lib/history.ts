import { type Coverage, hasPriceGap } from '@portfolio/shared'
import type { TrendPoint } from '../components/charts'
import { phrase } from '../i18n/text'

export const HISTORY_RANGES = ['30d', 'ytd', '1y', 'all'] as const

export type HistoryRange = (typeof HISTORY_RANGES)[number]

export const HISTORY_RANGE_LABELS: Record<HistoryRange, string> = {
  '30d': phrase('30 days'),
  ytd: phrase('Year to date'),
  '1y': phrase('1 year'),
  all: phrase('All'),
}

export const DEFAULT_RANGE: HistoryRange = '30d'

const DAY_MS = 86_400_000

const RANGE_DAYS = { '30d': 30, '1y': 365 } as const

export function historyRangeOf(raw: string | null): HistoryRange {
  return HISTORY_RANGES.find((range) => range === raw) ?? DEFAULT_RANGE
}

/** Midnight UTC on the first day the range covers, or null when it reaches back to the start. */
export function rangeStart(range: HistoryRange, now: Date): string | null {
  if (range === 'all') {
    return null
  }
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  if (range === 'ytd') {
    return new Date(Date.UTC(now.getUTCFullYear(), 0, 1)).toISOString()
  }
  return new Date(today - (RANGE_DAYS[range] - 1) * DAY_MS).toISOString()
}

export interface StoredTotal {
  readonly coverage: Coverage | null
  readonly date: string
  readonly totalValue: number
  readonly baseCurrency: string
}

export interface History {
  readonly points: readonly TrendPoint[]
  /** Calendar days the range covers, from its first recorded total to its last. */
  readonly days: number
  /** Days in that span with no total stored at all. */
  readonly missing: number
  /** Days in that span stored in another base currency, which cannot be compared. */
  readonly excluded: number
  /** Days in that span that left out holdings because a price or a rate was missing. */
  readonly incomplete: number
  /** Leading days stored at zero, before anything was recorded, which the line starts after. */
  readonly trimmed: number
  /** Null when there is no line, or when it starts from zero and a percentage would be infinite. */
  readonly changePct: number | null
}

/** Past this a holding without a price is how the ledger stands, not a passing failure. */
const GAP_DAYS = 7

const dayOf = (date: string): number => Math.floor(Date.parse(date) / DAY_MS)

/** Where to read totals from: a little before the range, so its first day has one to compare with. */
export function readFrom(range: HistoryRange, now: Date): string | null {
  const start = rangeStart(range, new Date(now.getTime() - DAY_MS))
  return start === null ? null : new Date(Date.parse(start) - GAP_DAYS * DAY_MS).toISOString()
}

/** The days that lost a price the last whole day had. Joining the line to one would read as a loss. */
function priceGaps(totals: readonly StoredTotal[]): ReadonlySet<StoredTotal> {
  const gaps = new Set<StoredTotal>()
  let whole: StoredTotal | null = null
  for (const total of totals) {
    if (
      whole !== null &&
      dayOf(total.date) - dayOf(whole.date) <= GAP_DAYS &&
      hasPriceGap(total.coverage, whole.coverage)
    ) {
      gaps.add(total)
    } else {
      whole = total
    }
  }
  return gaps
}

/**
 * The daily totals a trend may honestly draw. The span starts at the first day anything was
 * recorded; inside it every day is exactly one of drawn, missing, incomplete, or stored in
 * another base currency, so the page can say what the line leaves out.
 */
export function historyOf(
  stored: readonly StoredTotal[],
  baseCurrency: string,
  since: string | null,
): History {
  const sorted = [...stored].sort((left, right) => left.date.localeCompare(right.date))
  const gaps = priceGaps(sorted.filter((point) => point.baseCurrency === baseCurrency))
  const inRange = sorted.filter((point) => since === null || point.date >= since)
  const start = inRange.findIndex((point) => point.totalValue !== 0)
  const recorded = start === -1 ? [] : inRange.slice(start)
  const trimmed = start === -1 ? inRange.length : start
  const comparable = recorded.filter((point) => point.baseCurrency === baseCurrency)
  const points = comparable
    .filter((point) => !gaps.has(point))
    .map((point) => ({
      date: point.date,
      value: point.totalValue,
    }))
  const storedDays = new Set(recorded.map((point) => dayOf(point.date)))
  const comparableDays = new Set(comparable.map((point) => dayOf(point.date)))
  const [first] = recorded
  const last = recorded.at(-1)
  const days =
    first === undefined || last === undefined ? 0 : dayOf(last.date) - dayOf(first.date) + 1
  const [from] = points
  const to = points.at(-1)
  return {
    points,
    days,
    missing: days - storedDays.size,
    excluded: [...storedDays].filter((day) => !comparableDays.has(day)).length,
    incomplete: comparable.length - points.length,
    trimmed,
    changePct:
      from === undefined || to === undefined || points.length < 2 || from.value === 0
        ? null
        : ((to.value - from.value) / Math.abs(from.value)) * 100,
  }
}
