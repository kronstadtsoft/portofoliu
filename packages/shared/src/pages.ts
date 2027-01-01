import { asFiniteNumber, asRecord } from './json'

const PAGE_LIMIT = 200

/** How many pages are asked for at once when the first one says how many there are. */
const PAGES_AT_ONCE = 6

interface PageOptions {
  readonly limit?: number
  readonly maxPages?: number
}

interface Pages {
  readonly payloads: readonly unknown[]
  readonly truncated: boolean
}

const readPages = async (
  readPage: (paging: Readonly<Record<'limit' | 'page', string>>) => Promise<unknown>,
  { limit = PAGE_LIMIT, maxPages = Number.POSITIVE_INFINITY }: PageOptions = {},
): Promise<Pages> => {
  const payloads: unknown[] = []
  let total = 1

  while (payloads.length < maxPages) {
    const from = payloads.length + 1
    const pages = Array.from(
      { length: Math.min(total - payloads.length, PAGES_AT_ONCE, maxPages - payloads.length) },
      (_, index) => readPage({ limit: String(limit), page: String(from + index) }),
    )
    payloads.push(...(await Promise.all(pages)))

    const record = asRecord(payloads.at(-1))
    const known = asFiniteNumber(record?.['totalPages'])

    if (record?.['hasNextPage'] !== true || (known !== undefined && payloads.length >= known)) {
      return { payloads, truncated: false }
    }
    // Without a total the next page is asked for alone, since it may be the last.
    total = known ?? payloads.length + 1
  }

  return { payloads, truncated: true }
}

export type { PageOptions, Pages }
export { readPages }
