import { asNumber, asRecord, docsOf, query } from './cms-json'
import type { CmsReader } from './cms-read.server'

const PAGE_SIZE = '200'

// Only what the list shows, sorts and filters by: the prose, updates and valuation notes of every
// note would otherwise travel on each visit.
const LISTED_FIELDS = [
  'company',
  'ticker',
  'quoteSymbol',
  'status',
  'tags',
  'checklistItems',
  'scenarios',
  'buyZone',
  'intrinsicValue.valuePerShare',
  'intrinsicValue.currency',
  'expectedReturn.annualizedPct',
] as const

const LISTED = Object.fromEntries(
  LISTED_FIELDS.map((path) => [`select[${path.split('.').join('][')}]`, 'true']),
)

async function everyPage(
  cms: CmsReader,
  path: string,
  params: Record<string, string>,
): Promise<readonly Record<string, unknown>[]> {
  const pageOf = (page: number) =>
    cms.read(`${path}?${query({ ...params, limit: PAGE_SIZE, page: String(page) })}`)
  const first = await pageOf(1)
  const pages = asNumber(asRecord(first)?.['totalPages']) ?? 1
  const rest = await Promise.all(
    Array.from({ length: Math.max(pages - 1, 0) }, (_, index) => pageOf(index + 2)),
  )
  return [first, ...rest].flatMap(docsOf)
}

/**
 * Every note and every tag. The list filters, searches and counts in memory, so a single capped
 * read would silently drop whatever lay past the cap.
 */
export async function readResearchList(cms: CmsReader) {
  const [notes, tags] = await Promise.all([
    everyPage(cms, '/api/research', { depth: '1', sort: 'company', ...LISTED }),
    everyPage(cms, '/api/tags', { depth: '0', sort: 'name' }),
  ])
  return { notes, tags }
}
