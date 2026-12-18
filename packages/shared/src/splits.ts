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

export type { SplitDecision, SplitDecisions }
export { isSplitDecisions, SPLIT_DECISIONS_SHAPE, splitDecisionsOf }
