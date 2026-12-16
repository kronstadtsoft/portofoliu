import { type HoldingValuation, oldestOf } from '@portfolio/shared'

export function lastConfirmedAt(
  holding: HoldingValuation,
  manualAsOf: ReadonlyMap<number, string | null>,
): string | null {
  const { issues } = holding
  return oldestOf([
    issues.includes('stale-price') ? holding.priceCheckedAt : null,
    issues.includes('stale-fx') ? (holding.fxBasis?.checkedAt ?? null) : null,
    issues.includes('stale-manual-value') ? (manualAsOf.get(holding.holdingId) ?? null) : null,
  ])
}
