import {
  DRIFT_REPEAT_DAYS,
  describeError,
  driftSentence,
  driftsFrom,
  isLiabilityKind,
  type NetWorthBreakdown,
  pendingSplitOf,
  readDrift,
  sameDrift,
} from '@portfolio/shared'
import type { CmsClient } from './cms'
import type { HoldingDoc, UserSettingsDoc } from './cmsTypes'

const DAY_MS = 86_400_000

interface Drifting {
  readonly holdings: readonly HoldingDoc[]
  readonly breakdown: NetWorthBreakdown
  /** When the stock of each symbol was last split. */
  readonly splits: ReadonlyMap<string, string>
}

/**
 * Whether the shares of the categories can be trusted. Something owned without a value makes every
 * other category look larger, and after a split the price counts new shares but the quantity old
 * ones until the member answers. A delisted holding never gets a value, so it does not count.
 */
const comparable = ({ holdings, breakdown, splits }: Drifting): boolean => {
  const latest = new Map([...splits].map(([symbol, at]) => [symbol, { at }]))

  return (
    breakdown.holdings.every(
      ({ kind, value, issues }) =>
        isLiabilityKind(kind) || value !== null || issues.includes('delisted-unvalued'),
    ) && holdings.every((holding) => pendingSplitOf(holding, latest) === undefined)
  )
}

/**
 * Tells a member in the inbox which categories are too far from their targets. The events already
 * there are the memory of what was said, so a drift that lasts is not repeated on every run.
 */
const reportDrift = async (
  cms: CmsClient,
  { owner, targets, driftPoints }: UserSettingsDoc,
  drifting: Drifting,
  now: Date,
  errors: string[],
): Promise<void> => {
  if (targets === null || driftPoints === null || !comparable(drifting)) {
    return
  }

  const drifts = driftsFrom(drifting.breakdown.byKind, targets, driftPoints)

  if (drifts.length === 0) {
    return
  }

  try {
    const since = new Date(now.getTime() - DRIFT_REPEAT_DAYS * DAY_MS).toISOString()
    const said = (await cms.listUnlinkedMessages(owner, since)).flatMap(
      (message) => readDrift(message) ?? [],
    )

    for (const drift of drifts) {
      if (!said.some((earlier) => sameDrift(earlier, drift))) {
        await cms.createAlertEvent({
          owner,
          firedAt: now.toISOString(),
          message: driftSentence(drift),
        })
      }
    }
  } catch (error) {
    errors.push(`drift alert: ${describeError(error)}`)
  }
}

export { reportDrift }
