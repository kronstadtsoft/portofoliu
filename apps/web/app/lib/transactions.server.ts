import {
  buildFxIndex,
  type CurrencyCode,
  type Held,
  isIncome,
  isTrade,
  pendingSplitOf,
  resolveConversion,
  TRANSACTION_TYPES,
} from '@portfolio/shared'
import type { HoldingDoc } from './cms-docs.server'
import { asNumber, asRecord, asRelationId, asText, docsOf, query } from './cms-json'
import { type CmsReader, readAllPages } from './cms-read.server'
import { dateInputValue, type FormRead } from './ledger-fields'
import { writeDoc } from './ledger-write.server'
import type { Portfolio } from './portfolio.server'
import {
  ENTRIES_SHOWN,
  type TransactionDoc,
  toTransaction,
  transactionTypeOf,
} from './transactions'

const LATEST_FIRST = { depth: '0', sort: '-date,-id' }

const entriesIn = (docs: readonly Record<string, unknown>[]): readonly TransactionDoc[] =>
  docs.flatMap((doc) => {
    const entry = toTransaction(doc)
    return entry === null ? [] : [entry]
  })

/** Every entry the filter lets through, latest first. */
export async function listTransactions(
  cms: CmsReader,
  filter: Record<string, string> = {},
): Promise<readonly TransactionDoc[]> {
  const { docs } = await readAllPages(cms, '/api/transactions', { ...LATEST_FIRST, ...filter })
  return entriesIn(docs)
}

export const incomeFilter = { 'where[type][in]': TRANSACTION_TYPES.filter(isIncome).join(',') }

/** The latest entries and how many there are in all. */
export async function latestTransactions(
  cms: CmsReader,
): Promise<{ readonly entries: readonly TransactionDoc[]; readonly count: number }> {
  const body = await cms.read(
    `/api/transactions?${query({ ...LATEST_FIRST, limit: String(ENTRIES_SHOWN) })}`,
  )
  const entries = entriesIn(docsOf(body))
  return { entries, count: asNumber(asRecord(body)?.['totalDocs']) ?? entries.length }
}

const SAVED_BEFORE =
  'This form was already saved once, with other details. Correct that transaction from the list, ' +
  'or open a new form to record another one.'

const NOT_ON_HOLDING =
  'The transaction is in the list, but its holding has not changed yet. Wait a moment and save ' +
  'again. If this message stays, delete the transaction from the list and record it again.'

const SAME_FIELDS = ['type', 'quantity', 'amount', 'currency', 'notes'] as const

const sameEntry = (doc: Record<string, unknown>, body: Record<string, unknown>): boolean =>
  asRelationId(doc['holding']) === body['holding'] &&
  dateInputValue(asText(doc['date'])) === dateInputValue(asText(body['date'])) &&
  (!isTrade(transactionTypeOf(asText(body['type']))) ||
    doc['changesHolding'] === body['changesHolding']) &&
  SAME_FIELDS.every((field) => (doc[field] ?? null) === (body[field] ?? null))

interface Recorded {
  readonly holding: number | null
  readonly id: number | null
}

/**
 * Whether the trade reached its holding: the CMS stores the entry first and changes the holding
 * right after, so a holding last saved before the entry never took it.
 */
const onHolding = async (cms: CmsReader, entry: Record<string, unknown>): Promise<boolean> => {
  if (entry['changesHolding'] !== true) {
    return true
  }
  const holding = asRecord(
    await cms.read(`/api/holdings/${asRelationId(entry['holding'])}?${query({ depth: '0' })}`),
  )
  return (asText(holding?.['updatedAt']) ?? '') >= (asText(entry['createdAt']) ?? '')
}

/**
 * Saves a new entry once, however often the form is sent. A trade changes its holding, so when the
 * answer to the first try was lost, a second one must find that entry instead of adding another.
 */
export async function recordOnce(
  cms: CmsReader,
  body: Record<string, unknown>,
): Promise<FormRead<Recorded>> {
  const holding = asNumber(body['holding'])
  const saved = await writeDoc(cms, '/api/transactions', 'POST', body)
  if (saved.ok) {
    return { ok: true, value: { holding, id: saved.id } }
  }
  const requestId = body['requestId']
  if (typeof requestId !== 'string') {
    return { ok: false, failure: saved.failure }
  }
  const [earlier] = docsOf(
    await cms.read(
      `/api/transactions?${query({ depth: '0', limit: '1', 'where[requestId][equals]': requestId })}`,
    ),
  )
  if (earlier === undefined) {
    return { ok: false, failure: saved.failure }
  }
  if (!sameEntry(earlier, body)) {
    return { ok: false, failure: { message: SAVED_BEFORE, fields: {} } }
  }
  return (await onHolding(cms, earlier))
    ? { ok: true, value: { holding, id: asNumber(earlier['id']) } }
    : { ok: false, failure: { message: NOT_ON_HOLDING, fields: {} } }
}

type Rates = Pick<Portfolio, 'fxRates'>

/** Finds the factor that turns a currency into `to` at the stored rates, or null without one. */
export function factorsTo(
  { fxRates }: Rates,
  to: CurrencyCode,
): (from: CurrencyCode) => number | null {
  const index = buildFxIndex(fxRates, to)
  return (from) => {
    const conversion = resolveConversion(from, to, index)
    return conversion === undefined ? null : conversion.factor
  }
}

const MIDNIGHT = 'T00:00:00.000Z'

/** The last instant a hand-written value covers. One dated by day alone covers that whole day. */
const coveredUntil = (asOf: string | null): string =>
  (asOf ?? '').replace(MIDNIGHT, 'T23:59:59.999Z')

/** The holding as its return needs it. A closed holding holds nothing, whatever it still records. */
export function heldOf(
  holding: HoldingDoc,
  portfolio: Portfolio,
  entries: readonly TransactionDoc[],
): Held {
  const { breakdown, splits } = portfolio
  const valued = breakdown.holdings.find((entry) => entry.holdingId === holding.id)
  return {
    quantity: holding.closedAt === null ? holding.quantity : 0,
    splitPending: pendingSplitOf(holding, splits) !== undefined,
    outdated:
      holding.valuation === 'manual' &&
      entries.some(
        ({ changesHolding, recordedAt }) =>
          changesHolding &&
          recordedAt !== null &&
          recordedAt > coveredUntil(holding.manualValueAsOf),
      ),
    valueIn: (currency) => {
      if (valued?.nativeCurrency === currency) {
        return valued.nativeValue
      }
      if (valued === undefined || valued.value === null) {
        return null
      }
      const factor = factorsTo(portfolio, currency)(breakdown.baseCurrency)
      return factor === null ? null : valued.value * factor
    },
  }
}
