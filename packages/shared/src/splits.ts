import { asFiniteNumber, asRecord } from './json'
import type { StockSplit } from './market'

const SPLIT_DECISIONS = ['applied', 'kept'] as const

type SplitDecision = (typeof SPLIT_DECISIONS)[number]

/** A holding's answer to each split of its symbol, keyed by the split's ISO time. */
type SplitDecisions = Readonly<Record<string, SplitDecision>>

const SPLIT_DECISIONS_SHAPE = 'Use an object from split times to "applied" or "kept".'

const isSplitDecision = (value: unknown): value is SplitDecision =>
  SPLIT_DECISIONS.includes(value as SplitDecision)

const isSplitDecisions = (value: unknown): value is SplitDecisions | null | undefined => {
  if (value === null || value === undefined) {
    return true
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  return Object.entries(value).every(
    ([at, decision]) => !Number.isNaN(Date.parse(at)) && isSplitDecision(decision),
  )
}

const splitDecisionsOf = (value: unknown): SplitDecisions =>
  isSplitDecisions(value) && value !== null && value !== undefined ? value : {}

/** Shares after each answered split for each one before it, keyed as the decisions are. */
type SplitRatios = Readonly<Record<string, number>>

const SPLIT_RATIOS_SHAPE = 'Use an object from split times to ratios above zero.'

const isSplitRatios = (value: unknown): value is SplitRatios | null | undefined =>
  value === null ||
  value === undefined ||
  (asRecord(value) !== undefined &&
    Object.entries(value).every(
      ([at, ratio]) => !Number.isNaN(Date.parse(at)) && (asFiniteNumber(ratio) ?? 0) > 0,
    ))

const splitRatiosOf = (value: unknown): SplitRatios =>
  isSplitRatios(value) && value !== null && value !== undefined ? value : {}

interface SplitCandidate {
  readonly symbol: string | null
  readonly valuation: string
  readonly closedAt: string | null
  readonly lifecycle: string
  readonly createdAt: string | null
  readonly splitDecisions: SplitDecisions
}

interface SplitHistory {
  readonly symbol: string | null
  readonly splitRatios: SplitRatios
}

/** The latest split of a holding's symbol, if the holding still follows the price feed. */
const splitOf = <Split extends Pick<StockSplit, 'at'>>(
  { symbol, valuation, closedAt, lifecycle }: SplitCandidate,
  splits: ReadonlyMap<string, Split>,
): Split | undefined =>
  symbol === null || valuation !== 'price-feed' || closedAt !== null || lifecycle === 'delisted'
    ? undefined
    : splits.get(symbol)

/**
 * The split a holding was recorded before and its member has not answered. Until they do, the
 * price is per new share and the quantity counts old ones, so no gain can be stated.
 */
const pendingSplitOf = <Split extends Pick<StockSplit, 'at'>>(
  holding: SplitCandidate,
  splits: ReadonlyMap<string, Split>,
): Split | undefined => {
  const split = splitOf(holding, splits)

  return split !== undefined &&
    holding.splitDecisions[split.at] === undefined &&
    holding.createdAt !== null &&
    holding.createdAt < split.at
    ? split
    : undefined
}

/**
 * Every split of a holding with a known ratio, the oldest first: those the member has answered,
 * and the latest one. Prices keep that for about a month, and it also covers a holding recorded
 * after its split, which nobody is asked about.
 */
const knownSplitsOf = (
  { symbol, splitRatios }: SplitHistory,
  splits: ReadonlyMap<string, StockSplit>,
): readonly StockSplit[] => {
  const latest = symbol === null ? undefined : splits.get(symbol)
  const ratios = { ...(latest && { [latest.at]: latest.ratio }), ...splitRatios }

  return Object.entries(ratios)
    .map(([at, ratio]) => ({ at, ratio }))
    .sort((left, right) => Date.parse(left.at) - Date.parse(right.at))
}

export type { SplitCandidate, SplitDecision, SplitDecisions, SplitHistory, SplitRatios }
export {
  isSplitDecisions,
  isSplitRatios,
  knownSplitsOf,
  pendingSplitOf,
  SPLIT_DECISIONS_SHAPE,
  SPLIT_RATIOS_SHAPE,
  splitDecisionsOf,
  splitOf,
  splitRatiosOf,
}
