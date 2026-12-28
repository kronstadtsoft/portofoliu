/**
 * How a typed number is read. Every money and quantity field goes through here: on the website,
 * in the browser for the live echo and on the server for the save, and in the mobile app. So a
 * number reads the same wherever it is typed.
 *
 * Accepted: digits, one optional leading minus (hyphen or U+2212), a decimal mark, and thousands
 * groups separated by a comma, a point or a space (ordinary, no-break U+00A0, narrow no-break
 * U+202F or thin U+2009). Groups after the first are exactly three digits.
 *
 * - Both a comma and a point: the one written last is the decimal mark and appears once;
 *   the other groups thousands. `1,234.56` and `1.234,56` are both 1234.56.
 * - Space grouping plus one comma or point: that mark is decimal. `1 234,56` is 1234.56.
 * - The same mark more than once: it groups thousands. `1.234.567` is 1234567.
 * - One comma or point not followed by exactly three digits: it is decimal. `1,5` is 1.5.
 * - One comma or point followed by exactly three digits, after a whole part of one to three
 *   digits that is not 0, is ambiguous: `1,234` and `1.234`. It is read the way this app writes
 *   numbers, comma for thousands and point for decimals, so `1,234` is 1234 and `1.234` is
 *   1.234, and the field says so in a warning rather than quietly. A phone keypad may offer only
 *   the comma. There the caller names it as the decimal mark, and the two readings swap.
 *
 * Refused, never guessed: exponents (`1e5`), letters, currency signs, a mark with no digit after
 * it, two decimal marks, groups of the wrong length, and mixing space and mark grouping.
 * Empty is its own answer, so a caller can tell "left blank" from "could not read".
 */

export type DecimalMark = ',' | '.'

export type DecimalEntry =
  | { readonly kind: 'empty' }
  | { readonly kind: 'invalid'; readonly reason: string }
  | { readonly kind: 'number'; readonly value: number; readonly ambiguous: Ambiguity | null }

/** Set when the entry matched the ambiguous shape; `other` is what the other reading would be. */
export interface Ambiguity {
  readonly mark: DecimalMark
  readonly other: number
}

const SPACES = /\s/gu

const MINUS = /^[-−]/u

const DIGITS_ONLY = /^\d+$/u

const SHAPE = /^[\d.,\s]+$/u

// `01,234`: no one groups thousands after a zero, and reading it as 1.234 would be a guess.
const LEADING_ZERO = /^0\d.*[.,]\d{3}(?!\d)/u

const EXPONENT = /\d[eE][-+]?\d/u

export const NOT_A_NUMBER = 'Write a number, such as 1234.56 or 1.234,56.'

const NO_EXPONENT = 'Write the number out in full; 1e5 notation is not read.'

export const BAD_GROUPS = 'The thousands groups do not look right. Write it as 1234.56 or 1,234.56.'

const invalid = (reason: string): DecimalEntry => ({ kind: 'invalid', reason })

function groupsAreValid(whole: string, separator: string): boolean {
  if (separator === '') {
    return DIGITS_ONLY.test(whole)
  }
  const groups = whole.split(separator)
  const [first, ...rest] = groups
  if (first === undefined || !/^\d{1,3}$/u.test(first)) {
    return false
  }
  return rest.every((group) => /^\d{3}$/u.test(group))
}

function count(text: string, mark: string): number {
  return text.split(mark).length - 1
}

interface Split {
  readonly whole: string
  readonly fraction: string | null
  readonly grouping: string
}

function splitOn(body: string, decimal: DecimalMark | null, grouping: string): Split | null {
  if (decimal === null) {
    return { whole: body, fraction: null, grouping }
  }
  const at = body.lastIndexOf(decimal)
  const whole = body.slice(0, at)
  const fraction = body.slice(at + 1)
  if (!DIGITS_ONLY.test(fraction) || whole.includes(decimal)) {
    return null
  }
  return { whole, fraction, grouping }
}

function compose(negative: boolean, split: Split): number | null {
  const whole = split.whole === '' ? '0' : split.whole.split(split.grouping || ' ').join('')
  const text = `${negative ? '-' : ''}${whole}${split.fraction === null ? '' : `.${split.fraction}`}`
  const value = Number(text)
  return Number.isFinite(value) ? (Object.is(value, -0) ? 0 : value) : null
}

function decide(
  body: string,
  spaced: boolean,
  decimalMark: DecimalMark,
): { split: Split | null; ambiguous: DecimalMark | null } {
  const commas = count(body, ',')
  const points = count(body, '.')
  if (spaced) {
    if (commas + points > 1) {
      return { split: null, ambiguous: null }
    }
    const mark = commas === 1 ? ',' : points === 1 ? '.' : null
    return { split: splitOn(body, mark, ' '), ambiguous: null }
  }
  if (commas > 0 && points > 0) {
    const decimal = body.lastIndexOf(',') > body.lastIndexOf('.') ? ',' : '.'
    const grouping = decimal === ',' ? '.' : ','
    return { split: splitOn(body, decimal, grouping), ambiguous: null }
  }
  const mark = commas > 0 ? ',' : points > 0 ? '.' : null
  if (mark === null) {
    return { split: { whole: body, fraction: null, grouping: '' }, ambiguous: null }
  }
  if (count(body, mark) > 1) {
    return { split: { whole: body, fraction: null, grouping: mark }, ambiguous: null }
  }
  const [whole = '', fraction = ''] = body.split(mark)
  const looksGrouped = /^[1-9]\d{0,2}$/u.test(whole) && /^\d{3}$/u.test(fraction)
  if (looksGrouped && mark !== decimalMark) {
    return { split: { whole: body, fraction: null, grouping: mark }, ambiguous: mark }
  }
  return { split: splitOn(body, mark, ''), ambiguous: looksGrouped ? mark : null }
}

export function parseDecimal(raw: string, decimalMark: DecimalMark = '.'): DecimalEntry {
  const trimmed = raw.trim()
  if (trimmed === '') {
    return { kind: 'empty' }
  }
  const negative = MINUS.test(trimmed)
  const unsigned = negative ? trimmed.slice(1).trimStart() : trimmed
  if (EXPONENT.test(unsigned)) {
    return invalid(NO_EXPONENT)
  }
  if (!SHAPE.test(unsigned) || !/\d/u.test(unsigned)) {
    return invalid(NOT_A_NUMBER)
  }
  const spaced = /\s/u.test(unsigned)
  const body = unsigned.replace(SPACES, ' ')
  if (LEADING_ZERO.test(body)) {
    return invalid(BAD_GROUPS)
  }
  const { split, ambiguous } = decide(body, spaced, decimalMark)
  if (split === null) {
    return invalid(NOT_A_NUMBER)
  }
  if (split.whole !== '' && !groupsAreValid(split.whole, split.grouping)) {
    return invalid(BAD_GROUPS)
  }
  const value = compose(negative, split)
  if (value === null) {
    return invalid(NOT_A_NUMBER)
  }
  if (ambiguous === null) {
    return { kind: 'number', value, ambiguous: null }
  }
  const [whole = '', fraction = ''] = body.split(ambiguous)
  const other = Number(
    `${negative ? '-' : ''}${ambiguous === decimalMark ? `${whole}${fraction}` : `${whole}.${fraction}`}`,
  )
  return { kind: 'number', value, ambiguous: { mark: ambiguous, other } }
}

/**
 * A total of money, where no currency here has three decimals: `24,000` and `24.000` are both
 * twenty-four thousand, whichever mark the phone's keypad types. `other` stays set, so the field
 * still says how it read the entry.
 */
export function parseTotal(raw: string, decimalMark: DecimalMark = '.'): DecimalEntry {
  const entry = parseDecimal(raw, decimalMark)
  if (entry.kind !== 'number' || entry.ambiguous === null) {
    return entry
  }
  const { value, ambiguous } = entry
  const grouped = Math.abs(value) >= Math.abs(ambiguous.other)
  return grouped
    ? entry
    : { ...entry, value: ambiguous.other, ambiguous: { mark: ambiguous.mark, other: value } }
}

const ECHO_LOCALE = 'en-IE'

/** The number as this app writes it, with every digit the member typed. */
export function echoOf(value: number, locale: string = ECHO_LOCALE): string {
  return value.toLocaleString(locale, { maximumFractionDigits: 20 }).replace('-', '−')
}

const EXPONENT_FORM = /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/u

/** A stored number as a field's starting text: in full, since `5e-7` is not read back. */
export function plainDecimal(value: number): string {
  const text = String(value)
  const parts = EXPONENT_FORM.exec(text)
  if (parts === null) {
    return text
  }
  const [, sign = '', whole = '', fraction = '', exponent = '0'] = parts
  const digits = `${whole}${fraction}`
  const point = whole.length + Number(exponent)
  return point <= 0
    ? `${sign}0.${'0'.repeat(-point)}${digits}`
    : `${sign}${digits.padEnd(point, '0')}`
}

/** What the field says under an ambiguous entry. */
export function ambiguityNote(value: number, ambiguity: Ambiguity, locale?: string): string {
  const read = echoOf(value, locale)
  const other = echoOf(ambiguity.other, locale)
  return ambiguity.mark === ','
    ? `Read as ${read}: a single comma before three digits groups thousands. For ${other}, type it with a point.`
    : `Read as ${read}: a single point is a decimal point. For ${other}, type it without the point.`
}

/**
 * Sent by a decimal field once its live reading is on screen. An ambiguous entry is saved only
 * from a field that showed the member how it was read; one sent before the page was ready, or
 * without JavaScript, is refused instead of being saved at a thousandth or a thousand times.
 */
export const ECHOED_FIELD = 'decimal-echoed'

/** Why an ambiguous entry nobody saw the reading of was refused. */
export function ambiguityRefusal(value: number, ambiguity: Ambiguity, locale?: string): string {
  return `This could mean ${echoOf(value, locale)} or ${echoOf(ambiguity.other, locale)}. Type it without a thousands separator so it reads one way only.`
}
