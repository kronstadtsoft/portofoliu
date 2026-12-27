import { EXPOSURE_FIELDS, folded, lentName, matchesSearch } from '@portfolio/shared'
import type { SaveBody } from './drafts'
import type { Choice, HoldingExposureData } from './types'

/**
 * Both lists as text, each with the list that another holding of the same symbol lent, or nothing.
 * The lent one stays as it was when the editor opened, so that a list left alone stays lent.
 */
export interface ExposureDraft {
  readonly sectors: string
  readonly countries: string
  readonly 'lent-sectors': string
  readonly 'lent-countries': string
}

export const BLANK_EXPOSURE: ExposureDraft = {
  sectors: '',
  countries: '',
  'lent-sectors': '',
  'lent-countries': '',
}

export const exposureDraftOf = (written: HoldingExposureData['written']): ExposureDraft => ({
  ...BLANK_EXPOSURE,
  ...Object.fromEntries(
    written.flatMap(({ field, text, borrowed }) => [
      [field, text],
      [lentName(field), borrowed ? text : ''],
    ]),
  ),
})

/**
 * The whole draft, or nothing when neither list changed. The server reads the lists, since only it
 * knows the names of the countries.
 */
export const exposureSave = (draft: ExposureDraft, opened: ExposureDraft | null): SaveBody => ({
  ok: true,
  body:
    opened === null || EXPOSURE_FIELDS.every((field) => draft[field] === opened[field])
      ? {}
      : { ...draft },
})

/** What a search finds: an exact name or code first, then names that start with it. */
export function choicesFor(query: string, options: readonly Choice[]): readonly Choice[] {
  const wanted = folded(query).trim()
  const rank = ({ label, also }: Choice): number => {
    const names = [label, ...also].map(folded)
    return names.includes(wanted) ? 0 : names.some((name) => name.startsWith(wanted)) ? 1 : 2
  }
  return options
    .filter(({ label, also }) => [label, ...also].some((name) => matchesSearch(query, name)))
    .map((option) => ({ option, at: rank(option) }))
    .sort((one, other) => one.at - other.at)
    .map(({ option }) => option)
}
