import {
  heldOf,
  isIncome,
  isTrade,
  type LedgerTransaction,
  ledgerTransactionOf,
  type NewEntry,
  outcomesIn,
  performanceOf,
  type ReturnOverTime,
  reachedHolding,
  readExpectedIncome,
  readIndexReturns,
  readPortfolioReturn,
  type StockSplit,
  saveHistory,
  TRANSACTION_TYPES,
  trendOf,
  unrecordedDividends,
} from '@portfolio/shared'
import { phrase } from '../i18n/text'
import { asNumber, asRecord, asRelationId, asText, docsOf, query } from './cms-json'
import { type CmsReader, readAllPages } from './cms-read.server'
import { dateInputValue, type FormRead, todayIso } from './ledger-fields'
import { writeDoc } from './ledger-write.server'
import { log } from './log.server'
import { readFailure } from './payload-errors'
import { computePortfolio, type Portfolio } from './portfolio.server'
import { distinctNames, ENTRIES_SHOWN, entryCurrencyOf, transactionTypeOf } from './transactions'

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

/** The splits recorded units went through. A trade on the day of one counts new shares already. */
const splitsBetween = (
  splits: readonly StockSplit[],
  firstDay: string | undefined,
  lastDay: string | null,
): readonly StockSplit[] =>
  splits.filter(({ at }) => {
    const day = at.slice(0, 10)
    return firstDay !== undefined && firstDay < day && (lastDay === null || day <= lastDay)
  })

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
  // Closing by hand can come long after the last sale.
  const soldOn = read.ok ? read.performance.soldOn : null
  const lastDay = soldOn ?? holding.closedAt?.slice(0, 10) ?? null
  return {
    holding,
    entries,
    dividends: unrecordedDividends([holding], entries, portfolio, today),
    baseCurrency: breakdown.baseCurrency,
    currency: entryCurrencyOf(holding, quoted?.nativeCurrency ?? null) ?? breakdown.baseCurrency,
    today,
    timeZone,
    read,
    splits: held.splitPending ? [] : splitsBetween(held.splits, entries.at(-1)?.day, lastDay),
    indexes: read.ok
      ? await readIndexReturns((path) => cms.read(path), entries, read.performance)
      : [],
  }
}

/** What all the holdings earned together, closed ones included. */
export async function readWholeReturn(
  cms: CmsReader,
  { overTime = false }: { readonly overTime?: boolean } = {},
) {
  const [portfolio, entries] = await Promise.all([computePortfolio(cms), listTransactions(cms)])
  const names = distinctNames(portfolio.holdings, portfolio.accounts)
  return await readPortfolioReturn(
    (path) => cms.read(path),
    portfolio.holdings.map((row) => ({ ...row, name: names.get(row.id) ?? row.name })),
    entries,
    portfolio,
    todayIso(portfolio.timeZone),
    { overTime },
  )
}

/**
 * What the holdings would bring in a year if each pays as before. Null when it could not be read,
 * since the page is worth showing without it.
 */
export const readExpected = (
  cms: CmsReader,
  portfolio: Portfolio,
  received: readonly LedgerTransaction[],
) =>
  readExpectedIncome(
    (path) => cms.read(path),
    portfolio.holdings,
    received,
    portfolio,
    todayIso(portfolio.timeZone),
  ).catch((error: unknown) => {
    log('warn', 'expected income could not be read', { error: String(error) })
    return null
  })

/** Enough for a smooth line on a wide screen. */
const TREND_DAYS = 260

/**
 * The period and index that the address asks for, or else a year and the first index. The days of
 * the other periods stay here: ten years of them are most of a megabyte.
 */
export function shownOverTime(overTime: ReturnOverTime | null, params: URLSearchParams) {
  if (overTime === null) {
    return null
  }
  const { holdings, withoutPrices, periods, indexes, until } = overTime
  const period =
    periods.find(({ key }) => key === params.get('period')) ??
    periods.find(({ key }) => key === '1y') ??
    periods.at(-1)
  const compared =
    indexes.find(({ series }) => series === params.get('index')) ?? indexes[0] ?? null
  return {
    holdings,
    withoutPrices,
    periods,
    until: periods.length > 0 && periods.every(({ key }) => key === 'all') ? until : null,
    indexes: indexes.map(({ series, name }) => ({ series, name })),
    period: period?.key ?? null,
    index: compared?.series ?? null,
    trend:
      period === undefined
        ? []
        : trendOf(overTime, period.since, compared?.series ?? '', TREND_DAYS),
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

const SAVED_BEFORE = phrase(
  'This form was already saved once, with other details. Correct that transaction from the list, or open a new form to record another one.',
)

const NOT_ON_HOLDING = phrase(
  'The transaction is in the list, but its holding has not changed yet. Wait a moment and save again. If this message stays, delete the transaction from the list and record it again.',
)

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

/** Why a row was not saved. `code` is missing when the ledger said it in words of its own. */
export interface RowFailure {
  readonly code?: string
  readonly message: string
}

const NOT_SAVED: RowFailure = {
  code: 'row-not-saved',
  message: phrase('This row could not be saved. Save again to try once more.'),
}

const OUT_OF_TIME: RowFailure = {
  code: 'row-out-of-time',
  message: phrase('Not saved yet: the ledger did not get to it. Save again to finish.'),
}

/** Records the rows of a list as trades their holdings already include, in the order given. */
export async function recordHistory(
  cms: CmsReader,
  importId: string,
  entries: readonly NewEntry[],
): Promise<ReadonlyMap<number, RowFailure>> {
  const unsaved = await saveHistory(importId, entries, async (part) => {
    const response = await cms.fetch('/api/transactions/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: part }),
    })
    return response.ok
      ? { outcomes: outcomesIn(await response.json()) }
      : { refusal: (await readFailure(response, NOT_SAVED.message)).message }
  })
  return new Map(
    [...unsaved].map(([at, { asked, message }]) => {
      const known = asked ? NOT_SAVED : OUT_OF_TIME
      return [at, message === null || message === known.message ? known : { message }]
    }),
  )
}
