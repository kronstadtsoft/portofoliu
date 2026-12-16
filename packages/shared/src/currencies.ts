import type { NetWorthHolding, NetWorthPrice } from './networth'
import { CURRENCY_CODES, type CurrencyCode } from './types'

const MINOR_UNIT_DIVISOR = 100

const MINOR_UNIT_SHAPE = /^[A-Z]{2}[a-z]$/

const MINOR_UNIT_MAJOR_UNITS: Readonly<Record<string, string>> = {
  GBp: 'GBP',
  GBX: 'GBP',
  ZAc: 'ZAR',
  ILa: 'ILS',
}

interface NormalizedAmount {
  readonly amount: number
  readonly currency: string
}

const normalizeMinorUnits = (amount: number, rawCurrency: string): NormalizedAmount => {
  const code = rawCurrency.trim()
  const mappedMajorUnit = MINOR_UNIT_MAJOR_UNITS[code]

  if (mappedMajorUnit !== undefined) {
    return { amount: amount / MINOR_UNIT_DIVISOR, currency: mappedMajorUnit }
  }

  if (MINOR_UNIT_SHAPE.test(code)) {
    return { amount: amount / MINOR_UNIT_DIVISOR, currency: code.toUpperCase() }
  }

  return { amount, currency: code.toUpperCase() }
}

const isCurrencyCode = (code: string): code is CurrencyCode =>
  (CURRENCY_CODES as readonly string[]).includes(code)

const toCurrencyCode = (code: string | undefined): CurrencyCode | undefined => {
  if (code === undefined) {
    return undefined
  }

  const upper = code.trim().toUpperCase()

  return isCurrencyCode(upper) ? upper : undefined
}

const currenciesInPlay = (
  prices: readonly NetWorthPrice[],
  holdings: readonly NetWorthHolding[],
  base: CurrencyCode,
  held: ReadonlySet<string>,
): readonly CurrencyCode[] => {
  const open = holdings.filter((holding) => holding.closedAt === null)
  const codes = new Set<CurrencyCode>([
    ...prices.filter((price) => held.has(price.symbol)).map((price) => price.currency),
    ...open.flatMap((holding) =>
      holding.manualValue === null ? [] : [holding.manualValue.currency],
    ),
  ])

  codes.delete(base)

  return [...codes].sort()
}

export type { NormalizedAmount }
export { currenciesInPlay, normalizeMinorUnits, toCurrencyCode }
