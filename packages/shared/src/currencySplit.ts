import { type CurrencyCode, type HoldingKind, isLiabilityKind } from './types'

export interface CurrencyShare {
  readonly currency: CurrencyCode
  /** The total in the base currency, so the shares compare. */
  readonly value: number
}

/**
 * What is owned, by the currency each holding is priced or valued in, largest first. Debts and
 * holdings without a value are left out, as they are from the category split.
 */
export function currencySplit(
  holdings: readonly {
    readonly kind: HoldingKind
    readonly nativeCurrency: CurrencyCode | null
    readonly value: number | null
  }[],
): readonly CurrencyShare[] {
  const totals = new Map<CurrencyCode, number>()
  for (const { kind, nativeCurrency, value } of holdings) {
    if (nativeCurrency !== null && value !== null && value > 0 && !isLiabilityKind(kind)) {
      totals.set(nativeCurrency, (totals.get(nativeCurrency) ?? 0) + value)
    }
  }
  return [...totals]
    .map(([currency, value]) => ({ currency, value }))
    .sort((left, right) => right.value - left.value)
}
