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
  /** The companies read from a file of the fund, `FORGET`, or nothing to leave them as they are. */
  readonly contents: string
}

export const FORGET = 'forget'

export const BLANK_EXPOSURE: ExposureDraft = {
  sectors: '',
  countries: '',
  'lent-sectors': '',
  'lent-countries': '',
  contents: '',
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
 * The whole draft, or nothing when neither list changed and no file was read. The server reads the
 * lists, since only it knows the names of the countries.
 */
export const exposureSave = (draft: ExposureDraft, opened: ExposureDraft | null): SaveBody => ({
  ok: true,
  body:
    opened === null ||
    (draft.contents === '' && EXPOSURE_FIELDS.every((field) => draft[field] === opened[field]))
      ? {}
      : {
          sectors: draft.sectors,
          countries: draft.countries,
          ...(draft.contents === ''
            ? {}
            : { contents: draft.contents === FORGET ? null : draft.contents }),
          // Of the version being changed: after a lost answer that is one this draft made itself.
          'lent-sectors': opened['lent-sectors'],
          'lent-countries': opened['lent-countries'],
        },
})

/**
 * The same for a draft that was sent, over a version read since. The companies are left out, since
 * the record does not say which ones it holds, and sending them twice changes nothing.
 */
export const exposureLeft = (sent: ExposureDraft, stored: ExposureDraft | null): SaveBody =>
  exposureSave({ ...sent, contents: '' }, stored)

/** "U.S." is typed for "US", and printed inside the names of islands. */
const searched = (text: string): string => folded(text).replaceAll('.', '')

/** What a search finds: an exact name or code first, then names that start with it. */
export function choicesFor(query: string, options: readonly Choice[]): readonly Choice[] {
  const wanted = searched(query).trim()
  const rank = ({ label, also }: Choice): number => {
    const names = [label, ...also].map(searched)
    return names.includes(wanted) ? 0 : names.some((name) => name.startsWith(wanted)) ? 1 : 2
  }
  return options
    .filter(({ label, also }) =>
      [label, ...also].some((name) => matchesSearch(searched(query), searched(name))),
    )
    .map((option) => ({ option, at: rank(option) }))
    .sort((one, other) => one.at - other.at)
    .map(({ option }) => option)
}
