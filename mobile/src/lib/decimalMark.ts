import { type DecimalEntry, type DecimalMark, parseDecimal, parseTotal } from '@portfolio/shared'
import { getLocales } from 'expo-localization'

/** The decimal mark this phone's number keypad types; it often offers no other. */
export function deviceDecimalMark(): DecimalMark {
  return getLocales()[0]?.decimalSeparator === ',' ? ',' : '.'
}

export function readDecimal(raw: string, total = false): DecimalEntry {
  return (total ? parseTotal : parseDecimal)(raw, deviceDecimalMark())
}
