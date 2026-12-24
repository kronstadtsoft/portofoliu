import type { HoldingValuation } from './networth'

const PERCENT = 100

/** Value less cost, in the currency the cost was paid in. */
interface GainView {
  readonly amount: number
  readonly currency: string
  readonly pct: number
}

/** What a gain on cost adds to a total, in the base currency at today's rates. */
interface GainInBase {
  readonly gain: number
  readonly cost: number
}

/**
 * The gain on cost, stated in the currency the cost was paid in. It needs no historic rate: the
 * value is compared in the cost currency when the holding is priced or valued in it, and in the
 * base currency when the cost was paid in that. Any other pairing would need the rate of the day
 * of purchase, which is not stored, so no gain is claimed.
 */
const gainOnCost = (
  cost: { readonly amount: number; readonly currency: string | null } | null,
  valuation: HoldingValuation | undefined,
  baseCurrency: string,
): { readonly view: GainView; readonly base: GainInBase } | null => {
  if (cost === null || cost.currency === null) {
    return null
  }

  if (valuation === undefined || valuation.value === null || cost.amount <= 0) {
    return null
  }

  const { nativeCurrency, nativeValue, value, fxRate } = valuation
  const inNative = cost.currency === nativeCurrency && nativeValue !== null && nativeValue >= 0

  if (!(inNative || cost.currency === baseCurrency)) {
    return null
  }

  const now = inNative ? nativeValue : value
  const toBase = inNative ? (fxRate ?? (nativeValue > 0 ? value / nativeValue : null)) : 1

  if (toBase === null) {
    return null
  }

  const gain = now - cost.amount

  return {
    view: { amount: gain, currency: cost.currency, pct: (gain / cost.amount) * PERCENT },
    base: { gain: gain * toBase, cost: cost.amount * toBase },
  }
}

export type { GainInBase, GainView }
export { gainOnCost }
