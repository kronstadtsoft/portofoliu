import { type LabelLocale, priceDigits, type ValuationIssue } from '@portfolio/shared'

const MINUS = '\u2212'

export type LocaleCode = LabelLocale

function intlLocale(locale: LocaleCode): string {
  return locale === 'ro' ? 'ro-RO' : 'en-IE'
}

type FormatOptions = Intl.NumberFormatOptions | Intl.DateTimeFormatOptions

/** Building a formatter costs far more than using one, and a list asks for the same few per row. */
function kept<F>(build: (locale: string, options: FormatOptions) => F) {
  const made = new Map<string, F>()
  return (locale: LocaleCode, options: FormatOptions): F => {
    const key = `${locale} ${JSON.stringify(options)}`
    const formatter = made.get(key) ?? build(intlLocale(locale), options)
    made.set(key, formatter)
    return formatter
  }
}

const numbers = kept(
  (locale, options) => new Intl.NumberFormat(locale, options as Intl.NumberFormatOptions),
)
const dates = kept(
  (locale, options) => new Intl.DateTimeFormat(locale, options as Intl.DateTimeFormatOptions),
)

export function rounded(value: number, digits: number): number {
  const shown = Number(value.toFixed(digits))
  return shown === 0 ? 0 : shown
}

export function formatNumber(value: number, digits: number, locale: LocaleCode = 'en'): string {
  return numbers(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits })
    .format(rounded(value, digits))
    .replace('-', MINUS)
}

export interface MoneyFormatOptions {
  readonly whole?: boolean
  /** Of one unit, so that a small one shows its figures. */
  readonly price?: boolean
  readonly owed?: boolean
  readonly locale?: LocaleCode
}

/**
 * Formats an editorial money figure with typographic minus (`\u2212`) for negatives and owed
 * liabilities, joined to its currency code with a non-breaking space.
 */
export function formatMoney(
  amount: number,
  currency: string,
  options: MoneyFormatOptions = {},
): string {
  const { whole = false, price = false, owed = false, locale = 'en' } = options
  const signed = owed && amount > 0 ? -amount : amount
  const digits = whole ? 0 : price ? priceDigits(amount) : 2
  const num = formatNumber(signed, digits, locale)
  return `${num}\u00A0${currency}`
}

export function formatSignedPct(value: number, digits = 1, locale: LocaleCode = 'en'): string {
  const shown = rounded(value, digits)
  const prefix = shown > 0 ? '+' : ''
  return `${prefix}${formatNumber(shown, digits, locale)}%`
}

export function formatWeight(
  value: number | null,
  grossAssets: number,
  locale: LocaleCode = 'en',
): string {
  if (value === null || grossAssets <= 0) {
    return '—'
  }
  return `${formatNumber((value / grossAssets) * 100, 1, locale)}%`
}

export function formatQuantity(
  value: number,
  locale: LocaleCode = 'en',
  maximumFractionDigits = 8,
): string {
  return numbers(locale, { maximumFractionDigits }).format(value)
}

/** The day it is on this phone, as YYYY-MM-DD. */
export function localDay(now: Date): string {
  const pad = (part: number): string => String(part).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function formatIsoDay(iso: string | null, locale: LocaleCode = 'en'): string {
  if (!iso) {
    return '—'
  }
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return iso.slice(0, 10)
  }
  return dates(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
}

/** A month written as `2027-01`, in words. */
export function formatIsoMonth(month: string, locale: LocaleCode): string {
  const words = dates(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00.000Z`),
  )
  // Romanian writes months in lower case, but here one always starts a line.
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** When a reading dates from. A value the member dated carries a day, stored as its midnight UTC. */
export function sinceDay(
  since: { readonly at?: string; readonly day: string },
  timeZone: string,
  locale: LocaleCode,
): string {
  if (!since.at) {
    return since.day
  }
  const zone = since.at.endsWith('T00:00:00.000Z') ? 'UTC' : timeZone
  return instant(since.at, zone, locale, { dateStyle: 'medium' })
}

export function formatStamp(iso: string, timeZone: string, locale: LocaleCode): string {
  return instant(iso, timeZone, locale, { dateStyle: 'medium', timeStyle: 'short' })
}

function instant(
  iso: string,
  timeZone: string,
  locale: LocaleCode,
  style: Intl.DateTimeFormatOptions,
): string {
  const at = new Date(iso)
  return Number.isNaN(at.getTime()) ? iso : dates(locale, { ...style, timeZone }).format(at)
}

export const ISSUE_LABELS: Record<LocaleCode, Record<ValuationIssue, string>> = {
  en: {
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
  },
  ro: {
    'missing-symbol': 'fără simbol',
    'missing-price': 'fără preț',
    'stale-price': 'preț vechi',
    'missing-fx': 'fără curs valutar',
    'stale-fx': 'curs vechi',
    'missing-manual-value': 'fără valoare manuală',
    'stale-manual-value': 'valoare manuală veche',
    'undated-manual-value': 'valoare nedatată',
    'invalid-multiplier': 'multiplicator invalid',
    suspended: 'tranzacționare suspendată',
    'delisted-unvalued': 'delistat',
  },
}
