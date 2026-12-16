import type { PayloadRequest } from 'payload'
import { beforeValidateTraverseFields, ValidationError } from 'payload'
import { Holdings } from '../../src/collections/Holdings'
import { guardLiability } from '../../src/hooks/liability'
import { stampLifecycleChange } from '../../src/hooks/lifecycle'
import { checkSymbolResolves, type SymbolResolver } from '../../src/hooks/symbolCheck'
import { settleValuationMode } from '../../src/hooks/valuationMode'
import { outcome, quoted } from './symbolCheck'

type Row = Record<string, unknown>

type HookArgs = Parameters<typeof settleValuationMode>[0]

type ChangeArgs = Parameters<typeof stampLifecycleChange>[0]

interface Save {
  readonly data: Row
  readonly doc?: Row
  readonly resolve?: SymbolResolver
}

interface Attempted {
  readonly row: Row
  readonly written: number
  readonly refused: string | null
}

const MEMBER = { id: 2, role: 'member', status: 'active' }

const ROOT = { parentIndexPath: '', parentPath: '', parentSchemaPath: '' }

const CHECK_BUDGET_MS = 20

const resolves: SymbolResolver = (symbol) => Promise.resolve(quoted(symbol))

const unknownTo: SymbolResolver = (symbol) => Promise.resolve(outcome(symbol))

const unreached: SymbolResolver = () =>
  Promise.reject(new Error('the symbol check must not reach a source here'))

const request = (): PayloadRequest =>
  ({
    context: {},
    payload: {
      config: { localization: false },
      create: () => Promise.resolve({}),
      logger: { error: () => undefined, warn: () => undefined },
    },
    user: MEMBER,
  }) as unknown as PayloadRequest

const stored = (over: Row = {}): Row => ({
  id: 12,
  owner: MEMBER.id,
  account: 3,
  name: 'The flat in Brașov',
  kind: 'real-estate',
  valuation: 'manual',
  symbol: null,
  unitMultiplier: 1,
  quantity: 1,
  costBasis: { amount: 120_000, currency: 'EUR', asOf: null },
  manualValue: { amount: 140_000, currency: 'EUR', asOf: '2026-01-01T00:00:00.000Z' },
  closedAt: null,
  notes: 'Bought in 2019.',
  ...over,
})

const priceFed = (over: Row = {}): Row =>
  stored({
    name: 'Vodafone Group',
    kind: 'stock',
    valuation: 'price-feed',
    symbol: 'VOD.L',
    quantity: 250,
    manualValue: { amount: null, currency: null, asOf: null },
    ...over,
  })

const owed = (over: Row = {}): Row =>
  stored({
    name: 'Mortgage on the flat',
    kind: 'liability',
    account: null,
    costBasis: { amount: null, currency: null, asOf: null },
    manualValue: { amount: 60_000, currency: 'EUR', asOf: '2026-01-01T00:00:00.000Z' },
    ...over,
  })

const traversed = async (data: Row, doc: Row | undefined, req: PayloadRequest): Promise<Row> => {
  await beforeValidateTraverseFields({
    ...ROOT,
    collection: null,
    context: {},
    data,
    doc: doc ?? {},
    fields: Holdings.fields,
    global: null,
    id: 12,
    operation: doc === undefined ? 'create' : 'update',
    overrideAccess: false,
    req,
    siblingData: data,
    siblingDoc: doc ?? {},
  })

  return data
}

const said = (error: unknown): string =>
  error instanceof ValidationError
    ? error.data.errors.map((entry) => entry.message).join(' | ')
    : String(error)

const attempt = async ({ data, doc, resolve = unreached }: Save): Promise<Attempted> => {
  const req = request()
  const original = doc === undefined ? undefined : structuredClone(doc)
  const operation = doc === undefined ? 'create' : 'update'
  const args = (given: Row): HookArgs =>
    ({
      collection: Holdings,
      context: {},
      data: given,
      operation,
      originalDoc: original,
      req,
    }) as unknown as HookArgs

  try {
    const merged = await traversed(structuredClone(data), original, req)
    const guarded = (guardLiability(args(merged)) ?? merged) as Row
    const settled = (settleValuationMode(args(guarded)) ?? guarded) as Row
    const checked = ((await checkSymbolResolves(resolve, CHECK_BUDGET_MS)(args(settled))) ??
      settled) as Row
    const stamped = (stampLifecycleChange(args(checked) as unknown as ChangeArgs) ?? checked) as Row

    return { row: stamped, written: 1, refused: null }
  } catch (error) {
    return { row: {}, written: 0, refused: said(error) }
  }
}

export type { Attempted, Row, Save }
export { attempt, owed, priceFed, request, resolves, stored, traversed, unknownTo }
