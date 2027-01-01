import {
  DRIFT_REPEAT_DAYS,
  describeError,
  driftSentences,
  lacksReading,
  type NetWorthBreakdown,
  readDrift,
  sameDrift,
} from '@portfolio/shared'
import type { CmsClient } from './cms'
import type { UserSettingsDoc } from './cmsTypes'

const DAY_MS = 86_400_000

/**
 * Tells a member in the inbox which categories are too far from their targets. The events already
 * there are the memory of what was said, so a drift that lasts is not repeated on every run.
 */
const reportDrift = async (
  cms: CmsClient,
  { owner, targets, driftPoints }: UserSettingsDoc,
  breakdown: NetWorthBreakdown,
  now: Date,
  errors: string[],
): Promise<number> => {
  // A holding without a price makes every other category look larger than it is.
  if (targets === null || driftPoints === null || breakdown.holdings.some(lacksReading)) {
    return 0
  }

  const sentences = driftSentences(breakdown.byKind, targets, driftPoints)

  if (sentences.length === 0) {
    return 0
  }

  try {
    const since = new Date(now.getTime() - DRIFT_REPEAT_DAYS * DAY_MS).toISOString()
    const said = (await cms.listUnlinkedMessages(owner, since)).flatMap(
      (message) => readDrift(message) ?? [],
    )
    const fresh = sentences.filter((sentence) => {
      const drift = readDrift(sentence)

      return drift === null || !said.some((earlier) => sameDrift(earlier, drift))
    })

    for (const message of fresh) {
      await cms.createDriftEvent({ owner, firedAt: now.toISOString(), message })
    }

    return fresh.length
  } catch (error) {
    errors.push(`drift alert: ${describeError(error)}`)

    return 0
  }
}

export { reportDrift }
