import { roundTo, type SplitDecision, type StockSplit } from '@portfolio/shared'
import type { HoldingDoc, HoldingVersionRow } from './cms-docs.server'
import { formatDayOf, formatQuantity } from './formats'

const QUANTITY_PRECISION = 8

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
  readonly undoable: boolean
}

export type AppliedSplitCheck =
  | { readonly kind: 'safe'; readonly restoreQuantity: number | null }
  | { readonly kind: 'quantity-changed' }

/**
 * Walks a holding's version history (newest first) to verify whether its current quantity still
 * matches what was written when `splitAt` was applied, and to recover the exact pre-split
 * quantity when available.
 */
export function inspectAppliedSplit(
  currentQuantity: number,
  splitAt: string,
  versions: readonly HoldingVersionRow[] | null | undefined,
): AppliedSplitCheck {
  if (versions === null || versions === undefined || versions.length === 0) {
    return { kind: 'safe', restoreQuantity: null }
  }
  let appliedIndex = -1
  for (let index = 0; index < versions.length; index += 1) {
    const version = versions[index]
    if (version?.splitDecisions[splitAt] === 'applied') {
      appliedIndex = index
    } else if (appliedIndex !== -1) {
      break
    }
  }
  if (appliedIndex === -1) {
    return { kind: 'safe', restoreQuantity: null }
  }
  const appliedVersion = versions[appliedIndex]
  if (
    appliedVersion !== undefined &&
    roundTo(currentQuantity, QUANTITY_PRECISION) !==
      roundTo(appliedVersion.quantity, QUANTITY_PRECISION)
  ) {
    return { kind: 'quantity-changed' }
  }
  const previousVersion = versions[appliedIndex + 1]
  return {
    kind: 'safe',
    restoreQuantity: previousVersion === undefined ? null : previousVersion.quantity,
  }
}

/** "10-for-1", "1-for-4": the split as a member would hear it announced. */
export function ratioLabel(ratio: number): string {
  return ratio >= 1 ? `${formatQuantity(ratio)}-for-1` : `1-for-${formatQuantity(1 / ratio)}`
}

/**
 * A holding is asked about a split of its symbol once: when it was recorded before the split and
 * its member has not answered yet. One whose quantity was adjusted keeps a line with the undo
 * until the quantity is edited separately.
 */
export function splitNotices(
  holdings: readonly HoldingDoc[],
  splits: ReadonlyMap<string, StockSplit>,
  timeZone: string,
  versionsByHolding?: ReadonlyMap<number, readonly HoldingVersionRow[] | null>,
): readonly SplitNotice[] {
  return holdings.flatMap((holding) => {
    if (
      holding.symbol === null ||
      holding.valuation !== 'price-feed' ||
      holding.closedAt !== null ||
      holding.lifecycle === 'delisted'
    ) {
      return []
    }
    const split = splits.get(holding.symbol)
    if (split === undefined) {
      return []
    }
    const decision: SplitDecision | undefined = holding.splitDecisions[split.at]
    const recordedBefore = holding.createdAt !== null && holding.createdAt < split.at
    if (decision === 'kept' || (decision === undefined && !recordedBefore)) {
      return []
    }
    const applied = decision === 'applied'
    const check = applied
      ? inspectAppliedSplit(holding.quantity, split.at, versionsByHolding?.get(holding.id))
      : null
    const undoable = !applied || check?.kind === 'safe'
    const restored =
      check?.kind === 'safe' && check.restoreQuantity !== null
        ? check.restoreQuantity
        : roundTo(holding.quantity / split.ratio, QUANTITY_PRECISION)
    const before = applied ? restored : holding.quantity
    const adjusted = applied
      ? holding.quantity
      : roundTo(holding.quantity * split.ratio, QUANTITY_PRECISION)
    return [
      {
        holdingId: holding.id,
        name: holding.name,
        symbol: holding.symbol,
        splitAt: split.at,
        day: formatDayOf(split.at, timeZone) ?? split.at,
        ratio: ratioLabel(split.ratio),
        quantity: formatQuantity(before),
        adjusted: formatQuantity(adjusted),
        applied,
        undoable,
      },
    ]
  })
}

export type SplitAnswerRefusal = 'stale' | 'quantity-changed'

export type SplitAnswerResult =
  | {
      readonly ok: true
      readonly quantity: number
      readonly splitDecisions: Record<string, SplitDecision>
    }
  | { readonly ok: false; readonly reason: SplitAnswerRefusal }

/** The quantity and decisions a member's answer writes, or a refusal when it no longer applies. */
export function resolveSplitAnswer(
  holding: HoldingDoc,
  split: StockSplit | undefined,
  splitAt: string,
  intent: SplitIntent,
  versions?: readonly HoldingVersionRow[] | null,
): SplitAnswerResult {
  if (
    split?.at !== splitAt ||
    holding.valuation !== 'price-feed' ||
    holding.closedAt !== null ||
    holding.lifecycle === 'delisted'
  ) {
    return { ok: false, reason: 'stale' }
  }
  const decision = holding.splitDecisions[splitAt]
  const { [splitAt]: _answered, ...others } = holding.splitDecisions
  if (intent === 'split-undo') {
    if (decision !== 'applied') {
      return { ok: false, reason: 'stale' }
    }
    const check = inspectAppliedSplit(holding.quantity, splitAt, versions)
    if (check.kind === 'quantity-changed') {
      return { ok: false, reason: 'quantity-changed' }
    }
    return {
      ok: true,
      quantity:
        check.restoreQuantity ?? roundTo(holding.quantity / split.ratio, QUANTITY_PRECISION),
      splitDecisions: others,
    }
  }
  if (decision !== undefined) {
    return { ok: false, reason: 'stale' }
  }
  return intent === 'split-apply'
    ? {
        ok: true,
        quantity: roundTo(holding.quantity * split.ratio, QUANTITY_PRECISION),
        splitDecisions: { ...others, [splitAt]: 'applied' },
      }
    : { ok: true, quantity: holding.quantity, splitDecisions: { ...others, [splitAt]: 'kept' } }
}

/** The quantity and decisions a member's answer writes, or null when it no longer applies. */
export function splitAnswer(
  holding: HoldingDoc,
  split: StockSplit | undefined,
  splitAt: string,
  intent: SplitIntent,
  versions?: readonly HoldingVersionRow[] | null,
): { quantity: number; splitDecisions: Record<string, SplitDecision> } | null {
  const result = resolveSplitAnswer(holding, split, splitAt, intent, versions)
  return result.ok ? { quantity: result.quantity, splitDecisions: result.splitDecisions } : null
}
