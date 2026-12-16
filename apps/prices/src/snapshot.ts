import { describeError, type NetWorthBreakdown, type ValuationIssue } from '@portfolio/shared'
import type { CmsClient } from './cms'
import type { FetchLogInput, SnapshotInput } from './cmsInputs'
import type { SnapshotDoc } from './cmsTypes'

const SNAPSHOT_LOG_PREFIX = 'SNAPSHOT'

type SnapshotAction = 'created' | 'updated' | 'kept-stored' | 'skipped-unreadable' | 'failed'

interface SnapshotStageResult {
  readonly action: SnapshotAction
  readonly log: FetchLogInput | null
}

const snapshotInputFor = (
  owner: number,
  breakdown: NetWorthBreakdown,
  date: string,
): SnapshotInput => ({
  owner,
  date,
  baseCurrency: breakdown.baseCurrency,
  totalValue: breakdown.netWorth,
  valuedCount: breakdown.valuedCount,
  unvaluedCount: breakdown.unvaluedCount,
  breakdown,
})

const moreDegradedThan = (breakdown: NetWorthBreakdown, stored: SnapshotDoc): boolean =>
  stored.unvaluedCount !== null && breakdown.unvaluedCount > stored.unvaluedCount

const READ_GAPS: ReadonlySet<ValuationIssue> = new Set(['missing-price', 'missing-fx'])

const unvaluedByReadGap = (breakdown: NetWorthBreakdown): number =>
  breakdown.holdings.filter(
    (holding) => holding.value === null && holding.issues.some((issue) => READ_GAPS.has(issue)),
  ).length

const lostValuations = (breakdown: NetWorthBreakdown, stored: SnapshotDoc): boolean =>
  stored.valuedCount !== null &&
  stored.unvaluedCount !== null &&
  breakdown.valuedCount < stored.valuedCount &&
  unvaluedByReadGap(breakdown) > stored.unvaluedCount

const snapshotLog = (date: string, at: Date, message: string): FetchLogInput => ({
  symbol: `${SNAPSHOT_LOG_PREFIX} ${date}`,
  source: 'prices',
  ok: false,
  message,
  at: at.toISOString(),
})

const writeSnapshot = async (
  cms: CmsClient,
  owner: number,
  breakdown: NetWorthBreakdown,
  date: string,
  at: Date,
): Promise<SnapshotStageResult> => {
  const input = snapshotInputFor(owner, breakdown, date)
  const existing = await cms.getSnapshotForDate(owner, date)

  if (existing === null) {
    await cms.createSnapshot(input)

    return { action: 'created', log: null }
  }

  if (lostValuations(breakdown, existing)) {
    return {
      action: 'kept-stored',
      log: snapshotLog(
        date,
        at,
        `kept the stored snapshot valuing ${existing.valuedCount} holdings; this run valued ${breakdown.valuedCount} and left ${breakdown.unvaluedCount} unvalued`,
      ),
    }
  }

  const log = moreDegradedThan(breakdown, existing)
    ? snapshotLog(
        date,
        at,
        `wrote a snapshot carrying ${breakdown.unvaluedCount} unvalued holdings over a stored row carrying ${existing.unvaluedCount}`,
      )
    : null

  await cms.updateSnapshot(existing.id, input)

  return { action: 'updated', log }
}

const upsertSnapshot = async (
  cms: CmsClient,
  owner: number,
  breakdown: NetWorthBreakdown,
  date: string,
  at: Date,
  errors: string[],
): Promise<SnapshotStageResult> => {
  try {
    return await writeSnapshot(cms, owner, breakdown, date, at)
  } catch (conflict) {
    try {
      return await writeSnapshot(cms, owner, breakdown, date, at)
    } catch (error) {
      errors.push(
        `snapshot upsert for ${date}: ${describeError(error)} (the retry followed ${describeError(conflict)})`,
      )

      return { action: 'failed', log: null }
    }
  }
}

export type { SnapshotAction }
export { SNAPSHOT_LOG_PREFIX, upsertSnapshot }
