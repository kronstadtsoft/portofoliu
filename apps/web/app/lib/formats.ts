import { dayIn, type ValuationIssue } from '@portfolio/shared'
import { currentLanguage } from '../i18n/language'
import { counted, phrase } from '../i18n/text'

const LOCALES = { en: 'en-IE', ro: 'ro-RO' } as const

/** How the language of the page writes numbers and dates. */
export const locale = (): string => LOCALES[currentLanguage()]

const PERCENT_DIGITS = 1

const QUANTITY_DIGITS = 8

const MULTIPLIER_DIGITS = 7

// Calendar days (a trade date, a snapshot key, a calendar entry) are stored as midnight UTC and
// read in UTC; only instants are shown in the member's zone.
const CALENDAR_ZONE = 'UTC'

const DATE_FORMATS = {
  day: { day: 'numeric', month: 'short', year: 'numeric' },
  shortDay: { weekday: 'short', day: 'numeric', month: 'short' },
  weekday: { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' },
  time: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
  month: { month: 'long', year: 'numeric' },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>

type DateFormat = keyof typeof DATE_FORMATS

const FORMATTERS = new Map<string, Intl.DateTimeFormat>()

function formatterFor(format: DateFormat, timeZone: string): Intl.DateTimeFormat {
  const language = locale()
  const key = `${language}|${format}|${timeZone}`
  const known = FORMATTERS.get(key)
  if (known !== undefined) {
    return known
  }
  const made = new Intl.DateTimeFormat(language, { ...DATE_FORMATS[format], timeZone })
  FORMATTERS.set(key, made)
  return made
}

export const ISSUE_LABELS: Record<ValuationIssue, string> = {
  'missing-symbol': phrase('no symbol'),
  'missing-price': phrase('no price'),
  'stale-price': phrase('stale price'),
  'missing-fx': phrase('no FX rate'),
  'stale-fx': phrase('stale FX rate'),
  'missing-manual-value': phrase('no manual value'),
  'stale-manual-value': phrase('stale manual value'),
  'undated-manual-value': phrase('undated manual value'),
  'invalid-multiplier': phrase('invalid unit multiplier'),
  suspended: phrase('trading suspended'),
  'delisted-unvalued': phrase('delisted'),
}

/** The calendar day it is in `timeZone`, keyed the way calendar days are stored. */
export function startOfDayIn(at: Date, timeZone: string): string {
  return `${dayIn(at, timeZone)}T00:00:00.000Z`
}

export function parseDate(iso: string | null): Date | null {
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
    .toLocaleString(locale(), {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })
    .replace('-', '\u2212')
}

export function formatQuantity(value: number): string {
  return value.toLocaleString(locale(), { maximumFractionDigits: QUANTITY_DIGITS })
}

export function formatMultiplier(value: number): string {
  return value.toLocaleString(locale(), { maximumFractionDigits: MULTIPLIER_DIGITS })
}

/** What a liability shows where an asset shows its share of gross assets. */
export const OWED_WEIGHT = phrase('owed')

export function formatWeight(value: number | null, total: number): string {
  if (value === null || total <= 0) {
    return '—'
  }
  return `${formatNumber((value / total) * 100, PERCENT_DIGITS)}%`
}

export function formatSignedPct(value: number, digits = PERCENT_DIGITS): string {
  return `${rounded(value, digits) > 0 ? '+' : ''}${formatNumber(value, digits)}%`
}

export function formatDay(iso: string | null): string | null {
  const at = parseDate(iso)
  return at === null ? null : formatterFor('day', CALENDAR_ZONE).format(at)
}

/** The day an instant falls on in the member's zone. */
export function formatDayOf(iso: string | null, timeZone: string): string | null {
  const at = parseDate(iso)
  return at === null ? null : formatterFor('day', timeZone).format(at)
}

export function formatDayLong(iso: string | null): string | null {
  const at = parseDate(iso)
  return at === null ? null : formatterFor('weekday', CALENDAR_ZONE).format(at)
}

export function formatMonth(at: Date): string {
  return formatterFor('month', CALENDAR_ZONE).format(at)
}

export function formatShortDay(iso: string | null, timeZone: string): string | null {
  const at = parseDate(iso)
  return at === null ? null : formatterFor('shortDay', timeZone).format(at)
}

function stampOf(at: Date, timeZone: string): string {
  return `${formatterFor('shortDay', timeZone).format(at)}, ${formatterFor('time', timeZone).format(at)}`
}

export function formatStamp(iso: string | null, timeZone: string): string | null {
  const at = parseDate(iso)
  return at === null ? null : stampOf(at, timeZone)
}

export interface Since {
  /** The instant itself, for the phone app, which words dates in its own language. */
  readonly at: string
  readonly stamp: string
  readonly day: string
}

export function formatSince(iso: string | null, timeZone: string): Since | null {
  const at = parseDate(iso)
  return at === null
    ? null
    : {
        at: at.toISOString(),
        stamp: stampOf(at, timeZone),
        day: formatterFor('shortDay', timeZone).format(at),
      }
}

export const holdingCount = (count: number): string => counted(count, 'holding', 'holdings')
