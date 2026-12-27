import {
  countryAliases,
  EXPOSURE_FIELDS,
  type ExposureField,
  type ExposureReading,
  type ExposureShares,
  exposureKeysByLabel,
  exposureText,
  type LabelLocale,
  lentName,
  readExposureText,
  sameShares,
} from '@portfolio/shared'
import { textOf } from './ledger-fields'
import type { FormFailure } from './payload-errors'
import type { SelectOption } from './select-options'

const WHOLE = 100

export const NOT_KNOWN = 'Not known'

export const EXPOSURE_WORDS: Record<
  ExposureField,
  { readonly one: string; readonly heading: string }
> = {
  sectors: { one: 'sector', heading: 'Sectors' },
  countries: { one: 'country', heading: 'Countries' },
}

export const exposureOptions = (
  field: ExposureField,
  locale: LabelLocale,
): readonly (SelectOption & { readonly also: readonly string[] })[] =>
  exposureKeysByLabel(field, locale).map(({ key, label }) => ({
    value: key,
    label,
    also: field === 'countries' ? countryAliases(key) : [],
  }))

/** One company sits in one sector and one country, unless the member wrote it otherwise. */
export const isWhole = (shares: ExposureShares | null): boolean => {
  const all = Object.values(shares ?? {})
  return all.length === 0 || (all.length === 1 && all[0] === WHOLE)
}

/** What the form starts with: the key for a pick from a list, or one share on each line. */
export const exposureDraft = (
  field: ExposureField,
  shares: ExposureShares | null,
  picks: boolean,
  locale: LabelLocale = 'en',
): string => {
  const [only = ''] = Object.keys(shares ?? {})
  return picks ? only : exposureText(field, shares, locale)
}

function problemOf(field: ExposureField, reading: ExposureReading & { ok: false }): string {
  const { one } = EXPOSURE_WORDS[field]
  switch (reading.reason) {
    case 'name':
      return `No ${one} is known by the name in “${reading.line}”.`
    case 'share':
      return `“${reading.line}” needs a percentage between 0 and 100.`
    case 'numbers':
      return `“${reading.line}” has more than one number. Keep only its percentage.`
    case 'repeated':
      return `“${reading.line}” is there twice.`
    default:
      return `These add up to ${reading.sum}%, which is more than the whole.`
  }
}

type ExposureBody = Partial<Record<ExposureField, ExposureShares | null>>

/** Whether the list still says what was lent, so that it stays lent and follows later edits. */
function isStillLent(form: FormData, field: ExposureField, shares: ExposureShares | null): boolean {
  const lent = textOf(form, lentName(field))
  const reading = lent === '' ? null : readExposureText(field, lent)
  return reading?.ok === true && sameShares(reading.shares, shares)
}

export function exposureIn(
  form: FormData,
):
  | { readonly ok: true; readonly value: ExposureBody }
  | { readonly ok: false; readonly failure: FormFailure } {
  const fields: Record<string, string> = {}
  const body: ExposureBody = {}
  // A reader with its own words shows one refusal at a time.
  let first: Pick<FormFailure, 'code' | 'about'> | undefined
  for (const field of EXPOSURE_FIELDS) {
    const reading = readExposureText(field, textOf(form, field))
    if (!reading.ok) {
      fields[field] = problemOf(field, reading)
      first ??=
        reading.reason === 'sum'
          ? { code: `exposure-sum-${field}`, about: String(reading.sum) }
          : { code: `exposure-${reading.reason}`, about: reading.line }
    } else if (reading.shares === null && textOf(form, lentName(field)) !== '') {
      fields[field] = 'Another holding of this symbol has this list. Clear it there.'
      first ??= { code: 'exposure-lent' }
    } else if (!isStillLent(form, field, reading.shares)) {
      body[field] = reading.shares
    }
  }
  return Object.keys(fields).length === 0
    ? { ok: true, value: body }
    : { ok: false, failure: { ...first, message: null, fields } }
}
