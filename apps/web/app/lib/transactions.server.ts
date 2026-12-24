import {
  heldOf,
  type IndexReturn,
  indexReturns,
  isIncome,
  isTrade,
  type LedgerTransaction,
  ledgerTransactionOf,
  marketHistoryPath,
  type Performance,
  performanceOf,
  reachedHolding,
  TRANSACTION_TYPES,
} from '@portfolio/shared'
import { asNumber, asRecord, asRelationId, asText, docsOf, query } from './cms-json'
import { type CmsReader, readAllPages } from './cms-read.server'
import { dateInputValue, type FormRead, todayIso } from './ledger-fields'
import { writeDoc } from './ledger-write.server'
import { computePortfolio } from './portfolio.server'
import { ENTRIES_SHOWN, entryCurrencyOf, transactionTypeOf } from './transactions'

const LATEST_FIRST = { depth: '0', sort: '-date,-id' }

const entriesIn = (docs: readonly Record<string, unknown>[]): readonly LedgerTransaction[] =>
  docs.flatMap((doc) => {
    const entry = ledgerTransactionOf(doc)
    return entry === null ? [] : [entry]
  })

/** Every entry the filter lets through, latest first. */
export async function listTransactions(
  cms: CmsReader,
  filter: Record<string, string> = {},
): Promise<readonly LedgerTransaction[]> {
  const { docs } = await readAllPages(cms, '/api/transactions', { ...LATEST_FIRST, ...filter })
  return entriesIn(docs)
}

/** The same money in each index. The page stands without it, so a failed read shows none. */
async function readIndexReturns(
  cms: CmsReader,
  entries: readonly LedgerTransaction[],
  performance: Performance,
): Promise<readonly IndexReturn[]> {
  const path = marketHistoryPath(performance.currency)
  const rows = await cms.read(path).then(docsOf, () => [])
  return indexReturns(rows, entries, performance)
}

/** A holding with its transactions and what they say it earned, or null when it is not there. */
export async function readHoldingTransactions(cms: CmsReader, id: string) {
  const [portfolio, entries] = await Promise.all([
    computePortfolio(cms),
    listTransactions(cms, { 'where[holding][equals]': id }),
  ])
  const holding = portfolio.holdings.find((row) => String(row.id) === id)
  if (holding === undefined) {
    return null
  }
  const { breakdown, timeZone } = portfolio
  const today = todayIso(timeZone)
  const quoted = breakdown.holdings.find(({ holdingId }) => holdingId === holding.id)
  const read = performanceOf(entries, heldOf(holding, portfolio, entries), today)
  return {
    holding,
    entries,
    baseCurrency: breakdown.baseCurrency,
    currency: entryCurrencyOf(holding, quoted?.nativeCurrency ?? null) ?? breakdown.baseCurrency,
    today,
    read,
    indexes: read.ok ? await readIndexReturns(cms, entries, read.performance) : [],
  }
}

export const incomeFilter = { 'where[type][in]': TRANSACTION_TYPES.filter(isIncome).join(',') }

/** The latest entries and how many there are in all. */
export async function latestTransactions(
  cms: CmsReader,
): Promise<{ readonly entries: readonly LedgerTransaction[]; readonly count: number }> {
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

const onHolding = async (cms: CmsReader, entry: Record<string, unknown>): Promise<boolean> => {
  const recorded = ledgerTransactionOf(entry)
  if (recorded === null || !recorded.changesHolding) {
    return true
  }
  const holding = await cms.read(`/api/holdings/${recorded.holdingId}?${query({ depth: '0' })}`)
  return reachedHolding(recorded, asText(asRecord(holding)?.['updatedAt']))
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
    return { ok: false, failure: { code: 'saved-before', message: SAVED_BEFORE, fields: {} } }
  }
  return (await onHolding(cms, earlier))
    ? { ok: true, value: { holding, id: asNumber(earlier['id']) } }
    : { ok: false, failure: { code: 'trade-waiting', message: NOT_ON_HOLDING, fields: {} } }
}
