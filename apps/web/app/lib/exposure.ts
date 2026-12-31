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
import { currentLanguage } from '../i18n/language'
import { phrase, type Text, t } from '../i18n/text'
import { textOf } from './ledger-fields'
import type { FormFailure } from './payload-errors'
import type { SelectOption } from './select-options'

const WHOLE = 100

/** The entries of the form with the companies of a fund. */
export const CONTENTS = 'contents'

export const FORGET_CONTENTS = 'forget-contents'

export const NOT_KNOWN = phrase('Not known')

export const EXPOSURE_WORDS: Record<ExposureField, { readonly one: Text; readonly heading: Text }> =
  {
    sectors: { one: phrase('sector'), heading: phrase('Sectors') },
    countries: { one: phrase('country'), heading: phrase('Countries') },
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
  locale: LabelLocale = currentLanguage(),
): string => {
  const [only = ''] = Object.keys(shares ?? {})
  return picks ? only : exposureText(field, shares, locale)
}

function problemOf(field: ExposureField, reading: ExposureReading & { ok: false }): string {
  switch (reading.reason) {
    case 'name':
      return t(
        field === 'sectors'
          ? 'No sector is known by the name in “{line}”.'
          : 'No country is known by the name in “{line}”.',
        { line: reading.line },
      )
    case 'share':
      return t('“{line}” needs a percentage between 0 and 100.', { line: reading.line })
    case 'numbers':
      return t('“{line}” has more than one number. Keep only its percentage.', {
        line: reading.line,
      })
    case 'repeated':
      return t('“{line}” is there twice.', { line: reading.line })
    default:
      return t('These add up to {sum}%, which is more than the whole.', { sum: reading.sum })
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
      fields[field] = t('Another holding of this symbol has this list. Clear it there.')
      first ??= { code: 'exposure-lent' }
    } else if (!isStillLent(form, field, reading.shares)) {
      body[field] = reading.shares
    }
  }
  return Object.keys(fields).length === 0
    ? { ok: true, value: body }
    : { ok: false, failure: { ...first, message: null, fields } }
}
