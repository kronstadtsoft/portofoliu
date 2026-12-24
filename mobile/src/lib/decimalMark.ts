import { type DecimalEntry, type DecimalMark, parseDecimal } from '@portfolio/shared'
import { getLocales } from 'expo-localization'

/** The decimal mark this phone's number keypad types; it often offers no other. */
export function deviceDecimalMark(): DecimalMark {
  return getLocales()[0]?.decimalSeparator === ',' ? ',' : '.'
}

export function readDecimal(raw: string): DecimalEntry {
  return parseDecimal(raw, deviceDecimalMark())
}
