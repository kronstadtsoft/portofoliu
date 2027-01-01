import { effectiveValuation, type LedgerUpsideBasis } from '@portfolio/shared'
import { asRecord, asText } from './cms-json'

export const ANCHORING_LOOKBACK_DAYS = 30

export const SERIES_LEAD_DAYS = ANCHORING_LOOKBACK_DAYS + 10

export const SERIES_MAX_DAYS = 365

const DAY_MS = 86_400_000

export interface RevisionPoint {
  readonly date: string
  readonly value: number
  readonly basis: LedgerUpsideBasis
  readonly reason: string | null
}

export interface ResearchVersionRow {
  readonly savedAt: string | null
  readonly doc: Record<string, unknown>
}

export interface PricePoint {
  readonly date: string
  readonly price: number
}

export interface PriceRow {
  readonly fetchedAt: string
  readonly price: number
  readonly currency: string
}

export interface RevisionTimelineData {
  readonly revisions: readonly RevisionPoint[]
  readonly prices: readonly PricePoint[]
  readonly currency: string
  /** Earlier values were in another currency, so `revisions` leaves them out. */
  readonly otherCurrency: boolean
  readonly streak: number
  readonly flagged: boolean
  readonly truncated: boolean
}

export interface AnchoringVerdict {
  readonly streak: number
  readonly flagged: boolean
}

export function utcDay(iso: string): string | null {
  const at = new Date(iso)
  return Number.isNaN(at.getTime()) ? null : at.toISOString().slice(0, 10)
}

function shiftDays(iso: string, days: number): string | null {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) {
    return null
  }
  return new Date(at.getTime() + days * DAY_MS).toISOString()
}

/** Whether the note ever held a value in a currency other than the one it has now. */
export function changedCurrency(rows: readonly ResearchVersionRow[]): boolean {
  const held = new Set(
    rows.flatMap((row) => {
      const currency = asText(asRecord(row.doc['intrinsicValue'])?.['currency'])
      return currency === null || effectiveValuation(row.doc) === null ? [] : [currency]
    }),
  )
  return held.size > 1
}

/** The revisions in the currency of now: values in two currencies are not on one scale. */
export function revisionSeries(rows: readonly ResearchVersionRow[]): readonly RevisionPoint[] {
  const points: RevisionPoint[] = []
  let previous: number | null = null
  let previousCurrency: string | null = null
  for (const row of rows) {
    const effective = effectiveValuation(row.doc)
    const currency = asText(asRecord(row.doc['intrinsicValue'])?.['currency'])
    if (currency !== null) {
      if (previousCurrency !== null && currency !== previousCurrency) {
        points.length = 0
        previous = null
      }
      previousCurrency = currency
    }
    if (row.savedAt !== null && effective !== null && effective.value !== previous) {
      points.push({
        date: row.savedAt,
        value: effective.value,
        basis: effective.basis,
        reason: asText(row.doc['revisionReason']),
      })
      previous = effective.value
    }
  }
  return points
}

export function dailyPrices(rows: readonly PriceRow[]): readonly PricePoint[] {
  const byDay = new Map<string, number>()
  const ordered = [...rows].sort((left, right) => left.fetchedAt.localeCompare(right.fetchedAt))
  for (const row of ordered) {
    const day = utcDay(row.fetchedAt)
    if (day !== null) {
      byDay.set(day, row.price)
    }
  }
  return [...byDay.entries()]
    .map(([date, price]) => ({ date, price }))
    .sort((left, right) => left.date.localeCompare(right.date))
}

export function priceSeriesFor(rows: readonly PriceRow[], currency: string): readonly PricePoint[] {
  if (currency === '' || rows.length === 0) {
    return []
  }
  return rows.every((row) => row.currency === currency) ? dailyPrices(rows) : []
}

export function seriesWindowStart(firstRevision: string | null, now: Date): string {
  const floor = new Date(now.getTime() - SERIES_MAX_DAYS * DAY_MS).toISOString()
  const lead = firstRevision === null ? null : shiftDays(firstRevision, -SERIES_LEAD_DAYS)
  return lead === null || lead < floor ? floor : lead
}

function priceOnOrBefore(prices: readonly PricePoint[], day: string): number | null {
  let found: number | null = null
  for (const point of prices) {
    if (point.date > day) {
      break
    }
    found = point.price
  }
  return found
}

function priceDirection(prices: readonly PricePoint[], date: string): number | null {
  const day = utcDay(date)
  const earlier = shiftDays(date, -ANCHORING_LOOKBACK_DAYS)
  if (day === null || earlier === null) {
    return null
  }
  const earlierDay = utcDay(earlier)
  const now = priceOnOrBefore(prices, day)
  const then = earlierDay === null ? null : priceOnOrBefore(prices, earlierDay)
  return now === null || then === null ? null : Math.sign(now - then)
}

export function anchoringStreak(
  points: readonly RevisionPoint[],
  prices: readonly PricePoint[],
  threshold: number,
): AnchoringVerdict {
  let streak = 0
  for (let index = points.length - 1; index > 0; index -= 1) {
    const point = points[index]
    const before = points[index - 1]
    if (point === undefined || before === undefined || point.basis !== before.basis) {
      break
    }
    const moved = Math.sign(point.value - before.value)
    const tracked = priceDirection(prices, point.date)
    if (moved === 0 || tracked === null || tracked === 0 || moved !== tracked) {
      break
    }
    streak += 1
  }
  return { streak, flagged: threshold > 0 && streak >= threshold }
}
