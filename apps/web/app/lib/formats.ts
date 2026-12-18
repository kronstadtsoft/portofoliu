import { dayIn, type ValuationIssue } from '@portfolio/shared'

const LOCALE = 'en-IE'

const PERCENT_DIGITS = 1

const QUANTITY_FORMAT = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 8 })

const MULTIPLIER_FORMAT = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 7 })

// Calendar days (a trade date, a snapshot key, a calendar entry) are stored as midnight UTC and
// read in UTC; only instants are shown in the member's zone.
const CALENDAR_ZONE = 'UTC'

const DAY_OPTIONS: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }

const SHORT_DAY_OPTIONS: Intl.DateTimeFormatOptions = {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
}

const WEEKDAY_OPTIONS: Intl.DateTimeFormatOptions = {
  weekday: 'short',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
}

const TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
}

const MONTH_OPTIONS: Intl.DateTimeFormatOptions = { month: 'long', year: 'numeric' }

const FORMATTERS = new Map<string, Intl.DateTimeFormat>()

function formatterFor(options: Intl.DateTimeFormatOptions, timeZone: string): Intl.DateTimeFormat {
  const key = `${JSON.stringify(options)}|${timeZone}`
  const known = FORMATTERS.get(key)
  if (known !== undefined) {
    return known
  }
  const made = new Intl.DateTimeFormat(LOCALE, { ...options, timeZone })
  FORMATTERS.set(key, made)
  return made
}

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

/** The calendar day it is in `timeZone`, keyed the way calendar days are stored. */
export function startOfDayIn(at: Date, timeZone: string): string {
  return `${dayIn(at, timeZone)}T00:00:00.000Z`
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
  return at === null ? null : formatterFor(DAY_OPTIONS, CALENDAR_ZONE).format(at)
}

/** The day an instant falls on in the member's zone. */
export function formatDayOf(iso: string | null, timeZone: string): string | null {
  const at = parseDate(iso)
  return at === null ? null : formatterFor(DAY_OPTIONS, timeZone).format(at)
}

export function formatDayLong(iso: string | null): string | null {
  const at = parseDate(iso)
  return at === null ? null : formatterFor(WEEKDAY_OPTIONS, CALENDAR_ZONE).format(at)
}

export function formatMonth(at: Date): string {
  return formatterFor(MONTH_OPTIONS, CALENDAR_ZONE).format(at)
}

export function formatShortDay(iso: string | null, timeZone: string): string | null {
  const at = parseDate(iso)
  return at === null ? null : formatterFor(SHORT_DAY_OPTIONS, timeZone).format(at)
}

function stampOf(at: Date, timeZone: string): string {
  return `${formatterFor(SHORT_DAY_OPTIONS, timeZone).format(at)}, ${formatterFor(TIME_OPTIONS, timeZone).format(at)}`
}

export function formatStamp(iso: string | null, timeZone: string): string | null {
  const at = parseDate(iso)
  return at === null ? null : stampOf(at, timeZone)
}

export interface Since {
  readonly stamp: string
  readonly day: string
}

export function formatSince(iso: string | null, timeZone: string): Since | null {
  const at = parseDate(iso)
  return at === null
    ? null
    : { stamp: stampOf(at, timeZone), day: formatterFor(SHORT_DAY_OPTIONS, timeZone).format(at) }
}
