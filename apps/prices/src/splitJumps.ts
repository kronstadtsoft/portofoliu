import { type AlertRule, oldestOf } from '@portfolio/shared'

// A split moves the quote by its ratio and is no event in the holding's value, so a rule whose
// own comparison baseline predates the symbol's split is suppressed for this observation.
const isSplitSuppressed = (
  rule: AlertRule,
  splitAt: string | undefined,
  previousAt: string | null,
  closeAt: string | null,
): boolean => {
  if (splitAt === undefined) {
    return false
  }

  const splitMs = Date.parse(splitAt)

  if (Number.isNaN(splitMs)) {
    return false
  }

  const baseline = rule === 'day-move-exceeds-pct' ? oldestOf([closeAt, previousAt]) : previousAt

  return baseline !== null && splitMs > Date.parse(baseline)
}

export { isSplitSuppressed }
