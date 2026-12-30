import { type CmsReader, readAllPages } from './cms-read.server'

const PAGE = 200

/** Far more than anyone can read in a month. An import into the calendar can come near it. */
const MOST_PAGES = 10

/** Every event of a month, in the shape of one answer of the CMS. */
export const readMonthEvents = (
  cms: CmsReader,
  { start, end }: { readonly start: string; readonly end: string },
  where: Readonly<Record<string, string>>,
) =>
  readAllPages(
    cms,
    '/api/events',
    {
      depth: '1',
      sort: 'date,id',
      'where[date][greater_than_equal]': start,
      'where[date][less_than]': end,
      ...where,
    },
    { limit: PAGE, maxPages: MOST_PAGES },
  )
