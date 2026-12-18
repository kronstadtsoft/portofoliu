import type { SplitDecision } from '@portfolio/shared'
import type { HoldingDoc, StockSplit } from './cms-docs.server'
import { formatDayOf, formatQuantity } from './formats'

export type SplitIntent = 'split-apply' | 'split-keep' | 'split-undo'

export interface SplitNotice {
  readonly holdingId: number
  readonly name: string
  readonly symbol: string
  readonly splitAt: string
  readonly day: string
  readonly ratio: string
  readonly quantity: string
  readonly adjusted: string
  readonly applied: boolean
}

/** "10-for-1", "1-for-4": the split as a member would hear it announced. */
export function ratioLabel(ratio: number): string {
  return ratio >= 1 ? `${formatQuantity(ratio)}-for-1` : `1-for-${formatQuantity(1 / ratio)}`
}

/**
 * A holding is asked about a split of its symbol once: when it was recorded before the split and
 * its member has not answered yet. One whose quantity was adjusted keeps a line with the undo.
 */
export function splitNotices(
  holdings: readonly HoldingDoc[],
  splits: ReadonlyMap<string, StockSplit>,
  timeZone: string,
): readonly SplitNotice[] {
  return holdings.flatMap((holding) => {
    const split = holding.symbol === null ? undefined : splits.get(holding.symbol)
    if (
      split === undefined ||
      holding.symbol === null ||
      holding.valuation !== 'price-feed' ||
      holding.closedAt !== null
    ) {
      return []
    }
    const decision: SplitDecision | undefined = holding.splitDecisions[split.at]
    const recordedBefore = holding.createdAt !== null && holding.createdAt < split.at
    if (decision === 'kept' || (decision === undefined && !recordedBefore)) {
      return []
    }
    const applied = decision === 'applied'
    const before = applied ? holding.quantity / split.ratio : holding.quantity
    return [
      {
        holdingId: holding.id,
        name: holding.name,
        symbol: holding.symbol,
        splitAt: split.at,
        day: formatDayOf(split.at, timeZone) ?? split.at,
        ratio: ratioLabel(split.ratio),
        quantity: formatQuantity(before),
        adjusted: formatQuantity(before * split.ratio),
        applied,
      },
    ]
  })
}

/** The quantity and decisions a member's answer writes, or null when it no longer applies. */
export function splitAnswer(
  holding: HoldingDoc,
  split: StockSplit | undefined,
  splitAt: string,
  intent: SplitIntent,
): { quantity: number; splitDecisions: Record<string, SplitDecision> } | null {
  if (split?.at !== splitAt) {
    return null
  }
  const decision = holding.splitDecisions[splitAt]
  const { [splitAt]: _answered, ...others } = holding.splitDecisions
  if (intent === 'split-undo') {
    return decision === 'applied'
      ? { quantity: holding.quantity / split.ratio, splitDecisions: others }
      : null
  }
  if (decision !== undefined) {
    return null
  }
  return intent === 'split-apply'
    ? {
        quantity: holding.quantity * split.ratio,
        splitDecisions: { ...others, [splitAt]: 'applied' },
      }
    : { quantity: holding.quantity, splitDecisions: { ...others, [splitAt]: 'kept' } }
}
