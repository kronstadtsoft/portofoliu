import type { LabelLocale } from './exposureText'
import type { CategoryTotal } from './networth'
import { type AllocationTargets, type CategoryKey, distanceFromTargets } from './targets'

/** How many whole percentage points away from its target a category may be before the member is told. */
export const MIN_DRIFT_POINTS = 1

export const MAX_DRIFT_POINTS = 50

export const isDriftPoints = (value: unknown): value is number =>
  Number.isInteger(value) && Number(value) >= MIN_DRIFT_POINTS && Number(value) <= MAX_DRIFT_POINTS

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
    crypto: 'Crypto',
    other: 'Other',
  },
  ro: {
    equities: 'Acțiuni și fonduri',
    property: 'Proprietăți',
    bonds: 'Obligațiuni',
    gold: 'Aur',
    cash: 'Numerar',
    crypto: 'Cripto',
    other: 'Altele',
  },
}

const POINT_PLACES = 1

const TARGET_PLACES = 2

export interface Drift {
  readonly key: CategoryKey
  /** As it is shown, which is also how it is compared with the limit. */
  readonly points: number
  readonly above: boolean
  readonly target: number
}

/** The categories at least `limit` points away from their targets. */
export const driftsFrom = (
  byKind: readonly Pick<CategoryTotal, 'kind' | 'value'>[],
  targets: AllocationTargets,
  limit: number,
): readonly Drift[] =>
  (distanceFromTargets(byKind, targets) ?? [])
    .map(({ key, points, target }) => ({
      key,
      points: Number(Math.abs(points).toFixed(POINT_PLACES)),
      above: points > 0,
      target: Number(target.toFixed(TARGET_PLACES)),
    }))
    .filter(({ points }) => points >= limit)

export const driftSentence = ({ key, points, above, target }: Drift): string =>
  `${LABELS.en[key]}: ${points.toFixed(POINT_PLACES)} points ` +
  `${above ? 'above' : 'below'} the target of ${target}%`

/** What `other` was called in stored sentences before crypto had its own category. */
const LABEL_WITH_CRYPTO = 'Crypto and other'

const SENTENCE =
  /^(?<label>[^:]+): (?<points>\d{1,3}\.\d) points (?<side>above|below) the target of (?<target>\d{1,3}(?:\.\d+)?)%$/

/** The parts of a stored sentence, or null for one about something else. */
export const readDrift = (sentence: string): Drift | null => {
  const { label, points, side, target } = SENTENCE.exec(sentence)?.groups ?? {}
  const key =
    label === LABEL_WITH_CRYPTO
      ? 'other'
      : (Object.keys(LABELS.en) as CategoryKey[]).find((one) => LABELS.en[one] === label)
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
