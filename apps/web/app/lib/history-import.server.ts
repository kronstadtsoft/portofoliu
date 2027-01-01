import {
  type HistoryImportAnswer,
  type HistoryNotice,
  type HistoryReview,
  type HistoryReviewRow,
  historyCounts,
  historyOutlooks,
  newEntriesIn,
  type PlannedRow,
  planHistory,
  readingKey,
  type TradeOutlook,
} from '@portfolio/shared'
import type { CmsReader } from './cms-read.server'
import { keepLearnt, readKeptMemory } from './import-memory.server'
import { textOf, todayIso } from './ledger-fields'
import { listIn, refused } from './list-upload.server'
import type { FormFailure } from './payload-errors'
import { computePortfolio, type Portfolio } from './portfolio.server'
import { distinctNames, type HoldingChoice, holdingChoices } from './transactions'
import { listTransactions, type RowFailure, recordHistory } from './transactions.server'
import {
  ALL_RECORDED,
  EMPTY_HISTORY,
  fitsHistory,
  MAX_TRADE_ROWS,
  NOTHING_TO_SAVE,
  type ReadHistory,
  readFrom,
  readHistory,
  tooManyTrades,
} from './transactions-import'

const IMPORT_ID = /^[\w-]{36}$/u

export interface Review {
  readonly list: ReadHistory
  readonly rows: readonly PlannedRow[]
  readonly outlooks: readonly TradeOutlook[]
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
  const names = distinctNames(portfolio.holdings, portfolio.accounts)
  const outlooks = historyOutlooks(
    portfolio.holdings.map((holding) => ({
      ...holding,
      name: names.get(holding.id) ?? holding.name,
    })),
    portfolio,
    { recorded, added, today: todayIso(portfolio.timeZone) },
  )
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
      readonly sheet?: string | null
    }
  | {
      readonly kind: 'review'
      readonly review: Review
      /** The sheet the list comes from, when the file has others. */
      readonly sheet: string | null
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
    kept: {
      readonly text?: string
      readonly review?: Review
      readonly sheet?: string | null
    } = {},
  ): HistoryAnswer => ({ kind: 'refused', failure, review: null, ...kept })
  const read = await listIn(form, EMPTY_HISTORY, fitsHistory)
  if (!('text' in read)) {
    return refuse(read)
  }
  const { text, sheet } = read
  const [portfolio, recorded, stored] = await Promise.all([
    computePortfolio(cms),
    listTransactions(cms),
    readKeptMemory(cms),
  ])
  const list = readHistory(
    form,
    text,
    portfolio.breakdown.baseCurrency,
    portfolio.holdings,
    stored.memory,
  )
  if (list.rows.length === 0) {
    return refuse(refused(EMPTY_HISTORY, 'import-empty'), { text, sheet })
  }
  if (list.rows.length > MAX_TRADE_ROWS) {
    return refuse(refused(tooManyTrades(list.rows.length), 'import-too-many'), { text, sheet })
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
      sheet,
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
      { text, review, sheet },
    )
  }
  const failures = await recordHistory(cms, importId, entries)
  const count = entries.length - failures.size
  // Not after a part of it: another symbol would give the rows that are left another name.
  if (failures.size === 0) {
    await keepLearnt(cms, stored, list.learnt)
  }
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
        sheet,
        notice: { code: 'partly-saved', saved: count, of: entries.length },
        failures,
      }
}

const failureData = (unsaved: RowFailure | undefined): HistoryReviewRow['failure'] =>
  unsaved === undefined ? null : { code: unsaved.code ?? null, message: unsaved.message }

/** The same review for the phone, which has no form to read it from. */
function reviewData(
  { list, rows, outlooks, choices, importId, readingKey: key }: Review,
  sheet: string | null,
  failures: ReadonlyMap<number, RowFailure>,
): HistoryReview {
  const { reading } = list
  return {
    text: list.text,
    sheet,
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
        review: reviewData(answer.review, answer.sheet, answer.failures),
        notice: answer.notice,
      }
    default:
      return answer.review === null
        ? answer.failure
        : {
            state: 'review',
            review: reviewData(answer.review, answer.sheet ?? null, new Map()),
            notice: {
              code:
                answer.failure.code === 'import-recorded' ? 'import-recorded' : 'import-nothing',
            },
          }
  }
}
