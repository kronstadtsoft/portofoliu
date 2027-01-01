import {
  asFiniteNumber,
  asRecord,
  type CurrencyCode,
  calendarDay,
  factorOnDay,
  isIncome,
  isLiabilityKind,
  isTrade,
  MS_PER_DAY,
  type Paid,
  type Position,
  parseMarket,
  pendingSplitOf,
  positionAfter,
  rateSeriesFor,
  splitDecisionsOf,
  TRANSACTION_TYPES,
  type TradeProblem,
  toCurrencyCode,
} from '@portfolio/shared'
import {
  APIError,
  type CollectionAfterChangeHook,
  type CollectionBeforeValidateHook,
  type PayloadRequest,
  ValidationError,
} from 'payload'
import { CONFLICT } from '../auth/mintKey'
import { effectiveOwnerId, findOwnRows, ownerIdOf } from '../fields/owner'
import type { Holding, Transaction } from '../payload-types'
import type { FieldRefusal } from './refusal'
import { claimVersion } from './staleWrite'

const NOT_A_DAY = 'That day is not on the calendar. Pick the day it happened.'

const DAY_AHEAD = 'That day has not come yet. Record it once it has happened.'

const NO_QUANTITY = 'Enter how many units were bought or sold.'

const NO_AMOUNT = 'Enter the amount, greater than zero.'

const BELOW_ZERO = 'The amount cannot be below zero.'

const NO_HOLDING = 'No holding with that id exists in this ledger.'

const ON_A_DEBT = 'A debt has no transactions. Change its balance on the holding instead.'

const CLOSED =
  'This holding is closed, so a trade cannot change it. Reopen it first, or record the trade as ' +
  'one the holding already includes.'

const TOO_MANY =
  'That is more units than the holding has. Correct the quantity, or record the sale as one the ' +
  'holding already includes.'

const SPLIT_PENDING =
  'The symbol of this holding has split. Answer the split on the Holdings page first, so that ' +
  'the quantity counts new units. Then record the trade.'

const CHANGED_MEANWHILE =
  'Not saved: the holding changed while the trade was being recorded. Record it again.'

const otherCurrency = (currency: string | undefined): string =>
  `The cost of this holding is in ${currency}, and no exchange rate is stored for that day. ` +
  `Enter the amount in ${currency}, or record the ` +
  'purchase as one the holding already includes.'

const TRADE_PLAN = 'tradePlan'

const ISO_DAY_LENGTH = '2026-12-24'.length

interface TradePlan {
  readonly holding: number
  readonly updatedAt: string
  readonly change: Partial<Pick<Holding, 'closedAt' | 'costBasis' | 'quantity'>>
}

const refuse = (req: PayloadRequest, errors: readonly FieldRefusal[]): never => {
  throw new ValidationError({ collection: 'transactions', errors: [...errors], req })
}

/** The day at midnight UTC, or why it cannot be saved. Tomorrow in UTC has begun somewhere. */
const settledDay = (
  value: unknown,
): { readonly at: string } | { readonly problem: Omit<FieldRefusal, 'path'> } => {
  const day = calendarDay(value)
  if (day === null) {
    return { problem: { code: 'not-a-day', message: NOT_A_DAY } }
  }
  return day > Date.now() + MS_PER_DAY
    ? { problem: { code: 'day-ahead', message: DAY_AHEAD } }
    : { at: new Date(day).toISOString() }
}

const amountProblem = (amount: number | undefined, trade: boolean): string | null => {
  if (amount === undefined || !(trade || amount > 0)) {
    return NO_AMOUNT
  }
  return amount < 0 ? BELOW_ZERO : null
}

/** Checks the entry as it will stand, and drops what its type has no use for. */
const settleTransaction: CollectionBeforeValidateHook<Transaction> = ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  const row = { ...originalDoc, ...data }
  const type = TRANSACTION_TYPES.find((known) => known === row.type)
  if (type === undefined) {
    return data
  }
  const trade = isTrade(type)
  const quantity = asFiniteNumber(row.quantity)
  const amount = amountProblem(asFiniteNumber(row.amount), trade)
  const income = isIncome(type)
  const day = settledDay(row.date)
  const problems: FieldRefusal[] = [
    ...('problem' in day ? [{ path: 'date', ...day.problem }] : []),
    ...(trade && !(quantity !== undefined && quantity > 0)
      ? [{ path: 'quantity', message: NO_QUANTITY }]
      : []),
    ...(amount === null ? [] : [{ path: 'amount', message: amount }]),
    ...(income && (asFiniteNumber(row.taxWithheld) ?? 0) < 0
      ? [{ path: 'taxWithheld', message: BELOW_ZERO }]
      : []),
  ]
  if ('problem' in day || problems.length > 0) {
    return refuse(req, problems)
  }
  return {
    ...data,
    date: day.at,
    ...(trade ? {} : { quantity: null }),
    ...(income ? {} : { taxWithheld: null }),
    ...(operation === 'create' && !trade ? { changesHolding: false } : {}),
  }
}

const positionOf = (row: Record<string, unknown>): Position => {
  const cost = asRecord(row['costBasis'])
  const amount = asFiniteNumber(cost?.['amount'])
  const currency = toCurrencyCode(String(cost?.['currency'] ?? ''))
  return {
    quantity: asFiniteNumber(row['quantity']) ?? 0,
    cost: amount === undefined || currency === undefined ? null : { amount, currency },
  }
}

const problemOf = (problem: TradeProblem, { cost }: Position): FieldRefusal =>
  problem === 'too-many'
    ? { code: 'trade-too-many', path: 'quantity', message: TOO_MANY }
    : {
        code: 'trade-currency',
        about: cost?.currency,
        path: 'currency',
        message: otherCurrency(cost?.currency),
      }

/** Whether the quantity still counts the units from before a split the member has not answered. */
const splitPending = async (
  req: PayloadRequest,
  row: Record<string, unknown>,
): Promise<boolean> => {
  const symbol = typeof row['symbol'] === 'string' ? row['symbol'] : null
  if (symbol === null || row['valuation'] !== 'price-feed') {
    return false
  }
  const { docs } = await req.payload.find({
    collection: 'prices',
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
    select: { splitAt: true, splitRatio: true, symbol: true },
    sort: '-fetchedAt',
    where: { symbol: { equals: symbol } },
  })
  const { splits } = parseMarket({ prices: docs.map((price) => ({ ...price })), fxRates: [] })
  const candidate = {
    symbol,
    valuation: 'price-feed',
    closedAt: null,
    lifecycle: String(row['lifecycle']),
    createdAt: typeof row['createdAt'] === 'string' ? row['createdAt'] : null,
    splitDecisions: splitDecisionsOf(row['splitDecisions']),
  }
  return pendingSplitOf(candidate, splits) !== undefined
}

/** What was paid in another currency, at the rate of its day. Null when none is stored. */
const paidAs = async (
  req: PayloadRequest,
  { amount, currency }: Paid,
  into: CurrencyCode,
  day: string,
): Promise<Paid | null> => {
  const { docs } = await req.payload.find({
    collection: 'market-history',
    depth: 0,
    overrideAccess: true,
    pagination: false,
    req,
    where: { series: { in: [...rateSeriesFor([currency, into])] } },
  })
  const factor = factorOnDay(docs)(currency, into, day.slice(0, ISO_DAY_LENGTH))
  return factor === null ? null : { amount: amount * factor, currency: into }
}

/** The holding's own fields after the trade. Selling the last unit closes it on that day. */
const changeFrom = (after: Position, day: string): TradePlan['change'] => ({
  quantity: after.quantity,
  ...(after.cost === null ? {} : { costBasis: { ...after.cost, asOf: day } }),
  ...(after.quantity === 0 ? { closedAt: day } : {}),
})

/**
 * Works out what a new trade does to its holding while it can still be refused. The change itself
 * is made after the entry is stored, by `applyTrade`.
 */
const planTrade: CollectionBeforeValidateHook<Transaction> = async ({ data, operation, req }) => {
  if (operation !== 'create' || data === undefined) {
    return data
  }
  const owner = effectiveOwnerId({ data, req })
  const holding = ownerIdOf(data.holding)
  const [row] =
    owner === null || holding === null
      ? []
      : await findOwnRows(
          req,
          'holdings',
          { and: [{ owner: { equals: owner } }, { id: { equals: holding } }] },
          {
            closedAt: true,
            costBasis: true,
            createdAt: true,
            kind: true,
            lifecycle: true,
            quantity: true,
            splitDecisions: true,
            symbol: true,
            updatedAt: true,
            valuation: true,
          },
        )
  if (row === undefined || holding === null) {
    return refuse(req, [{ path: 'holding', message: NO_HOLDING }])
  }
  if (isLiabilityKind(row['kind'] as Holding['kind'])) {
    return refuse(req, [{ code: 'trade-debt', path: 'holding', message: ON_A_DEBT }])
  }
  const { type, quantity, amount, currency, date } = data
  if (type === undefined || !isTrade(type) || data.changesHolding === false) {
    return data
  }
  if (row['closedAt'] !== null && row['closedAt'] !== undefined) {
    return refuse(req, [{ code: 'trade-closed', path: 'changesHolding', message: CLOSED }])
  }
  if (await splitPending(req, row)) {
    return refuse(req, [{ code: 'trade-split', path: 'changesHolding', message: SPLIT_PENDING }])
  }
  const paidIn: CurrencyCode | undefined = toCurrencyCode(String(currency ?? ''))
  if (paidIn === undefined) {
    return data
  }
  const before = positionOf(row)
  const trade = { type, quantity: quantity ?? 0, amount: amount ?? 0, currency: paidIn }
  const asPaid = positionAfter(before, trade)
  // The holding keeps one cost in one currency. The entry keeps what was paid.
  const converted =
    asPaid === 'currency' && before.cost !== null
      ? await paidAs(req, trade, before.cost.currency, String(date))
      : null
  const after = converted === null ? asPaid : positionAfter(before, { ...trade, ...converted })
  if (typeof after === 'string') {
    return refuse(req, [problemOf(after, before)])
  }
  const plan: TradePlan = {
    holding,
    updatedAt: String(row['updatedAt']),
    change: changeFrom(after, String(date)),
  }
  req.context[TRADE_PLAN] = plan
  return { ...data, changesHolding: true }
}

const isStale = (error: unknown): boolean => error instanceof APIError && error.status === CONFLICT

/** Whether the holding took the change although its answer was an error, such as a lost one. */
const tookChange = async (
  req: PayloadRequest,
  { holding, change }: TradePlan,
): Promise<boolean> => {
  const saved = await req.payload.findByID({
    collection: 'holdings',
    depth: 0,
    disableErrors: true,
    id: holding,
    overrideAccess: true,
    req,
    select: { costBasis: true, quantity: true },
  })
  return (
    saved !== null &&
    saved.quantity === change.quantity &&
    (change.costBasis === undefined || saved.costBasis?.amount === change.costBasis?.amount)
  )
}

/**
 * Changes the holding once the entry is stored, and takes the entry back when that fails: D1 has
 * no transaction across the two writes. The entry goes first because its request id makes a
 * repeated save fail before the holding could change twice.
 */
const applyTrade: CollectionAfterChangeHook<Transaction> = async ({ doc, operation, req }) => {
  const plan = req.context[TRADE_PLAN] as TradePlan | undefined
  if (operation !== 'create' || plan === undefined) {
    return doc
  }
  delete req.context[TRADE_PLAN]
  try {
    claimVersion(req, 'holdings', plan.holding, plan.updatedAt)
    await req.payload.update({
      collection: 'holdings',
      data: plan.change,
      depth: 0,
      id: plan.holding,
      overrideAccess: false,
      req,
    })
  } catch (error) {
    if (!isStale(error) && (await tookChange(req, plan).catch(() => false))) {
      return doc
    }
    try {
      await req.payload.delete({
        collection: 'transactions',
        depth: 0,
        id: doc.id,
        overrideAccess: true,
        req,
      })
    } catch (left) {
      req.payload.logger.error({
        msg: 'a trade that did not change its holding could not be taken back',
        err: left,
        transaction: doc.id,
      })
    }
    throw isStale(error)
      ? new APIError(CHANGED_MEANWHILE, CONFLICT, { code: 'trade-meanwhile' }, true)
      : error
  }
  return doc
}

export { applyTrade, planTrade, settleTransaction }
