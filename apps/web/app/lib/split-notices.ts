import {
  pendingSplitOf,
  roundTo,
  type SplitDecision,
  type SplitRatios,
  type StockSplit,
  splitOf,
} from '@portfolio/shared'
import { phrase } from '../i18n/text'
import type { HoldingDoc, HoldingVersionRow } from './cms-docs.server'
import { formatDayOf, formatQuantity } from './formats'

const QUANTITY_PRECISION = 8

const adjustedTo = (quantity: number, { ratio }: StockSplit): number =>
  roundTo(quantity * ratio, QUANTITY_PRECISION)

export type SplitIntent = 'split-apply' | 'split-keep' | 'split-undo'

export interface SplitNotice {
  readonly holdingId: number
  readonly name: string
  readonly symbol: string
  readonly splitAt: string
  readonly day: string
  readonly ratio: string
  readonly quantity: number
  readonly adjusted: number
  readonly applied: boolean
  readonly undoable: boolean
}

export type AppliedSplitBlockReason = 'quantity-changed' | 'history-unavailable'

export type AppliedSplitCheck =
  | { readonly status: 'safe'; readonly restoreQuantity: number }
  | { readonly status: 'blocked'; readonly reason: AppliedSplitBlockReason }

/**
 * Walks a holding's version history (newest first) to verify whether automatic undo is safe.
 * Fails closed unless history explicitly confirms BOTH:
 * 1. An unambiguous transition of `splitDecisions[splitAt]` from undecided to `'applied'` with an
 *    immediate pre-application version carrying a valid positive `quantity`, AND
 * 2. No manual quantity edits occurred after the split was applied.
 */
export function inspectAppliedSplit(
  currentQuantity: number,
  splitAt: string,
  versions: readonly HoldingVersionRow[] | null | undefined,
): AppliedSplitCheck {
  if (
    !Number.isFinite(currentQuantity) ||
    versions === null ||
    versions === undefined ||
    versions.length === 0
  ) {
    return { status: 'blocked', reason: 'history-unavailable' }
  }
  if (versions[0]?.splitDecisions[splitAt] !== 'applied') {
    return { status: 'blocked', reason: 'history-unavailable' }
  }
  let appliedIndex = 0
  while (
    appliedIndex + 1 < versions.length &&
    versions[appliedIndex + 1]?.splitDecisions[splitAt] === 'applied'
  ) {
    appliedIndex += 1
  }
  const appliedVersion = versions[appliedIndex]
  const previousVersion = versions[appliedIndex + 1]
  if (
    appliedVersion === undefined ||
    previousVersion === undefined ||
    previousVersion.splitDecisions[splitAt] !== undefined ||
    !Number.isFinite(previousVersion.quantity) ||
    previousVersion.quantity <= 0 ||
    !Number.isFinite(appliedVersion.quantity) ||
    appliedVersion.quantity <= 0
  ) {
    return { status: 'blocked', reason: 'history-unavailable' }
  }
  const appliedQuantity = roundTo(appliedVersion.quantity, QUANTITY_PRECISION)
  if (roundTo(currentQuantity, QUANTITY_PRECISION) !== appliedQuantity) {
    return { status: 'blocked', reason: 'quantity-changed' }
  }
  for (let index = 0; index < appliedIndex; index += 1) {
    const later = versions[index]
    if (later === undefined || roundTo(later.quantity, QUANTITY_PRECISION) !== appliedQuantity) {
      return { status: 'blocked', reason: 'quantity-changed' }
    }
  }
  return { status: 'safe', restoreQuantity: previousVersion.quantity }
}

/** "10-for-1", "1-for-4": the split as a member would hear it announced. */
export function ratioLabel(ratio: number): string {
  return ratio >= 1 ? `${formatQuantity(ratio)}-for-1` : `1-for-${formatQuantity(1 / ratio)}`
}

/**
 * A holding is asked about a split of its symbol once: when it was recorded before the split and
 * its member has not answered yet. One whose quantity was adjusted keeps a line with the undo
 * only while version history explicitly verifies the pre-split quantity and no later quantity
 * edit occurred.
 */
export function splitNotices(
  holdings: readonly HoldingDoc[],
  splits: ReadonlyMap<string, StockSplit>,
  timeZone: string,
  versionsByHolding?: ReadonlyMap<number, readonly HoldingVersionRow[] | null>,
): readonly SplitNotice[] {
  return holdings.flatMap((holding) => {
    const split = splitOf(holding, splits)
    if (holding.symbol === null || split === undefined) {
      return []
    }
    const applied = holding.splitDecisions[split.at] === 'applied'
    if (!applied && pendingSplitOf(holding, splits) === undefined) {
      return []
    }
    const check = applied
      ? inspectAppliedSplit(holding.quantity, split.at, versionsByHolding?.get(holding.id))
      : null
    const undoable = !applied || check?.status === 'safe'
    const before = applied && check?.status === 'safe' ? check.restoreQuantity : holding.quantity
    const adjusted = applied ? holding.quantity : adjustedTo(holding.quantity, split)
    return [
      {
        holdingId: holding.id,
        name: holding.name,
        symbol: holding.symbol,
        splitAt: split.at,
        day: formatDayOf(split.at, timeZone) ?? split.at,
        ratio: ratioLabel(split.ratio),
        quantity: before,
        adjusted,
        applied,
        undoable,
      },
    ]
  })
}

/** A split that waits for its answer, as the phone app writes it in its own language. */
export interface PendingSplit {
  readonly holdingId: number
  readonly name: string
  readonly symbol: string
  readonly splitAt: string
  /** Shares after the split for each share before it. */
  readonly ratio: number
  readonly quantity: number
  readonly adjusted: number
}

export function pendingSplits(
  holdings: readonly HoldingDoc[],
  splits: ReadonlyMap<string, StockSplit>,
): readonly PendingSplit[] {
  return holdings.flatMap((holding) => {
    const split = pendingSplitOf(holding, splits)
    return split === undefined || holding.symbol === null
      ? []
      : [
          {
            holdingId: holding.id,
            name: holding.name,
            symbol: holding.symbol,
            splitAt: split.at,
            ratio: split.ratio,
            quantity: holding.quantity,
            adjusted: adjustedTo(holding.quantity, split),
          },
        ]
  })
}

export type SplitAnswerRefusal =
  | 'stale'
  | 'quantity-changed'
  | 'history-unavailable'
  | 'rounds-to-zero'

export const SPLIT_REFUSAL_MESSAGE: Record<SplitAnswerRefusal, string> = {
  stale: phrase('That split was already answered, or the holding changed. Nothing was saved.'),
  'quantity-changed': phrase(
    'This holding’s quantity changed after the split was applied, so undoing it automatically would overwrite your later edit. Update the quantity by hand instead.',
  ),
  'history-unavailable': phrase(
    'This holding’s pre-split quantity could not be verified from version history, so automatic undo is unavailable. Edit the holding’s quantity by hand instead.',
  ),
  'rounds-to-zero': phrase(
    'Applying this reverse split would round the holding’s quantity down to 0. Edit the holding’s quantity by hand instead.',
  ),
}

export type SplitAnswerResult =
  | {
      readonly ok: true
      readonly quantity: number
      readonly splitDecisions: Record<string, SplitDecision>
      readonly splitRatios: SplitRatios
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
  const { [splitAt]: _ratio, ...otherRatios } = holding.splitRatios
  if (intent === 'split-undo') {
    if (decision !== 'applied') {
      return { ok: false, reason: 'stale' }
    }
    const check = inspectAppliedSplit(holding.quantity, splitAt, versions)
    if (check.status === 'blocked') {
      return { ok: false, reason: check.reason }
    }
    return {
      ok: true,
      quantity: check.restoreQuantity,
      splitDecisions: others,
      splitRatios: otherRatios,
    }
  }
  if (decision !== undefined) {
    return { ok: false, reason: 'stale' }
  }
  const splitRatios = { ...otherRatios, [splitAt]: split.ratio }
  if (intent === 'split-apply') {
    const adjusted = adjustedTo(holding.quantity, split)
    if (!Number.isFinite(adjusted) || (holding.quantity > 0 && adjusted <= 0)) {
      return { ok: false, reason: 'rounds-to-zero' }
    }
    return {
      ok: true,
      quantity: adjusted,
      splitDecisions: { ...others, [splitAt]: 'applied' },
      splitRatios,
    }
  }
  return {
    ok: true,
    quantity: holding.quantity,
    splitDecisions: { ...others, [splitAt]: 'kept' },
    splitRatios,
  }
}
