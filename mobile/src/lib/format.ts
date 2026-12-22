import type { ValuationIssue } from '@portfolio/shared'

const MINUS = '\u2212'

export type LocaleCode = 'en' | 'ro'

function intlLocale(locale: LocaleCode): string {
  return locale === 'ro' ? 'ro-RO' : 'en-IE'
}

export function rounded(value: number, digits: number): number {
  const shown = Number(value.toFixed(digits))
  return shown === 0 ? 0 : shown
}

export function formatNumber(value: number, digits: number, locale: LocaleCode = 'en'): string {
  return rounded(value, digits)
    .toLocaleString(intlLocale(locale), {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })
    .replace('-', MINUS)
}

export interface MoneyFormatOptions {
  readonly whole?: boolean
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
  const { whole = false, owed = false, locale = 'en' } = options
  const signed = owed && amount > 0 ? -amount : amount
  const digits = whole ? 0 : 2
  const num = formatNumber(signed, digits, locale)
  return `${num}\u00A0${currency}`
}

export function formatSignedPct(value: number, digits = 1, locale: LocaleCode = 'en'): string {
  const shown = rounded(value, digits)
  const prefix = shown > 0 ? '+' : ''
  return `${prefix}${formatNumber(shown, digits, locale)}%`
}

export function formatWeight(value: number | null, grossAssets: number): string {
  if (value === null || grossAssets <= 0) {
    return '—'
  }
  return `${((value / grossAssets) * 100).toFixed(1)}%`
}

export function formatQuantity(value: number, locale: LocaleCode = 'en'): string {
  return new Intl.NumberFormat(intlLocale(locale), { maximumFractionDigits: 6 }).format(value)
}

/** Parses user decimal input accepting either `.` or `,` as the decimal separator. */
export function parseDecimalInput(raw: string): number | null {
  const cleaned = raw.trim().replaceAll(/\s+/g, '').replace(',', '.')
  if (cleaned === '') {
    return null
  }
  const num = Number(cleaned)
  return Number.isFinite(num) ? num : null
}

export function formatIsoDay(iso: string | null, locale: LocaleCode = 'en'): string {
  if (!iso) {
    return '—'
  }
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return iso.slice(0, 10)
  }
  return new Intl.DateTimeFormat(intlLocale(locale), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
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
