import type { TrendPoint } from '../components/charts'

export const HISTORY_RANGES = ['30d', 'ytd', '1y', 'all'] as const

export type HistoryRange = (typeof HISTORY_RANGES)[number]

export const HISTORY_RANGE_LABELS: Record<HistoryRange, string> = {
  '30d': '30 days',
  ytd: 'Year to date',
  '1y': '1 year',
  all: 'All',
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
  readonly date: string
  readonly totalValue: number
  readonly baseCurrency: string
}

export interface History {
  readonly points: readonly TrendPoint[]
  /** Calendar days from the first point to the last, both counted. */
  readonly days: number
  /** Days inside that span with no stored total. */
  readonly missing: number
  /** Totals stored in another base currency, which cannot be compared and are left out. */
  readonly excluded: number
  readonly changePct: number | null
}

/**
 * The daily totals a trend may honestly draw: only those in today's base currency, with the
 * gaps and the exclusions counted so the page can say what the line leaves out.
 */
export function historyOf(
  stored: readonly StoredTotal[],
  baseCurrency: string,
  since: string | null,
): History {
  const inRange = stored.filter((point) => since === null || point.date >= since)
  const points = inRange
    .filter((point) => point.baseCurrency === baseCurrency)
    .map((point) => ({ date: point.date, value: point.totalValue }))
  const [first] = points
  const last = points.at(-1)
  const days =
    first === undefined || last === undefined
      ? 0
      : Math.round((Date.parse(last.date) - Date.parse(first.date)) / DAY_MS) + 1
  return {
    points,
    days,
    missing: Math.max(days - points.length, 0),
    excluded: inRange.length - points.length,
    changePct:
      first === undefined || last === undefined || points.length < 2 || first.value === 0
        ? null
        : ((last.value - first.value) / Math.abs(first.value)) * 100,
  }
}
