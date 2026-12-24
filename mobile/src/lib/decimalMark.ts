import { type DecimalEntry, type DecimalMark, parseDecimal } from '@portfolio/shared'
import { getLocales } from 'expo-localization'

let mark: DecimalMark | null = null

/**
 * The decimal mark this phone's number keypad types; it often offers no other. Read once, since
 * every number field asks on every keystroke; a changed region counts from the next start.
 */
export function deviceDecimalMark(): DecimalMark {
  mark ??= getLocales()[0]?.decimalSeparator === ',' ? ',' : '.'
  return mark
}

export function readDecimal(raw: string): DecimalEntry {
  return parseDecimal(raw, deviceDecimalMark())
}
