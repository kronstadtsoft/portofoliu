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

const agrees = (answered: Figure, stored: Figure): boolean =>
  answered.unit === stored.unit &&
  (Date.parse(answered.at) === Date.parse(stored.at) ||
    Math.abs(answered.value - stored.value) <= Math.abs(stored.value) * AGREEMENT_TOLERANCE)

const describeFigure = ({ value, unit, at }: Figure): string => `${value} ${unit} at ${at}`

const checkOlderAnswer = (
  answered: Figure,
  stored: StoredFigure,
  candidate: Confirmation,
  at: Date,
  windowMinutes: number,
): OlderAnswer => {
  if (!agrees(answered, stored)) {
    return {
      confirmation: null,
      log: {
        symbol: candidate.label,
        source: candidate.source,
        ok: false,
        message: `not confirmed — ${candidate.source} answered ${describeFigure(answered)}, stored ${describeFigure(stored)}`,
        at: at.toISOString(),
      },
    }
  }

  return {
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
      await cms.confirmRows(
        collection,
        batch.map((entry) => entry.id),
        checkedAt,
      )

      for (const entry of batch) {
        confirmedIds.add(entry.id)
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

export type { Confirmation }
export { checkOlderAnswer, confirmedValue, confirmStored, fxConfirmWindows, priceConfirmWindows }
