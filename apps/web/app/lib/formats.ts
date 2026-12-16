import type { ValuationIssue } from '@portfolio/shared'

const LOCALE = 'en-IE'

const PERCENT_DIGITS = 1

const QUANTITY_FORMAT = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 8 })

const MULTIPLIER_FORMAT = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 7 })

const DAY_FORMAT = new Intl.DateTimeFormat(LOCALE, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

const SHORT_DAY_FORMAT = new Intl.DateTimeFormat(LOCALE, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})

const WEEKDAY_FORMAT = new Intl.DateTimeFormat(LOCALE, {
  weekday: 'short',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

const TIME_FORMAT = new Intl.DateTimeFormat(LOCALE, {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
})

const MONTH_FORMAT = new Intl.DateTimeFormat(LOCALE, {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

export const ISSUE_LABELS: Record<ValuationIssue, string> = {
  'missing-symbol': 'no symbol',
  'missing-price': 'no price',
  'stale-price': 'stale price',
  'missing-fx': 'no FX rate',
  'stale-fx': 'stale FX rate',
  'missing-manual-value': 'no manual value',
  'stale-manual-value': 'stale manual value',
  'undated-manual-value': 'undated manual value',
  'invalid-multiplier': 'invalid unit multiplier',
  suspended: 'trading suspended',
  'delisted-unvalued': 'delisted',
}

/** Midnight UTC on the day `at` falls in, as an ISO stamp CMS date filters accept. */
export function startOfUtcDay(at: Date): string {
  const copy = new Date(at.getTime())
  copy.setUTCHours(0, 0, 0, 0)
  return copy.toISOString()
}

function parseDate(iso: string | null): Date | null {
  if (iso === null || iso === '') {
    return null
  }
  const at = new Date(iso)
  return Number.isNaN(at.getTime()) ? null : at
}

/**
 * The figure as it will be shown. Sign and tone are read from this, never from the raw value, so
 * a move too small to show is a neutral, unsigned zero rather than a red "−0.00".
 */
export function rounded(value: number, digits: number): number {
  const shown = Number(value.toFixed(digits))
  return shown === 0 ? 0 : shown
}

/** For display only: a negative figure carries a typographic minus, not a hyphen. */
export function formatNumber(value: number, digits: number): string {
  return rounded(value, digits)
    .toLocaleString(LOCALE, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })
    .replace('-', '\u2212')
}

export function formatQuantity(value: number): string {
  return QUANTITY_FORMAT.format(value)
}

export function formatMultiplier(value: number): string {
  return MULTIPLIER_FORMAT.format(value)
}

/** What a liability shows where an asset shows its share of gross assets. */
export const OWED_WEIGHT = 'owed'

export function formatWeight(value: number | null, total: number): string {
  if (value === null || total <= 0) {
    return '—'
  }
  return `${((value / total) * 100).toFixed(PERCENT_DIGITS)}%`
}

export function formatSignedPct(value: number, digits = PERCENT_DIGITS): string {
  return `${rounded(value, digits) > 0 ? '+' : ''}${formatNumber(value, digits)}%`
}

export function formatDay(iso: string | null): string | null {
  const at = parseDate(iso)
  return at === null ? null : DAY_FORMAT.format(at)
}

export function formatDayLong(iso: string | null): string | null {
  const at = parseDate(iso)
  return at === null ? null : WEEKDAY_FORMAT.format(at)
}

export function formatMonth(at: Date): string {
  return MONTH_FORMAT.format(at)
}

export function formatShortDay(iso: string | null): string | null {
  const at = parseDate(iso)
  return at === null ? null : SHORT_DAY_FORMAT.format(at)
}

function stampOf(at: Date): string {
  return `${SHORT_DAY_FORMAT.format(at)}, ${TIME_FORMAT.format(at)} UTC`
}

export function formatStamp(iso: string | null): string | null {
  const at = parseDate(iso)
  return at === null ? null : stampOf(at)
}

export interface Since {
  readonly stamp: string
  readonly day: string
}

export function formatSince(iso: string | null): Since | null {
  const at = parseDate(iso)
  return at === null ? null : { stamp: stampOf(at), day: SHORT_DAY_FORMAT.format(at) }
}
