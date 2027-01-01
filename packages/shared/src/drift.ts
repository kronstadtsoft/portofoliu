import type { LabelLocale } from './exposureText'
import type { CategoryTotal } from './networth'
import { type AllocationTargets, type CategoryKey, distanceFromTargets } from './targets'

/** How many percentage points away from its target a category may be before the member is told. */
export const MIN_DRIFT_POINTS = 1

export const MAX_DRIFT_POINTS = 50

export const isDriftPoints = (value: unknown): value is number =>
  typeof value === 'number' && value >= MIN_DRIFT_POINTS && value <= MAX_DRIFT_POINTS

/** A drift that lasts is said again after this long, and not before. */
export const DRIFT_REPEAT_DAYS = 30

/** Where the member sets the targets and the distance. */
export const TARGETS_PATH = '/targets'

const LABELS: Record<LabelLocale, Record<CategoryKey, string>> = {
  en: {
    equities: 'Stocks and funds',
    property: 'Property',
    bonds: 'Bonds',
    gold: 'Gold',
    cash: 'Cash',
    other: 'Crypto and other',
  },
  ro: {
    equities: 'Acțiuni și fonduri',
    property: 'Proprietăți',
    bonds: 'Obligațiuni',
    gold: 'Aur',
    cash: 'Numerar',
    other: 'Cripto și altele',
  },
}

const POINT_PLACES = 1

/** One sentence for each category at least `limit` points away from its target. */
export const driftSentences = (
  byKind: readonly Pick<CategoryTotal, 'kind' | 'value'>[],
  targets: AllocationTargets,
  limit: number,
): readonly string[] =>
  (distanceFromTargets(byKind, targets) ?? [])
    .filter(({ points }) => Math.abs(points) >= limit)
    .map(
      ({ key, points, target }) =>
        `${LABELS.en[key]}: ${Math.abs(points).toFixed(POINT_PLACES)} points ` +
        `${points > 0 ? 'above' : 'below'} the target of ${target}%`,
    )

export interface Drift {
  readonly key: CategoryKey
  readonly points: number
  readonly above: boolean
  readonly target: number
}

const SENTENCE =
  /^(?<label>[^:]+): (?<points>\d{1,3}\.\d) points (?<side>above|below) the target of (?<target>\d{1,3}(?:\.\d+)?)%$/

/** The parts of a stored sentence, or null for one about something else. */
export const readDrift = (sentence: string): Drift | null => {
  const { label, points, side, target } = SENTENCE.exec(sentence)?.groups ?? {}
  const key = (Object.keys(LABELS.en) as CategoryKey[]).find((one) => LABELS.en[one] === label)
  return key === undefined
    ? null
    : { key, points: Number(points), above: side === 'above', target: Number(target) }
}

/** The same drift, whatever its size: one category on one side of one target. */
export const sameDrift = (left: Drift, right: Drift): boolean =>
  left.key === right.key && left.above === right.above && left.target === right.target

const NUMBER_TAGS: Record<LabelLocale, string> = { en: 'en-IE', ro: 'ro-RO' }

/** A stored sentence about a drift in the language of the reader, or null for another one. */
export const driftText = (message: string, locale: LabelLocale): string | null => {
  const drift = readDrift(message)
  if (drift === null) {
    return null
  }
  const { key, above } = drift
  const label = LABELS[locale][key]
  const points = drift.points.toLocaleString(NUMBER_TAGS[locale], {
    minimumFractionDigits: POINT_PLACES,
  })
  const target = drift.target.toLocaleString(NUMBER_TAGS[locale])
  return locale === 'ro'
    ? `${label}: cu ${points} puncte ${above ? 'peste' : 'sub'} ținta de ${target}%`
    : `${label}: ${points} points ${above ? 'above' : 'below'} the target of ${target}%`
}
