import {
  asArray,
  heldOf,
  isIncome,
  isTrade,
  type LedgerTransaction,
  ledgerTransactionOf,
  MAX_ENTRIES_PER_CALL,
  performanceOf,
  reachedHolding,
  readIndexReturns,
  readPortfolioReturn,
  type StockSplit,
  TRANSACTION_TYPES,
  unrecordedDividends,
} from '@portfolio/shared'
import { asNumber, asRecord, asRelationId, asText, docsOf, query } from './cms-json'
import { type CmsReader, readAllPages } from './cms-read.server'
import { dateInputValue, dayToIso, type FormRead, todayIso } from './ledger-fields'
import { writeDoc } from './ledger-write.server'
import { readFailure } from './payload-errors'
import { computePortfolio } from './portfolio.server'
import { distinctNames, ENTRIES_SHOWN, entryCurrencyOf, transactionTypeOf } from './transactions'
import type { NewEntry } from './transactions-import'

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

/**
 * The splits its recorded units went through. A trade on the day of a split counts new shares
 * already, and a holding that was sold had none left for a later one.
 */
function splitsWhileHeld(
  splits: readonly StockSplit[],
  entries: readonly LedgerTransaction[],
  closedAt: string | null,
): readonly StockSplit[] {
  const [last, first] = [entries.at(0), entries.at(-1)]
  return splits.filter(({ at }) => {
    const day = at.slice(0, 10)
    return (
      first !== undefined &&
      last !== undefined &&
      first.day < day &&
      (closedAt === null || day <= last.day)
    )
  })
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
  const held = heldOf(holding, portfolio, entries)
  const read = performanceOf(entries, held, today)
  return {
    holding,
    entries,
    dividends: unrecordedDividends([holding], entries, portfolio, today),
    baseCurrency: breakdown.baseCurrency,
    currency: entryCurrencyOf(holding, quoted?.nativeCurrency ?? null) ?? breakdown.baseCurrency,
    today,
    timeZone,
    read,
    splits: held.splitPending ? [] : splitsWhileHeld(held.splits, entries, holding.closedAt),
    indexes: read.ok
      ? await readIndexReturns((path) => cms.read(path), entries, read.performance)
      : [],
  }
}

/** What all the holdings earned together, closed ones included. */
export async function readWholeReturn(cms: CmsReader) {
  const [portfolio, entries] = await Promise.all([computePortfolio(cms), listTransactions(cms)])
  const names = distinctNames(portfolio.holdings, portfolio.accounts)
  return await readPortfolioReturn(
    (path) => cms.read(path),
    portfolio.holdings.map((row) => ({ ...row, name: names.get(row.id) ?? row.name })),
    entries,
    portfolio,
    todayIso(portfolio.timeZone),
  )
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

/** Under the time a browser waits. What is left over is offered again on the page. */
const SAVES_MS = 25_000

/** Why a row was not saved. `code` is missing when the ledger said it in words of its own. */
export interface RowFailure {
  readonly code?: string
  readonly message: string
}

const NOT_SAVED: RowFailure = {
  code: 'row-not-saved',
  message: 'This row could not be saved. Save again to try once more.',
}

const OUT_OF_TIME: RowFailure = {
  code: 'row-out-of-time',
  message: 'Not saved yet: the ledger did not get to it. Save again to finish.',
}

/**
 * Records the rows of a list as trades their holdings already include, in the order given.
 * `importId` names the page they were shown on, so that a save sent twice records each row once.
 */
export async function recordHistory(
  cms: CmsReader,
  importId: string,
  entries: readonly NewEntry[],
): Promise<ReadonlyMap<number, RowFailure>> {
  const until = Date.now() + SAVES_MS
  const failures = new Map<number, RowFailure>()
  const sent = entries.map(({ at, holdingId, day, ...trade }) => ({
    at,
    body: { ...trade, holding: holdingId, date: dayToIso(day), requestId: `${importId}:${at}` },
  }))
  // After a part that got no answer the ledger may still be busy with it, so the rest has to wait.
  let answering = true
  for (let from = 0; from < sent.length; from += MAX_ENTRIES_PER_CALL) {
    const part = sent.slice(from, from + MAX_ENTRIES_PER_CALL)
    const inTime: boolean = answering && Date.now() < until
    const response: Response | null = inTime
      ? await cms.fetch('/api/transactions/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ entries: part.map(({ body }) => body) }),
        })
      : null
    answering &&= response?.ok === true
    const outcomes = response?.ok
      ? (asArray(asRecord(await response.json())?.['outcomes']) ?? []).map(asRecord)
      : []
    const refused =
      response === null || response.ok
        ? null
        : (await readFailure(response, NOT_SAVED.message)).message
    for (const { at, body } of part) {
      const outcome = outcomes.find((one) => one?.['requestId'] === body.requestId)
      const failure = asText(outcome?.['failure'])
      if (outcome === undefined || failure !== null) {
        const said = failure ?? refused
        const known = inTime ? NOT_SAVED : OUT_OF_TIME
        failures.set(at, said === null || said === known.message ? known : { message: said })
      }
    }
  }
  return failures
}
