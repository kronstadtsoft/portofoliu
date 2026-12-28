import {
  type ExposureField,
  type FundContents,
  fitsFundFile,
  readFundFile,
} from '@portfolio/shared'
import { phrase } from '../i18n/text'
import { exposureDraft } from './exposure'
import type { Draft } from './ledger-fields'
import { listIn, refused } from './list-upload.server'
import { draftOf, type FormFailure } from './payload-errors'

/** The broadest funds have some 13,000 lines, which is far longer than any statement. */
const MOST = 4 * 1024 * 1024

const EMPTY = phrase('Choose the file with what the fund holds.')

const PROBLEMS = {
  headings: phrase(
    'No list of holdings was found in that file. It needs a column with the weight of each, and one with its sector or country.',
  ),
  lines: phrase(
    'Some lines in that file have a weight that cannot be read, so nothing was read from it. A file saved as Excel often works better.',
  ),
  names: phrase('No sector or country in that file is known by its name, so nothing was read.'),
  weights: phrase(
    'The weights in that file do not add up to a whole fund, so nothing was read from it.',
  ),
} as const

export interface FundRead extends Pick<FundContents, 'count' | 'share' | 'unknown'> {
  readonly sheet: string | null
  /** The list that the file does not have, which stays as it was. */
  readonly missing: ExposureField | null
}

/** What the form of a fund's sectors and countries should open with, from the file of the fund. */
export async function readFund(
  form: FormData,
): Promise<FormFailure | { readonly fund: FundRead; readonly draft: Draft }> {
  const list = await listIn(form, EMPTY, fitsFundFile, MOST)
  if (!('text' in list)) {
    return list
  }
  const read = readFundFile(list.text)
  if (!read.ok) {
    return refused(PROBLEMS[read.reason])
  }
  const { sectors, countries, count, share, unknown } = read
  return {
    fund: {
      count,
      share,
      unknown,
      sheet: list.sheet,
      missing: sectors === null ? 'sectors' : countries === null ? 'countries' : null,
    },
    draft: {
      ...draftOf(form),
      ...(sectors === null ? {} : { sectors: exposureDraft('sectors', sectors, false) }),
      ...(countries === null ? {} : { countries: exposureDraft('countries', countries, false) }),
    },
  }
}
