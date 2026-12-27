import {
  type HistoryImportAnswer,
  type HistoryNotice,
  type HistoryReview,
  type HistoryReviewRow,
  heldOf,
  historyCounts,
  type PerformanceRead,
  performanceOf,
} from '@portfolio/shared'
import type { CmsReader } from './cms-read.server'
import { textOf, todayIso } from './ledger-fields'
import { listIn, refused } from './list-upload.server'
import type { FormFailure } from './payload-errors'
import { computePortfolio, type Portfolio } from './portfolio.server'
import { distinctNames, type HoldingChoice, holdingChoices } from './transactions'
import { listTransactions, type RowFailure, recordHistory } from './transactions.server'
import {
  ALL_RECORDED,
  EMPTY_HISTORY,
  MAX_TRADE_ROWS,
  NOTHING_TO_SAVE,
  newEntriesIn,
  type PlannedRow,
  planHistory,
  type ReadHistory,
  readFrom,
  readHistory,
  readingKey,
  tooManyTrades,
} from './transactions-import'

const IMPORT_ID = /^[\w-]{36}$/u

/** What the trades of one holding say once the list is saved with those already recorded. */
export interface Outlook {
  readonly holdingId: number
  readonly name: string
  readonly added: number
  readonly quantity: number
  readonly read: PerformanceRead
}

export interface Review {
  readonly list: ReadHistory
  readonly rows: readonly PlannedRow[]
  readonly outlooks: readonly Outlook[]
  readonly choices: readonly HoldingChoice[]
  readonly importId: string
  readonly readingKey: string
}

async function reviewOf(
  list: ReadHistory,
  {
    portfolio,
    recorded,
    importId,
  }: {
    readonly portfolio: Portfolio
    readonly recorded: Awaited<ReturnType<typeof listTransactions>>
    readonly importId: string
  },
): Promise<Review> {
  const rows = planHistory(list.rows, recorded)
  const added = newEntriesIn(rows)
  const last = Math.max(0, ...recorded.map(({ id }) => id))
  const today = todayIso(portfolio.timeZone)
  const names = distinctNames(portfolio.holdings, portfolio.accounts)
  const outlooks = portfolio.holdings.flatMap((holding): Outlook[] => {
    const own = added.filter(({ holdingId }) => holdingId === holding.id)
    if (own.length === 0) {
      return []
    }
    const entries = [
      ...recorded.filter(({ holdingId }) => holdingId === holding.id),
      ...own.map((entry, place) => ({
        ...entry,
        id: last + 1 + place,
        changesHolding: false,
        notes: null,
        recordedAt: null,
        updatedAt: null,
      })),
    ]
    const held = heldOf(holding, portfolio, entries)
    return [
      {
        holdingId: holding.id,
        name: names.get(holding.id) ?? holding.name,
        added: own.length,
        quantity: held.quantity,
        read: performanceOf(entries, held, today),
      },
    ]
  })
  return {
    list,
    rows,
    outlooks,
    choices: holdingChoices(portfolio.holdings, names, () => null),
    importId,
    readingKey: await readingKey(list.rows),
  }
}

export type HistoryAnswer =
  | {
      readonly kind: 'refused'
      readonly failure: FormFailure
      readonly review: Review | null
      readonly text?: string
    }
  | {
      readonly kind: 'review'
      readonly review: Review
      readonly notice: HistoryNotice | null
      /** Why a row was not saved, by its place in the list. */
      readonly failures: ReadonlyMap<number, RowFailure>
    }
  | { readonly kind: 'saved'; readonly count: number }

/**
 * One step of the import, for the website and the phone: reads the list with the answers given so
 * far, and saves it once the member has seen the rows as they are read now.
 */
export async function importHistory(cms: CmsReader, form: FormData): Promise<HistoryAnswer> {
  const refuse = (
    failure: FormFailure,
    kept: { readonly text?: string; readonly review?: Review } = {},
  ): HistoryAnswer => ({ kind: 'refused', failure, review: null, ...kept })
  const text = await listIn(form, EMPTY_HISTORY)
  if (typeof text !== 'string') {
    return refuse(text)
  }
  const [portfolio, recorded] = await Promise.all([computePortfolio(cms), listTransactions(cms)])
  const list = readHistory(form, text, portfolio.breakdown.baseCurrency, portfolio.holdings)
  if (list.rows.length === 0) {
    return refuse(refused(EMPTY_HISTORY, 'import-empty'), { text })
  }
  if (list.rows.length > MAX_TRADE_ROWS) {
    return refuse(refused(tooManyTrades(list.rows.length), 'import-too-many'), { text })
  }
  const sentId = textOf(form, 'importId')
  const importId = IMPORT_ID.test(sentId) ? sentId : crypto.randomUUID()
  const review = await reviewOf(list, { portfolio, recorded, importId })
  const saving = textOf(form, 'intent') === 'save'
  if (!saving || textOf(form, 'readingKey') !== review.readingKey) {
    return {
      kind: 'review',
      // A new check can change what a row says, so its rows go by another name.
      review: { ...review, importId: crypto.randomUUID() },
      notice: saving ? { code: 'read-again' } : null,
      failures: new Map(),
    }
  }
  const entries = newEntriesIn(review.rows)
  if (entries.length === 0) {
    // A save whose answer was lost comes back to rows that it has already recorded.
    const { recorded: known, leftOut } = historyCounts(review.rows)
    return refuse(
      known === 0 && leftOut > 0
        ? refused(NOTHING_TO_SAVE, 'import-nothing')
        : refused(ALL_RECORDED, 'import-recorded'),
      { text, review },
    )
  }
  const failures = await recordHistory(cms, importId, entries)
  const count = entries.length - failures.size
  return failures.size === 0
    ? { kind: 'saved', count }
    : {
        kind: 'review',
        // By the same name, so that a row that is still being saved is not saved again.
        review: await reviewOf(list, {
          portfolio,
          recorded: await listTransactions(cms),
          importId,
        }),
        notice: { code: 'partly-saved', saved: count, of: entries.length },
        failures,
      }
}

const failureData = (unsaved: RowFailure | undefined): HistoryReviewRow['failure'] =>
  unsaved === undefined ? null : { code: unsaved.code ?? null, message: unsaved.message }

/** The same review for the phone, which has no form to read it from. */
function reviewData(
  { list, rows, outlooks, choices, importId, readingKey: key }: Review,
  failures: ReadonlyMap<number, RowFailure>,
): HistoryReview {
  const { reading } = list
  return {
    text: list.text,
    importId,
    readingKey: key,
    readFrom: readFrom(reading.columns),
    headers: list.headers,
    columns: reading.columns,
    dayOrder: reading.dayOrder,
    guessedOrder: list.guessedOrder,
    decimalMark: reading.decimalMark,
    guessedMark: list.guessedMark,
    currency: reading.currency,
    feesNotAdded: list.feesNotAdded,
    instruments: list.instruments,
    choices: choices.map(({ value, name, closed }) => ({ id: Number(value), name, closed })),
    rows: rows.map(({ at, symbol, name, state, read }) => ({
      at,
      label: symbol || name,
      state,
      trade: typeof read === 'object' ? read : null,
      failure: failureData(failures.get(at)),
    })),
    outlooks: outlooks.map(({ holdingId, name, read }) => ({
      holdingId,
      name,
      gap: read.ok ? null : read.gap,
      rate: read.ok ? read.performance.rate : null,
      yearly: read.ok && read.performance.yearly,
    })),
  }
}

/** One step of the import as the phone reads it, or the refusal of a list with nothing to show. */
export async function importHistoryData(
  cms: CmsReader,
  form: FormData,
): Promise<HistoryImportAnswer | FormFailure> {
  const answer = await importHistory(cms, form)
  switch (answer.kind) {
    case 'saved':
      return { state: 'saved', count: answer.count }
    case 'review':
      return {
        state: 'review',
        review: reviewData(answer.review, answer.failures),
        notice: answer.notice,
      }
    default:
      return answer.review === null
        ? answer.failure
        : {
            state: 'review',
            review: reviewData(answer.review, new Map()),
            notice: {
              code:
                answer.failure.code === 'import-recorded' ? 'import-recorded' : 'import-nothing',
            },
          }
  }
}
