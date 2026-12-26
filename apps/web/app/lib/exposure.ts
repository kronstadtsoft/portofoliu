import {
  EXPOSURE_FIELDS,
  type ExposureField,
  type ExposureReading,
  type ExposureShares,
  exposureKeysByLabel,
  exposureText,
  readExposureText,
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

export const exposureOptions = (field: ExposureField): readonly SelectOption[] => [
  { value: '', label: NOT_KNOWN },
  ...exposureKeysByLabel(field).map(({ key, label }) => ({ value: key, label })),
]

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
): string => {
  const [only = ''] = Object.keys(shares ?? {})
  return picks ? only : exposureText(field, shares)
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

type ExposureBody = Record<ExposureField, ExposureShares | null>

export function exposureIn(
  form: FormData,
):
  | { readonly ok: true; readonly value: ExposureBody }
  | { readonly ok: false; readonly failure: FormFailure } {
  const fields: Record<string, string> = {}
  const body: ExposureBody = { sectors: null, countries: null }
  for (const field of EXPOSURE_FIELDS) {
    const reading = readExposureText(field, textOf(form, field))
    if (reading.ok) {
      body[field] = reading.shares
    } else {
      fields[field] = problemOf(field, reading)
    }
  }
  return Object.keys(fields).length === 0
    ? { ok: true, value: body }
    : { ok: false, failure: { message: null, fields } }
}
