import { IN_VALUES_PER_QUERY } from '@portfolio/shared'
import type { Access, FieldHook, PayloadRequest, Where } from 'payload'
import { findOwnRows } from '../fields/owner'
import { crossTenantReach } from './surface'
import { ownRows } from './tenant'

// The price fetch log is one table for every tenant. An owner and the prices worker see all of
// it; a member sees only the symbols their own holdings and research notes carry, and never the
// raw upstream text, which is neither theirs nor safe to hand to an agent as instructions.

const OWNED_SYMBOLS = 'priceFetchLogOwnedSymbols'

const ownedSymbols = async (req: PayloadRequest, owner: number): Promise<ReadonlySet<string>> => {
  const cached = req.context[OWNED_SYMBOLS]
  if (cached instanceof Set) {
    return cached as ReadonlySet<string>
  }
  const [holdings, research] = await Promise.all([
    findOwnRows(
      req,
      'holdings',
      { and: [{ owner: { equals: owner } }, { symbol: { exists: true } }] },
      { symbol: true },
    ),
    findOwnRows(
      req,
      'research',
      { and: [{ owner: { equals: owner } }, { quoteSymbol: { exists: true } }] },
      { quoteSymbol: true },
    ),
  ])
  const symbols = new Set<string>()
  for (const value of [
    ...holdings.map((row) => row['symbol']),
    ...research.map((row) => row['quoteSymbol']),
  ]) {
    if (typeof value === 'string' && value.trim() !== '') {
      symbols.add(value.trim())
    }
  }
  req.context[OWNED_SYMBOLS] = symbols
  return symbols
}

const listedValues = (value: unknown): readonly string[] | null => {
  if (typeof value === 'string') {
    return value.split(',')
  }
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
    ? (value as readonly string[])
    : null
}

// The symbols a constraint on `symbol` pins the result to, when it is exactly one `equals` or
// `in`. Anything else (an `or`, `like`, `not_in`, a second operator) pins nothing here.
const pinnedBy = (constraint: unknown): readonly string[] | null => {
  if (typeof constraint !== 'object' || constraint === null || Array.isArray(constraint)) {
    return null
  }
  const entries = Object.entries(constraint)
  if (entries.length !== 1) {
    return null
  }
  const [operator, value] = entries[0] ?? []
  if (operator === 'equals') {
    return typeof value === 'string' ? [value] : null
  }
  return operator === 'in' ? listedValues(value) : null
}

const asWhere = (value: unknown): Where | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Where) : null

const MAX_ACCESS_SYMBOLS = 40

type SymbolCollection = 'price-fetch-log' | 'prices'

// The symbol set the request's own filter restricts every row to: a top-level `symbol`
// constraint, or one inside a top-level `and` with no top-level `or` that could widen it.
const requestedSymbols = (where: unknown): readonly string[] | null => {
  const top = asWhere(where)
  if (top === null || top['or'] !== undefined) {
    return null
  }
  const direct = pinnedBy(top['symbol'])
  if (direct !== null) {
    return direct
  }
  const conjuncts = Array.isArray(top['and']) ? top['and'] : []
  for (const conjunct of conjuncts) {
    const pinned = pinnedBy(asWhere(conjunct)?.['symbol'])
    if (pinned !== null) {
      return pinned
    }
  }
  return null
}

const readsOwnedRow = async (
  collection: SymbolCollection,
  id: string | number,
  owned: ReadonlySet<string>,
  req: PayloadRequest,
): Promise<boolean> => {
  const doc = (await req.payload.findByID({
    collection,
    depth: 0,
    disableErrors: true,
    id,
    overrideAccess: true,
    req,
    select: { symbol: true },
  })) as { symbol?: unknown } | null
  return typeof doc?.symbol === 'string' && owned.has(doc.symbol)
}

// Never returns `true` for a member: find-by-ID checks the stored row's symbol directly (ignoring
// any query `where`), and list/count always emits a `{ symbol: { in } }` access filter so Payload
// cannot drop or widen it via compound `or` clauses.
const readOwnSymbol =
  (collection: SymbolCollection): Access =>
  async ({ id, req }) => {
    if (crossTenantReach(req)) {
      return true
    }
    const scope = ownRows(req.user)
    if (scope === false) {
      return false
    }
    const owned = await ownedSymbols(req, scope.owner.equals)
    if (owned.size === 0) {
      return false
    }
    if (id !== undefined) {
      return readsOwnedRow(collection, id, owned, req)
    }
    const requested = requestedSymbols(req.query?.['where'])
    const candidates = requested ?? [...owned].sort()
    const allowed: string[] = []
    const seen = new Set<string>()
    for (const symbol of candidates) {
      if (owned.has(symbol) && !seen.has(symbol)) {
        seen.add(symbol)
        allowed.push(symbol)
        if (allowed.length >= Math.min(IN_VALUES_PER_QUERY, MAX_ACCESS_SYMBOLS)) {
          break
        }
      }
    }
    return allowed.length === 0 ? false : { symbol: { in: allowed } }
  }

const readOwnSymbolLog: Access = readOwnSymbol('price-fetch-log')

const readOwnSymbolPrices: Access = readOwnSymbol('prices')

const FAILURE_KINDS = [
  'unknown-currency',
  'unsupported',
  'no-price',
  'network',
  'parse',
  'http',
] as const

const kindMarker = (kind: string): RegExp => new RegExp(`(?:^|[\\s:;,(])${kind}:`)

// What a member is told about a fetch: one of a fixed handful of phrases, never upstream text.
const memberMessage = (raw: unknown, ok: unknown): string | null => {
  if (ok === true) {
    return raw === null || raw === undefined || raw === '' ? null : 'fetched'
  }
  if (typeof raw !== 'string' || raw.trim() === '') {
    return null
  }
  const kind = FAILURE_KINDS.find((candidate) => kindMarker(candidate).test(raw))
  return kind === undefined ? 'fetch failed' : `fetch failed: ${kind}`
}

const redactForMembers: FieldHook = ({ overrideAccess, req, siblingData, value }) =>
  overrideAccess === true || crossTenantReach(req)
    ? value
    : memberMessage(value, (siblingData as { ok?: unknown } | undefined)?.ok)

export {
  MAX_ACCESS_SYMBOLS,
  memberMessage,
  ownedSymbols,
  readOwnSymbol,
  readOwnSymbolLog,
  readOwnSymbolPrices,
  redactForMembers,
  requestedSymbols,
}
