import { sampleWords } from '../../i18n/written.server'
import { asRecord, asRelationId } from '../cms-json'
import type { CmsReader } from '../cms-read.server'
import { type Doc, type SampleLedger, sampleLedger } from './ledger.server'

const FORBIDDEN = 403

const NOT_FOUND = 404

/** Payload's own page size when a query names none. */
const DEFAULT_LIMIT = 10

const CONDITION = /^where\[([^\]]+)\]\[([^\]]+)\]$/

const NOT_SAVED = 'This is a sample, so nothing was saved.'

type Test = (value: unknown, wanted: string) => boolean

const idOf = (value: unknown): unknown => asRelationId(value) ?? value

const compared = (value: unknown, wanted: unknown): number => {
  if (typeof value === 'number') {
    return value - Number(wanted)
  }
  return String(value ?? '').localeCompare(String(wanted ?? ''), 'en')
}

const OPERATORS: Readonly<Record<string, Test>> = {
  equals: (value, wanted) => String(idOf(value)) === wanted,
  not_equals: (value, wanted) => String(idOf(value)) !== wanted,
  in: (value, wanted) => wanted.split(',').includes(String(idOf(value))),
  exists: (value, wanted) => (value !== undefined && value !== null) === (wanted === 'true'),
  greater_than: (value, wanted) => compared(value, wanted) > 0,
  greater_than_equal: (value, wanted) => compared(value, wanted) >= 0,
  less_than: (value, wanted) => compared(value, wanted) < 0,
  less_than_equal: (value, wanted) => compared(value, wanted) <= 0,
}

const fieldAt = (doc: Doc, path: string): unknown =>
  path.split('.').reduce<unknown>((value, key) => asRecord(value)?.[key], doc)

const passes = (doc: Doc, params: URLSearchParams): boolean =>
  [...params].every(([key, wanted]) => {
    const [, field, operator] = CONDITION.exec(key) ?? []
    if (field === undefined || operator === undefined) {
      return true
    }
    const test = OPERATORS[operator]
    if (test === undefined) {
      throw new Error(`The sample ledger cannot answer ${key}`)
    }
    return test(fieldAt(doc, field), wanted)
  })

const ordered = (docs: readonly Doc[], sort: string | null): readonly Doc[] => {
  const keys = (sort ?? '').split(',').filter((key) => key !== '')
  return [...docs].sort((left, right) => {
    for (const key of keys) {
      const down = key.startsWith('-')
      const field = down ? key.slice(1) : key
      const order = compared(fieldAt(left, field), fieldAt(right, field))
      if (order !== 0) {
        return down ? -order : order
      }
    }
    return 0
  })
}

const found = (docs: readonly Doc[], params: URLSearchParams) => {
  const all = ordered(
    docs.filter((doc) => passes(doc, params)),
    params.get('sort'),
  )
  const limit = Number(params.get('limit') ?? DEFAULT_LIMIT)
  const page = Number(params.get('page') ?? 1)
  const totalPages = Math.max(1, Math.ceil(all.length / limit))
  return {
    docs: all.slice((page - 1) * limit, page * limit),
    totalDocs: all.length,
    totalPages,
    page,
    hasNextPage: page < totalPages,
  }
}

const market = ({ prices, fxRates }: SampleLedger, params: URLSearchParams) => {
  const symbols = params.get('symbols')?.split(',')
  return {
    prices: prices.filter((row) => symbols?.includes(String(row['symbol'])) ?? true),
    fxRates: params.get('fx') === '0' ? [] : fxRates,
  }
}

/** What the CMS would answer on this path, or null for a row that is not there. */
const answer = (ledger: SampleLedger, path: string): unknown => {
  const { pathname, searchParams } = new URL(path, 'https://sample.invalid')
  const asked = pathname.replace(/^\/api\//, '')
  if (asked === 'market/latest') {
    return market(ledger, searchParams)
  }
  if (asked === 'user-settings/mine') {
    return ledger.settings
  }
  const [collection = '', id] = asked.split('/')
  const listed = ledger.collections[asked]
  if (listed !== undefined || id === undefined) {
    // The sample has nothing in some collections, such as documents or assistant keys.
    return found(listed?.() ?? [], searchParams)
  }
  return ledger.collections[collection]?.().find((doc) => String(doc['id']) === id) ?? null
}

/**
 * Reads the sample ledger the way `cmsReader` reads a member's, so every page works on it without
 * knowing. It never reaches the CMS, and it refuses every write.
 */
export function sampleReader(now: Date): CmsReader {
  const ledger = sampleLedger(now)
  const readMaybe = async (path: string) => await sampleWords(answer(ledger, path))
  return {
    readMaybe,
    read: readMaybe,
    async fetch(path, init) {
      if ((init?.method ?? 'GET') !== 'GET') {
        return Response.json({ errors: [{ message: NOT_SAVED }] }, { status: FORBIDDEN })
      }
      const body = await readMaybe(path)
      return body === null ? new Response(null, { status: NOT_FOUND }) : Response.json(body)
    },
  }
}
