import type { ChainOutcome, SourceAttempt } from '@portfolio/shared/quotes'
import type { PayloadRequest } from 'payload'
import { ValidationError } from 'payload'
import {
  checkQuoteSymbolResolves,
  checkSymbolResolves,
  recordUnverifiedQuoteSymbol,
  recordUnverifiedSymbol,
  type SymbolResolver,
} from '../../src/hooks/symbolCheck'

type Hook = ReturnType<typeof checkSymbolResolves>

type HookArgs = Parameters<Hook>[0]

type AfterChangeArgs = Parameters<typeof recordUnverifiedSymbol>[0]

type Save = Record<string, unknown>

interface Recorded {
  readonly collection: string
  readonly data: Record<string, unknown>
}

interface StoredPriceRow {
  readonly symbol: string
  readonly price: number
  readonly checkedAt: string
}

interface HarnessOptions {
  readonly failCreate?: boolean
  readonly failFind?: boolean
  readonly prices?: readonly StoredPriceRow[]
  readonly user?: unknown
}

interface Harness {
  readonly req: PayloadRequest
  readonly logged: Recorded[]
  readonly warnings: unknown[]
  readonly findCalls: Record<string, unknown>[]
}

const TEST_BUDGET_MS = 20

const attempt = (over: Partial<SourceAttempt> = {}): SourceAttempt => ({
  source: 'yahoo',
  ok: false,
  message: 'no-price: No data found, symbol may be delisted',
  kind: 'no-price',
  status: null,
  ...over,
})

const outcome = (symbol: string, over: Partial<ChainOutcome> = {}): ChainOutcome => ({
  symbol,
  quote: null,
  source: null,
  attempts: [attempt()],
  ...over,
})

const quoted = (symbol: string): ChainOutcome => ({
  symbol,
  quote: { symbol, price: 100, currency: 'USD', at: '2026-08-01T00:00:00.000Z' },
  source: 'yahoo',
  attempts: [attempt({ ok: true, message: 'quoted', kind: null })],
})

const harness = (over: HarnessOptions = {}): Harness => {
  const logged: Recorded[] = []
  const warnings: unknown[] = []
  const findCalls: Record<string, unknown>[] = []
  const payload: Record<string, unknown> = {
    create: (args: Recorded) => {
      if (over.failCreate === true) {
        return Promise.reject(new Error('the CMS answered 500'))
      }

      logged.push(args)

      return Promise.resolve({})
    },
    logger: {
      warn: (detail: unknown) => {
        warnings.push(detail)
      },
    },
  }

  if (over.prices !== undefined || over.failFind === true) {
    payload['find'] = (args: Record<string, unknown>) => {
      findCalls.push(args)
      if (over.failFind === true) {
        return Promise.reject(new Error('D1 read failed'))
      }
      const where = args['where'] as { symbol?: { equals?: unknown } } | undefined
      const wanted = where?.symbol?.equals
      const docs = (over.prices ?? [])
        .filter((row) => wanted === undefined || row.symbol === wanted)
        .sort((left, right) => right.checkedAt.localeCompare(left.checkedAt))
      return Promise.resolve({ docs: docs.slice(0, Number(args['limit'] ?? docs.length)) })
    }
  }

  const req = {
    payload,
    context: {},
    ...(over.user === undefined ? {} : { user: over.user }),
  } as unknown as PayloadRequest

  return { req, logged, warnings, findCalls }
}

const validateOnly = async (
  resolve: SymbolResolver,
  args: Save,
  hooks: Harness = harness(),
  budgetMs: number = TEST_BUDGET_MS,
): Promise<{ readonly harness: Harness; readonly result: unknown }> => {
  const result = await checkSymbolResolves(
    resolve,
    budgetMs,
  )({
    req: hooks.req,
    operation: 'create',
    ...args,
  } as unknown as HookArgs)

  return { harness: hooks, result }
}

const run = async (
  resolve: SymbolResolver,
  args: Save,
  hooks: Harness = harness(),
  budgetMs: number = TEST_BUDGET_MS,
): Promise<{ readonly harness: Harness; readonly result: unknown }> => {
  const { result } = await validateOnly(resolve, args, hooks, budgetMs)
  const doc = {
    ...(args['originalDoc'] as Record<string, unknown> | undefined),
    ...(result as Record<string, unknown> | undefined),
  }

  await recordUnverifiedSymbol({
    doc,
    req: hooks.req,
  } as unknown as AfterChangeArgs)

  return { harness: hooks, result }
}

const runResearch = async (
  resolve: SymbolResolver,
  args: Save,
  hooks: Harness = harness(),
  budgetMs: number = TEST_BUDGET_MS,
): Promise<{ readonly harness: Harness; readonly result: unknown }> => {
  const result = await checkQuoteSymbolResolves(
    resolve,
    budgetMs,
  )({
    req: hooks.req,
    operation: 'create',
    ...args,
  } as unknown as HookArgs)
  const doc = {
    ...(args['originalDoc'] as Record<string, unknown> | undefined),
    ...(result as Record<string, unknown> | undefined),
  }

  await recordUnverifiedQuoteSymbol({
    doc,
    req: hooks.req,
  } as unknown as AfterChangeArgs)

  return { harness: hooks, result }
}

const messageOf = (error: unknown): string => {
  if (!(error instanceof ValidationError)) {
    return String(error)
  }

  return error.data.errors.map((entry) => entry.message).join(' | ')
}

const refusal = async (
  resolve: SymbolResolver,
  args: Save,
  hooks: Harness = harness(),
): Promise<string> => {
  try {
    await run(resolve, args, hooks)
  } catch (error) {
    return messageOf(error)
  }

  return 'the write was accepted'
}

const feed = (symbol: string): Save => ({ data: { valuation: 'price-feed', symbol } })

const failing =
  (over: Partial<SourceAttempt>): SymbolResolver =>
  (symbol) =>
    Promise.resolve(outcome(symbol, { attempts: [attempt(over)] }))

const stalls = (): Promise<ChainOutcome> => new Promise<ChainOutcome>(() => undefined)

const never = (): Promise<ChainOutcome> =>
  Promise.reject(new Error('the symbol check must not reach a source here'))

export type { Harness, HarnessOptions, Save, StoredPriceRow }
export {
  attempt,
  failing,
  feed,
  harness,
  messageOf,
  never,
  outcome,
  quoted,
  refusal,
  run,
  runResearch,
  stalls,
  validateOnly,
}
