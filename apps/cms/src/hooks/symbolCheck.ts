import {
  type ChainOutcome,
  resolveQuote,
  type SymbolVerdict,
  unknownSymbolMessage,
  unreachableSymbolMessage,
  verdictFor,
} from '@portfolio/shared/quotes'
import type { CollectionBeforeValidateHook, PayloadRequest } from 'payload'
import { ValidationError } from 'payload'
import type { Holding } from '../payload-types'

type SymbolResolver = (symbol: string) => Promise<ChainOutcome>

interface CheckedSymbol {
  readonly verdict: SymbolVerdict
  readonly outcome: ChainOutcome
}

const SYMBOL_CHECK_BUDGET_MS = 4000

const CHECKED_SYMBOLS = 'checkedSymbols'

const trimmedSymbol = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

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

  return Promise.race([resolve(symbol), expired])
}

const checkedSoFar = (req: PayloadRequest): Map<string, Promise<CheckedSymbol>> => {
  const context = req.context as Record<string, unknown> | undefined

  if (context === undefined) {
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

const noteUnverified = async (
  req: PayloadRequest,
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
        message: unreachableSymbolMessage(symbol, outcome),
        at: new Date().toISOString(),
      },
    })
  } catch (error) {
    req.payload.logger.warn({ err: error, symbol }, 'could not record an unverified symbol')
  }
}

const checkSymbolOnce = async (
  req: PayloadRequest,
  symbol: string,
  resolve: SymbolResolver,
  budgetMs: number,
): Promise<CheckedSymbol> => {
  const outcome = await withinBudget(symbol, resolve, budgetMs)
  const checked: CheckedSymbol = { verdict: verdictFor(outcome), outcome }

  if (checked.verdict === 'unreachable') {
    await noteUnverified(req, symbol, outcome)
  }

  return checked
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
  readonly collection: 'holdings' | 'research'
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

const symbolCheckFor =
  (field: SymbolField) =>
  (
    resolve: SymbolResolver = resolveQuote,
    budgetMs: number = SYMBOL_CHECK_BUDGET_MS,
  ): CollectionBeforeValidateHook =>
  async ({ data, originalDoc, req }) => {
    const original = originalDoc as Record<string, unknown> | undefined
    const merged: Record<string, unknown> = { ...original, ...data }
    const symbol = trimmedSymbol(merged[field.path])

    if (!field.priced(merged) || symbol === '' || !needsCheck(field, merged, original)) {
      return data
    }

    if (!wellFormedSymbol(symbol)) {
      refuseSymbol(field, req, SYMBOL_SHAPE_MESSAGE)
    }

    const { outcome, verdict } = await checkSymbol(req, symbol, resolve, budgetMs)

    if (verdict === 'unknown') {
      refuseSymbol(field, req, unknownSymbolMessage(symbol, outcome))
    }

    return data
  }

const holdingSymbol: SymbolField = {
  collection: 'holdings',
  path: 'symbol',
  priced: (merged) =>
    (merged as Partial<Holding>).valuation === 'price-feed' &&
    (merged as Partial<Holding>).lifecycle !== 'delisted',
  revived: (merged, original) =>
    (original as Partial<Holding>).lifecycle === 'delisted' &&
    (merged as Partial<Holding>).lifecycle !== 'delisted',
}

const researchQuoteSymbol: SymbolField = {
  collection: 'research',
  path: 'quoteSymbol',
  priced: () => true,
  revived: () => false,
}

const checkSymbolResolves = symbolCheckFor(holdingSymbol)

const checkQuoteSymbolResolves = symbolCheckFor(researchQuoteSymbol)

export type { SymbolResolver }
export {
  checkQuoteSymbolResolves,
  checkSymbolResolves,
  QUOTE_SYMBOL_SHAPE,
  SYMBOL_CHECK_BUDGET_MS,
  SYMBOL_SHAPE_MESSAGE,
  validateQuoteSymbol,
  wellFormedSymbol,
}
