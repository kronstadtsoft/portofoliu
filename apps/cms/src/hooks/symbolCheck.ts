import { getCloudflareContext } from '@opennextjs/cloudflare'
import { withinRateLimit, workerLog } from '@portfolio/shared'
import {
  type ChainOutcome,
  describeAttempts,
  resolveQuote,
  type SymbolVerdict,
  unknownSymbolMessage,
  verdictFor,
} from '@portfolio/shared/quotes'
import type {
  CollectionAfterChangeHook,
  CollectionBeforeValidateHook,
  PayloadRequest,
} from 'payload'
import { ValidationError } from 'payload'
import { authedByKey } from '../access/apiKey'
import type { Holding } from '../payload-types'

type SymbolResolver = (symbol: string, signal?: AbortSignal) => Promise<ChainOutcome>

const defaultResolve: SymbolResolver = (symbol, signal) => resolveQuote(symbol, undefined, signal)

type SymbolCollection = 'holdings' | 'research'

type CheckVerdict = SymbolVerdict | 'rate-limited'

interface CheckedSymbol {
  readonly verdict: CheckVerdict
  readonly outcome: ChainOutcome
}

interface PendingUnverified {
  readonly collection: SymbolCollection
  readonly symbol: string
  readonly outcome: ChainOutcome
}

const SYMBOL_CHECK_BUDGET_MS = 4000

const RECENT_PRICE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

const TOO_MANY_SYMBOL_CHECKS_MESSAGE =
  'Too many new symbol checks in a short time. Please wait a minute and try again.'

const CHECKED_SYMBOLS = 'checkedSymbols'

const PENDING_UNVERIFIED = 'pendingUnverifiedSymbols'

const LOGGED_UNVERIFIED = 'loggedUnverifiedSymbols'

const COLLECTION_NOUN: Record<SymbolCollection, string> = {
  holdings: 'holding',
  research: 'research note',
}

const log = workerLog('portfolio-cms')

const trimmedSymbol = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const unverifiedKey = (collection: SymbolCollection, symbol: string): string =>
  `${collection}:${symbol}`

const unverifiedMessage = (
  collection: SymbolCollection,
  symbol: string,
  outcome: ChainOutcome,
): string =>
  `the ${COLLECTION_NOUN[collection]} carrying ${symbol} was saved without the symbol being ` +
  `checked — a price source could not be reached: ${describeAttempts(outcome.attempts)}`

const cachedOutcome = (symbol: string): ChainOutcome => ({
  symbol,
  quote: null,
  source: null,
  attempts: [],
})

const outOfBudget = (symbol: string, budgetMs: number): ChainOutcome => ({
  symbol,
  quote: null,
  source: null,
  attempts: [
    {
      source: 'manual',
      ok: false,
      message: `the symbol check gave up after ${budgetMs}ms`,
      kind: 'network',
      status: null,
    },
  ],
})

const withinBudget = (
  symbol: string,
  resolve: SymbolResolver,
  budgetMs: number,
): Promise<ChainOutcome> => {
  const expiry = AbortSignal.timeout(budgetMs)
  const expired = new Promise<ChainOutcome>((settle) => {
    expiry.addEventListener(
      'abort',
      () => {
        settle(outOfBudget(symbol, budgetMs))
      },
      { once: true },
    )
  })

  return Promise.race([resolve(symbol, expiry), expired])
}

const contextRecord = (req: PayloadRequest): Record<string, unknown> | null => {
  const context = req.context as Record<string, unknown> | undefined
  return context === undefined ? null : context
}

const checkedSoFar = (req: PayloadRequest): Map<string, Promise<CheckedSymbol>> => {
  const context = contextRecord(req)

  if (context === null) {
    return new Map<string, Promise<CheckedSymbol>>()
  }

  const held = context[CHECKED_SYMBOLS]

  if (held instanceof Map) {
    return held as Map<string, Promise<CheckedSymbol>>
  }

  const fresh = new Map<string, Promise<CheckedSymbol>>()

  context[CHECKED_SYMBOLS] = fresh

  return fresh
}

const pendingUnverified = (req: PayloadRequest): Map<string, PendingUnverified> | null => {
  const context = contextRecord(req)

  if (context === null) {
    return null
  }

  const held = context[PENDING_UNVERIFIED]

  if (held instanceof Map) {
    return held as Map<string, PendingUnverified>
  }

  const fresh = new Map<string, PendingUnverified>()

  context[PENDING_UNVERIFIED] = fresh

  return fresh
}

const loggedUnverified = (req: PayloadRequest): Set<string> | null => {
  const context = contextRecord(req)

  if (context === null) {
    return null
  }

  const held = context[LOGGED_UNVERIFIED]

  if (held instanceof Set) {
    return held as Set<string>
  }

  const fresh = new Set<string>()

  context[LOGGED_UNVERIFIED] = fresh

  return fresh
}

const stashUnverified = (
  req: PayloadRequest,
  collection: SymbolCollection,
  symbol: string,
  outcome: ChainOutcome,
): void => {
  const key = unverifiedKey(collection, symbol)

  if (loggedUnverified(req)?.has(key) === true) {
    return
  }

  const pending = pendingUnverified(req)

  if (pending !== null && !pending.has(key)) {
    pending.set(key, { collection, symbol, outcome })
  }
}

const noteUnverified = async (
  req: PayloadRequest,
  collection: SymbolCollection,
  symbol: string,
  outcome: ChainOutcome,
): Promise<void> => {
  try {
    await req.payload.create({
      collection: 'price-fetch-log',
      overrideAccess: true,
      data: {
        symbol,
        source: 'cms',
        ok: false,
        message: unverifiedMessage(collection, symbol, outcome),
        at: new Date().toISOString(),
      },
    })
  } catch (error) {
    req.payload.logger.warn({ err: error, symbol }, 'could not record an unverified symbol')
  }
}

const isFreshStoredPrice = (doc: unknown, nowMs: number): boolean => {
  if (typeof doc !== 'object' || doc === null) {
    return false
  }

  const { price, checkedAt } = doc as { price?: unknown; checkedAt?: unknown }

  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
    return false
  }

  if (typeof checkedAt !== 'string') {
    return false
  }

  const checkedMs = Date.parse(checkedAt)

  return !Number.isNaN(checkedMs) && nowMs - checkedMs <= RECENT_PRICE_MAX_AGE_MS
}

const hasRecentStoredPrice = async (req: PayloadRequest, symbol: string): Promise<boolean> => {
  if (typeof req.payload?.find !== 'function') {
    return false
  }

  try {
    const result = await req.payload.find({
      collection: 'prices',
      where: { symbol: { equals: symbol } },
      sort: '-checkedAt',
      limit: 1,
      overrideAccess: true,
      depth: 0,
      req,
      select: { price: true, checkedAt: true },
    })

    const nowMs = Date.now()
    return Array.isArray(result?.docs) && result.docs.some((doc) => isFreshStoredPrice(doc, nowMs))
  } catch (error) {
    req.payload.logger?.warn?.(
      { err: error, symbol },
      'could not check stored prices before resolving symbol',
    )
    return false
  }
}

const symbolCheckLimiter = (): RateLimit | undefined => {
  try {
    return getCloudflareContext().env.SYMBOL_CHECK_LIMITER
  } catch {
    return undefined
  }
}

const isMachineCaller = (req: PayloadRequest): boolean =>
  req.user?.role === 'agent' && !authedByKey(req.user)

const withinSymbolChecks = (req: PayloadRequest): Promise<boolean> => {
  if (isMachineCaller(req)) {
    return Promise.resolve(true)
  }

  const userId = req.user?.id
  const key =
    userId === undefined || userId === null ? 'symbol-check:anon' : `symbol-check:${String(userId)}`

  return withinRateLimit({
    binding: 'SYMBOL_CHECK_LIMITER',
    key,
    limiter: symbolCheckLimiter(),
    log,
  })
}

const checkSymbolOnce = async (
  req: PayloadRequest,
  symbol: string,
  resolve: SymbolResolver,
  budgetMs: number,
): Promise<CheckedSymbol> => {
  if (await hasRecentStoredPrice(req, symbol)) {
    return { verdict: 'resolved', outcome: cachedOutcome(symbol) }
  }

  if (!(await withinSymbolChecks(req))) {
    return { verdict: 'rate-limited', outcome: cachedOutcome(symbol) }
  }

  const outcome = await withinBudget(symbol, resolve, budgetMs)

  return { verdict: verdictFor(outcome), outcome }
}

const checkSymbol = (
  req: PayloadRequest,
  symbol: string,
  resolve: SymbolResolver,
  budgetMs: number,
): Promise<CheckedSymbol> => {
  const seen = checkedSoFar(req)
  const known = seen.get(symbol)

  if (known !== undefined) {
    return known
  }

  const pending = checkSymbolOnce(req, symbol, resolve, budgetMs)

  seen.set(symbol, pending)

  return pending
}

// What a price-feed symbol may look like: Yahoo's dialect (AAPL, ASML.AS, GC=F, ^GSPC,
// BRK-B, EURUSD=X) and nothing else. It is checked before any source is asked, so a path, a
// query string or a URL never reaches an upstream request.
const QUOTE_SYMBOL_SHAPE = /^[A-Za-z0-9.=^_-]{1,24}$/

const SYMBOL_SHAPE_MESSAGE =
  'A price-feed symbol is 1 to 24 letters, digits and . = ^ _ - only, as in AAPL, ASML.AS or GC=F.'

const wellFormedSymbol = (symbol: string): boolean =>
  QUOTE_SYMBOL_SHAPE.test(symbol) && !symbol.includes('..')

const validateQuoteSymbol = (value: unknown): string | true => {
  if (value === null || value === undefined) {
    return true
  }
  const symbol = trimmedSymbol(value)
  return symbol === '' || wellFormedSymbol(symbol) ? true : SYMBOL_SHAPE_MESSAGE
}

interface SymbolField {
  readonly collection: SymbolCollection
  readonly path: string
  // Whether the merged document is priced from this symbol at all.
  readonly priced: (merged: Record<string, unknown>) => boolean
  // Whether the edit brings an unchanged symbol back into pricing, so it must be checked again.
  readonly revived: (merged: Record<string, unknown>, original: Record<string, unknown>) => boolean
}

const refuseSymbol = (field: SymbolField, req: PayloadRequest, message: string): never => {
  throw new ValidationError({
    collection: field.collection,
    errors: [{ message, path: field.path }],
    req,
  })
}

const needsCheck = (
  field: SymbolField,
  merged: Record<string, unknown>,
  original: Record<string, unknown> | undefined,
): boolean => {
  if (original === undefined) {
    return true
  }
  const changed = trimmedSymbol(merged[field.path]) !== trimmedSymbol(original[field.path])
  return changed || field.revived(merged, original)
}

const normaliseSymbolField = (
  data: Record<string, unknown> | undefined,
  path: string,
): Record<string, unknown> | undefined => {
  if (data === undefined || !(path in data)) {
    return data
  }
  const raw = data[path]
  if (typeof raw !== 'string') {
    return data
  }
  const trimmed = raw.trim()
  const canonical = trimmed === '' ? null : trimmed
  return canonical === raw ? data : { ...data, [path]: canonical }
}

const symbolCheckFor =
  (field: SymbolField) =>
  (
    resolve: SymbolResolver = defaultResolve,
    budgetMs: number = SYMBOL_CHECK_BUDGET_MS,
  ): CollectionBeforeValidateHook =>
  async ({ data, originalDoc, req }) => {
    const normalised = normaliseSymbolField(data as Record<string, unknown> | undefined, field.path)
    const original = originalDoc as Record<string, unknown> | undefined
    const merged: Record<string, unknown> = { ...original, ...normalised }
    const symbol = trimmedSymbol(merged[field.path])

    if (!field.priced(merged) || symbol === '' || !needsCheck(field, merged, original)) {
      return normalised
    }

    if (!wellFormedSymbol(symbol)) {
      refuseSymbol(field, req, SYMBOL_SHAPE_MESSAGE)
    }

    const { outcome, verdict } = await checkSymbol(req, symbol, resolve, budgetMs)

    if (verdict === 'rate-limited') {
      refuseSymbol(field, req, TOO_MANY_SYMBOL_CHECKS_MESSAGE)
    }

    if (verdict === 'unknown') {
      refuseSymbol(field, req, unknownSymbolMessage(symbol, outcome))
    }

    if (verdict === 'unreachable') {
      stashUnverified(req, field.collection, symbol, outcome)
    }

    return normalised
  }

const recordUnverifiedFor =
  (field: SymbolField): CollectionAfterChangeHook =>
  async ({ doc, req }) => {
    const symbol = trimmedSymbol((doc as Record<string, unknown> | undefined)?.[field.path])

    if (symbol === '') {
      return doc
    }

    const pending = pendingUnverified(req)

    if (pending === null) {
      return doc
    }

    const key = unverifiedKey(field.collection, symbol)
    const entry = pending.get(key)

    if (entry === undefined) {
      return doc
    }

    pending.delete(key)
    loggedUnverified(req)?.add(key)
    await noteUnverified(req, entry.collection, entry.symbol, entry.outcome)

    return doc
  }

const holdingSymbol: SymbolField = {
  collection: 'holdings',
  path: 'symbol',
  priced: (merged) =>
    (merged as Partial<Holding>).valuation === 'price-feed' &&
    (merged as Partial<Holding>).lifecycle !== 'delisted',
  revived: (merged, original) =>
    ((original as Partial<Holding>).lifecycle === 'delisted' &&
      (merged as Partial<Holding>).lifecycle !== 'delisted') ||
    ((original as Partial<Holding>).valuation === 'manual' &&
      (merged as Partial<Holding>).valuation === 'price-feed'),
}

const researchQuoteSymbol: SymbolField = {
  collection: 'research',
  path: 'quoteSymbol',
  priced: () => true,
  revived: () => false,
}

const checkSymbolResolves = symbolCheckFor(holdingSymbol)

const checkQuoteSymbolResolves = symbolCheckFor(researchQuoteSymbol)

const recordUnverifiedSymbol = recordUnverifiedFor(holdingSymbol)

const recordUnverifiedQuoteSymbol = recordUnverifiedFor(researchQuoteSymbol)

export type { SymbolResolver }
export {
  checkQuoteSymbolResolves,
  checkSymbolResolves,
  QUOTE_SYMBOL_SHAPE,
  RECENT_PRICE_MAX_AGE_MS,
  recordUnverifiedQuoteSymbol,
  recordUnverifiedSymbol,
  SYMBOL_CHECK_BUDGET_MS,
  SYMBOL_SHAPE_MESSAGE,
  TOO_MANY_SYMBOL_CHECKS_MESSAGE,
  unverifiedMessage,
  validateQuoteSymbol,
  wellFormedSymbol,
}
