import {
  EXPOSURE_FIELDS,
  type ExposureField,
  type FundContents,
  type FundSummary,
  fitsFundFile,
  fundContentsOf,
  type LabelLocale,
  MAX_FUND_FILE_BYTES,
  readFundFile,
} from '@portfolio/shared'
import { currentLanguage } from '../i18n/language'
import { phrase } from '../i18n/text'
import { CONTENTS, exposureDraft, FORGET_CONTENTS } from './exposure'
import { type Draft, textOf } from './ledger-fields'
import { listIn, refused } from './list-upload.server'
import { draftOf, type FormFailure } from './payload-errors'

const EMPTY = phrase('Choose the file with what the fund holds.')

const TOO_LARGE = phrase(
  'That file is too large. The file of a fund can have 4 MB and 20,000 rows.',
)

const PROBLEMS = {
  headings: phrase(
    'No list of holdings was found in that file. It needs a column with the weight of each, and one with its sector or country.',
  ),
  lines: phrase(
    'Some lines in that file have a weight that cannot be read, so nothing was read from it. A file saved as Excel often works better.',
  ),
  names: phrase('No sector or country in that file is known by its name, so nothing was read.'),
  rows: phrase('That file has headings but no holdings under them, so nothing was read from it.'),
  weights: phrase(
    'The weights in that file do not add up to a whole fund, so nothing was read from it.',
  ),
} as const

/** The companies of a fund, as the form carries them from the file to the save. */
export function contentsIn(form: FormData): { readonly contents?: FundContents | null } {
  if (form.has(FORGET_CONTENTS)) {
    return { contents: null }
  }
  try {
    const contents = fundContentsOf(JSON.parse(textOf(form, CONTENTS)))
    return contents === null ? {} : { contents }
  } catch {
    // No file was read, so what is stored stays.
    return {}
  }
}

export interface FundRead extends Pick<FundSummary, 'count' | 'share' | 'unknown'> {
  readonly sheet: string | null
  /** The lists that the file does not have, which stay as they were. */
  readonly missing: readonly ExposureField[]
  /** How many lines are kept with the holding once the member saves. */
  readonly kept: number
}

/** What the form of a fund's sectors and countries should open with, from the file of the fund. */
export async function readFund(
  form: FormData,
  locale: LabelLocale = currentLanguage(),
): Promise<FormFailure | { readonly fund: FundRead; readonly draft: Draft }> {
  const list = await listIn(form, EMPTY, fitsFundFile, MAX_FUND_FILE_BYTES)
  if (!('text' in list)) {
    if (list.code === 'import-too-large') {
      return refused(TOO_LARGE, 'fund-too-large')
    }
    return list.code === 'import-empty' ? { ...list, code: 'fund-empty' } : list
  }
  const read = readFundFile(list.text)
  if (!read.ok) {
    return refused(PROBLEMS[read.reason], `fund-${read.reason}`)
  }
  const { sectors, countries, contents, count, share, unknown } = read
  return {
    fund: {
      count,
      share,
      unknown,
      sheet: list.sheet === null ? null : list.sheet.name,
      missing: EXPOSURE_FIELDS.filter((field) => read[field] === null),
      kept: contents?.length ?? 0,
    },
    draft: {
      ...draftOf(form),
      [CONTENTS]: JSON.stringify(contents ?? []),
      ...(sectors === null ? {} : { sectors: exposureDraft('sectors', sectors, false, locale) }),
      ...(countries === null
        ? {}
        : { countries: exposureDraft('countries', countries, false, locale) }),
    },
  }
}
