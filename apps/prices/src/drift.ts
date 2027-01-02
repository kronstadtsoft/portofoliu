import {
  DRIFT_REPEAT_DAYS,
  type Drift,
  describeError,
  driftSentence,
  driftsFrom,
  driftText,
  isLiabilityKind,
  type LabelLocale,
  type NetWorthBreakdown,
  pendingSplitOf,
  readDrift,
  sameDrift,
  TARGETS_PATH,
  WEB_ORIGIN,
} from '@portfolio/shared'
import type { CmsClient } from './cms'
import type { HoldingDoc, UserSettingsDoc } from './cmsTypes'
import { type AlertMail, sendMemberMail } from './mail'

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

interface DriftWords {
  readonly subject: string
  readonly lede: string
  readonly closing: string
}

const WORDS: Record<LabelLocale, DriftWords> = {
  en: {
    subject: 'Portofoliu: away from your targets',
    lede: 'These categories are further from your targets than the limit you set:',
    closing: `A drift that lasts is said again after ${DRIFT_REPEAT_DAYS} days. Change the limit or turn this email off here:`,
  },
  ro: {
    subject: 'Portofoliu: departe de ținte',
    lede: 'Aceste categorii sunt mai departe de țintele tale decât limita aleasă:',
    closing: `Dacă diferența rămâne, primești din nou un mesaj după ${DRIFT_REPEAT_DAYS} de zile. Schimbi limita sau oprești acest email aici:`,
  },
}

const driftMail = (drifts: readonly Drift[], locale: LabelLocale): AlertMail => {
  const { subject, lede, closing } = WORDS[locale]

  return {
    subject,
    lines: [
      lede,
      '',
      ...drifts.map(driftSentence).map((said) => `  - ${driftText(said, locale) ?? said}`),
      '',
      `${closing} ${WEB_ORIGIN}${TARGETS_PATH}`,
    ],
  }
}

/**
 * Tells a member in the inbox which categories are too far from their targets. The events already
 * there are the memory of what was said, so a drift that lasts is not repeated on every run.
 * The email goes once, after its events are stored: one that fails is not sent again, and the inbox
 * still has it.
 */
const reportDrift = async (
  env: Env,
  cms: CmsClient,
  { owner, ownerEmail, emailLanguage, targets, driftPoints, driftEmail }: UserSettingsDoc,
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

  const told: Drift[] = []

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
        told.push(drift)
      }
    }
  } catch (error) {
    errors.push(`drift alert: ${describeError(error)}`)
  }

  if (told.length === 0 || !driftEmail || ownerEmail === null) {
    return
  }

  try {
    await sendMemberMail(env, ownerEmail, driftMail(told, emailLanguage))
  } catch (error) {
    errors.push(`drift mail: ${describeError(error)}`)
  }
}

export { reportDrift }
