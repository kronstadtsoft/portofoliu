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

interface SplitCandidate {
  readonly symbol: string | null
  readonly valuation: string
  readonly closedAt: string | null
  readonly lifecycle: string
  readonly createdAt: string | null
  readonly splitDecisions: SplitDecisions
}

/** The latest split of a holding's symbol, if the holding still follows the price feed. */
const splitOf = (
  { symbol, valuation, closedAt, lifecycle }: SplitCandidate,
  splits: ReadonlyMap<string, StockSplit>,
): StockSplit | undefined =>
  symbol === null || valuation !== 'price-feed' || closedAt !== null || lifecycle === 'delisted'
    ? undefined
    : splits.get(symbol)

/**
 * The split a holding was recorded before and its member has not answered. Until they do, the
 * price is per new share and the quantity counts old ones, so no gain can be stated.
 */
const pendingSplitOf = (
  holding: SplitCandidate,
  splits: ReadonlyMap<string, StockSplit>,
): StockSplit | undefined => {
  const split = splitOf(holding, splits)

  return split !== undefined &&
    holding.splitDecisions[split.at] === undefined &&
    holding.createdAt !== null &&
    holding.createdAt < split.at
    ? split
    : undefined
}

export type { SplitCandidate, SplitDecision, SplitDecisions }
export { isSplitDecisions, pendingSplitOf, SPLIT_DECISIONS_SHAPE, splitDecisionsOf, splitOf }
