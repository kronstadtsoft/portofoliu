import { calendarDay } from './closeDate'
import { buildFxIndex, type NetWorthFxRate, resolveConversion } from './conversion'
import { toCurrencyCode } from './currencies'
import { asFiniteNumber, asNonEmptyString, asRecord } from './json'
import type { StockSplit } from './market'
import type { HoldingValuation } from './networth'
import { pendingSplitOf, type SplitCandidate } from './splits'
import { type Held, TRANSACTION_TYPES, type Transaction } from './transactions'
import type { CurrencyCode } from './types'

const DAY_LENGTH = 10

const MIDNIGHT = 'T00:00:00.000Z'

const DAY_END = 'T23:59:59.999Z'

/** A transaction as the ledger stores it. */
export interface LedgerTransaction extends Transaction {
  readonly holdingId: number
  readonly changesHolding: boolean
  readonly notes: string | null
  /** The instant it was recorded, which can be long after the day it happened. */
  readonly recordedAt: string | null
  /** The version an editor opens; a save over a newer one is refused. */
  readonly updatedAt: string | null
}

const relationOf = (value: unknown): number | undefined =>
  asFiniteNumber(value) ?? asFiniteNumber(asRecord(value)?.['id'])

/** A stored row as a transaction, or null when it lacks what every transaction has. */
export const ledgerTransactionOf = (record: Record<string, unknown>): LedgerTransaction | null => {
  const id = asFiniteNumber(record['id'])
  const holdingId = relationOf(record['holding'])
  const amount = asFiniteNumber(record['amount'])
  const currency = toCurrencyCode(String(record['currency']))
  const type = TRANSACTION_TYPES.find((known) => known === record['type'])
  const day = calendarDay(record['date'])
  if (
    id === undefined ||
    holdingId === undefined ||
    amount === undefined ||
    currency === undefined ||
    type === undefined ||
    day === null
  ) {
    return null
  }
  return {
    id,
    holdingId,
    type,
    day: new Date(day).toISOString().slice(0, DAY_LENGTH),
    quantity: asFiniteNumber(record['quantity']) ?? null,
    amount,
    currency,
    changesHolding: record['changesHolding'] === true,
    notes: asNonEmptyString(record['notes']) ?? null,
    recordedAt: asNonEmptyString(record['createdAt']) ?? null,
    updatedAt: asNonEmptyString(record['updatedAt']) ?? null,
  }
}

/**
 * Whether the trade reached its holding. The entry is stored first and the holding changed right
 * after, so a holding last saved before the entry never took it.
 */
export const reachedHolding = (
  { changesHolding, recordedAt }: Pick<LedgerTransaction, 'changesHolding' | 'recordedAt'>,
  holdingUpdatedAt: string | null,
): boolean => !changesHolding || (holdingUpdatedAt ?? '') >= (recordedAt ?? '')

/** Finds the factor that turns a currency into `to` at the stored rates, or null without one. */
export const factorsTo = (
  fxRates: readonly NetWorthFxRate[],
  to: CurrencyCode,
): ((from: CurrencyCode) => number | null) => {
  const index = buildFxIndex(fxRates, to)
  return (from) => {
    const conversion = resolveConversion(from, to, index)
    return conversion === undefined ? null : conversion.factor
  }
}

/** The last instant a hand-written value covers. One dated by day alone covers that whole day. */
const coveredUntil = (asOf: string | null): string => (asOf ?? '').replace(MIDNIGHT, DAY_END)

export interface HeldHolding extends SplitCandidate {
  readonly id: number
  readonly quantity: number
  readonly manualValueAsOf: string | null
}

export interface HeldMarket {
  readonly baseCurrency: CurrencyCode
  readonly valuations: readonly HoldingValuation[]
  readonly fxRates: readonly NetWorthFxRate[]
  readonly splits: ReadonlyMap<string, StockSplit>
}

/** The holding as its return needs it. A closed holding holds nothing, whatever it still records. */
export const heldOf = (
  holding: HeldHolding,
  { baseCurrency, valuations, fxRates, splits }: HeldMarket,
  entries: readonly LedgerTransaction[],
): Held => {
  const valued = valuations.find(({ holdingId }) => holdingId === holding.id)
  const covered = coveredUntil(holding.manualValueAsOf)
  return {
    quantity: holding.closedAt === null ? holding.quantity : 0,
    splitPending: pendingSplitOf(holding, splits) !== undefined,
    outdated:
      holding.valuation === 'manual' &&
      entries.some(
        ({ changesHolding, recordedAt }) =>
          changesHolding && recordedAt !== null && recordedAt > covered,
      ),
    valueIn: (currency) => {
      if (valued?.nativeCurrency === currency) {
        return valued.nativeValue
      }
      if (valued === undefined || valued.value === null) {
        return null
      }
      const factor = factorsTo(fxRates, currency)(baseCurrency)
      return factor === null ? null : valued.value * factor
    },
  }
}
