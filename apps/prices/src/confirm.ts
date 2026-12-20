import { ageInMinutes, type CurrencyCode, describeError, inBatches } from '@portfolio/shared'
import type { CmsClient, ConfirmableCollection } from './cms'
import type { FetchLogInput } from './cmsInputs'
import type { UserSettingsDoc } from './cmsTypes'

const CHECKS_PER_THRESHOLD = 4

const MINUTES_PER_HOUR = 60

const AGREEMENT_TOLERANCE = 0.005

interface Confirmation {
  readonly id: number
  readonly label: string
  readonly source: string
}

interface Figure {
  readonly value: number
  readonly unit: string
  readonly at: string
}

interface StoredFigure extends Figure {
  readonly checkedAt: string
}

interface OlderAnswer {
  readonly agreed: boolean
  readonly confirmation: Confirmation | null
  readonly log: FetchLogInput | null
}

interface ConfirmOutcome {
  readonly checkedAt: string
  readonly confirmedIds: ReadonlySet<number>
  readonly logs: readonly FetchLogInput[]
  readonly errors: readonly string[]
}

interface Pricer {
  readonly settings: UserSettingsDoc
  readonly heldSymbols: readonly string[]
  readonly watchedSymbols: readonly string[]
}

const smallestPerKey = <K>(entries: readonly (readonly [K, number])[]): ReadonlyMap<K, number> => {
  const smallest = new Map<K, number>()

  for (const [key, value] of entries) {
    smallest.set(key, Math.min(smallest.get(key) ?? value, value))
  }

  return smallest
}

const priceConfirmWindows = (pricers: readonly Pricer[]): ReadonlyMap<string, number> =>
  smallestPerKey(
    pricers.flatMap(({ settings, heldSymbols, watchedSymbols }) =>
      [...heldSymbols, ...watchedSymbols].map(
        (symbol) => [symbol, settings.priceStaleAfterMinutes / CHECKS_PER_THRESHOLD] as const,
      ),
    ),
  )

const fxConfirmWindows = (pricers: readonly Pricer[]): ReadonlyMap<CurrencyCode, number> =>
  smallestPerKey(
    pricers.map(
      ({ settings }) =>
        [
          settings.baseCurrency,
          (settings.fxStaleAfterHours * MINUTES_PER_HOUR) / CHECKS_PER_THRESHOLD,
        ] as const,
    ),
  )

const confirmedWithin = (checkedAt: string, at: Date, windowMinutes: number): boolean => {
  const age = ageInMinutes(checkedAt, at)

  return age !== undefined && age < windowMinutes
}

const agrees = (
  answered: Figure,
  stored: Figure,
  tolerance: number = AGREEMENT_TOLERANCE,
): boolean =>
  answered.unit === stored.unit &&
  Number.isFinite(answered.value) &&
  answered.value > 0 &&
  Number.isFinite(stored.value) &&
  stored.value > 0 &&
  Math.abs(answered.value - stored.value) <= Math.abs(stored.value) * tolerance

const describeFigure = ({ value, unit, at }: Figure): string => `${value} ${unit} at ${at}`

const notConfirmedMessage = (source: string, answered: Figure, stored: Figure): string =>
  `not confirmed — ${source} answered ${describeFigure(answered)}, stored ${describeFigure(stored)}`

const checkOlderAnswer = (
  answered: Figure,
  stored: StoredFigure,
  candidate: Confirmation,
  at: Date,
  windowMinutes: number,
  tolerance: number = AGREEMENT_TOLERANCE,
): OlderAnswer => {
  if (!agrees(answered, stored, tolerance)) {
    return {
      agreed: false,
      confirmation: null,
      log: {
        symbol: candidate.label,
        source: candidate.source,
        ok: false,
        message: notConfirmedMessage(candidate.source, answered, stored),
        at: at.toISOString(),
      },
    }
  }

  return {
    agreed: true,
    confirmation: confirmedWithin(stored.checkedAt, at, windowMinutes) ? null : candidate,
    log: null,
  }
}

const confirmStored = async (
  cms: CmsClient,
  collection: ConfirmableCollection,
  pending: readonly Confirmation[],
  at: Date,
): Promise<ConfirmOutcome> => {
  const checkedAt = at.toISOString()
  const confirmedIds = new Set<number>()
  const logs: FetchLogInput[] = []
  const errors: string[] = []

  for (const batch of inBatches(pending)) {
    try {
      const result = await cms.confirmRows(
        collection,
        batch.map((entry) => entry.id),
        checkedAt,
      )

      for (const id of result.confirmedIds) {
        confirmedIds.add(id)
      }

      const failedEntries = batch.filter((entry) => !confirmedIds.has(entry.id))

      for (const entry of failedEntries) {
        const reason = result.failed.get(entry.id) ?? 'not confirmed by CMS'

        logs.push({
          symbol: entry.label,
          source: entry.source,
          ok: false,
          message: `confirmation rejected — ${reason}`,
          at: checkedAt,
        })
      }

      if (failedEntries.length > 0) {
        const detail = failedEntries
          .map(
            (entry) => `${entry.label}: ${result.failed.get(entry.id) ?? 'not confirmed by CMS'}`,
          )
          .join('; ')

        errors.push(`${collection} confirmation failed for ${detail}`)
      }
    } catch (error) {
      const message = describeError(error)

      logs.push(
        ...batch.map((entry) => ({
          symbol: entry.label,
          source: entry.source,
          ok: false,
          message: `confirmation rejected — ${message}`,
          at: checkedAt,
        })),
      )
      errors.push(
        `${collection} confirmation for ${batch.map((entry) => entry.label).join(', ')}: ${message}`,
      )
    }
  }

  return { checkedAt, confirmedIds, logs, errors }
}

const confirmedValue = <T extends { readonly checkedAt: string }>(
  value: T,
  confirmation: Confirmation | null,
  outcome: ConfirmOutcome,
): T =>
  confirmation === null || !outcome.confirmedIds.has(confirmation.id)
    ? value
    : { ...value, checkedAt: outcome.checkedAt }

export type { Confirmation, Figure, OlderAnswer, StoredFigure }
export {
  AGREEMENT_TOLERANCE,
  agrees,
  checkOlderAnswer,
  confirmedValue,
  confirmedWithin,
  confirmStored,
  describeFigure,
  fxConfirmWindows,
  notConfirmedMessage,
  priceConfirmWindows,
}
