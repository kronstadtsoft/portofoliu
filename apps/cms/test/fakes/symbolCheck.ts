import type { ChainOutcome, SourceAttempt } from '@portfolio/shared/quotes'
import type { PayloadRequest } from 'payload'
import { ValidationError } from 'payload'
import { checkSymbolResolves, type SymbolResolver } from '../../src/hooks/symbolCheck'

type Hook = ReturnType<typeof checkSymbolResolves>

type HookArgs = Parameters<Hook>[0]

type Save = Record<string, unknown>

interface Recorded {
  readonly collection: string
  readonly data: Record<string, unknown>
}

interface Harness {
  readonly req: PayloadRequest
  readonly logged: Recorded[]
  readonly warnings: unknown[]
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

const harness = (over: { readonly failCreate?: boolean } = {}): Harness => {
  const logged: Recorded[] = []
  const warnings: unknown[] = []
  const req = {
    payload: {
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
    },
    context: {},
  } as unknown as PayloadRequest

  return { req, logged, warnings }
}

const run = async (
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

export type { Harness, Save }
export { attempt, failing, feed, harness, never, outcome, quoted, refusal, run, stalls }
