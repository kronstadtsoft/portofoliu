import { asFiniteNumber, asRecord } from './json'

const PAGE_LIMIT = 200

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

  for (let page = 1; page <= maxPages; page += 1) {
    const payload = await readPage({ limit: String(limit), page: String(page) })

    payloads.push(payload)

    const record = asRecord(payload)
    const last = asFiniteNumber(record?.['totalPages']) ?? Number.POSITIVE_INFINITY

    if (record?.['hasNextPage'] !== true || page >= last) {
      return { payloads, truncated: false }
    }
  }

  return { payloads, truncated: true }
}

export type { PageOptions, Pages }
export { readPages }
