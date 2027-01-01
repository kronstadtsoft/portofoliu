// Whole, or in the groups it is printed in. Any other spacing is a name, such as `Vanguard 2050`.
const ISIN_SHAPE =
  /^(?:[A-Z]{2}[A-Z0-9]{9}\d|[A-Z]{2}[A-Z0-9]{2} [A-Z0-9]{4} [A-Z0-9]{3}\d|[A-Z]{2}-[A-Z0-9]{9}-\d)$/

/** The check of ISO 6166: letters become two digits, then the Luhn sum. */
const hasIsinCheckDigit = (isin: string): boolean => {
  const digits = [...isin].map((char) => Number.parseInt(char, 36)).join('')
  const sum = [...digits].reverse().reduce((total, char, index) => {
    const digit = Number(char) * (index % 2 === 0 ? 1 : 2)

    return total + (digit > 9 ? digit - 9 : digit)
  }, 0)

  return sum % 10 === 0
}

/** The ISIN a text is, without its spaces. `mistyped` when it only looks like one. */
export const readIsin = (text: string): { readonly isin: string } | 'mistyped' | null => {
  const typed = text.trim().toUpperCase()

  if (!ISIN_SHAPE.test(typed)) {
    return null
  }

  const isin = typed.replaceAll(/[ -]/g, '')

  return hasIsinCheckDigit(isin) ? { isin } : 'mistyped'
}

/** The same for a cell of a list, where a mistyped one is no ISIN at all. */
export const isinIn = (text: string): string | null => {
  const read = readIsin(text)

  return read === null || read === 'mistyped' ? null : read.isin
}
