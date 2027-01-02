import type { DecimalMark } from './decimal'
import {
  type DayOrder,
  TRADE_FIELDS,
  type TradeColumns,
  type TradeField,
  type TradeRowProblem,
} from './tradeTable'
import type { ReturnGap, TransactionType } from './transactions'
import type { CurrencyCode } from './types'

/** Two thousand trades with long names come to about this. */
export const MAX_LIST_BYTES = 524_288

/** The broadest funds have some 13,000 lines, which is far longer than any statement. */
export const MAX_FUND_FILE_BYTES = 4 * 1024 * 1024

/** A workbook is packed, so it is larger than the text of a list only when it holds more. */
export const MAX_WORKBOOK_BYTES = 2 * 1024 * 1024

export type HistoryRowState = 'new' | 'recorded' | 'left-out' | 'no-holding' | TradeRowProblem

/** Something a list names, and the holding it stands for. */
export interface HistoryInstrument {
  readonly key: string
  readonly label: string
  readonly rows: number
  readonly holdingId: number | null
}

export interface HistoryReviewRow {
  /** The place of the row in the list, from 0. */
  readonly at: number
  readonly label: string
  readonly state: HistoryRowState
  readonly trade: {
    readonly type: TransactionType
    readonly day: string
    readonly quantity: number | null
    readonly amount: number
    readonly currency: CurrencyCode
    readonly taxWithheld?: number
    readonly notes?: string
  } | null
  /** Why it was not saved. `code` is null when the ledger said it in words of its own. */
  readonly failure: { readonly code: string | null; readonly message: string } | null
}

/** What the trades of one holding say once the list is saved. */
export interface HistoryOutlook {
  readonly holdingId: number
  readonly name: string
  readonly gap: ReturnGap | null
  readonly rate: number | null
  readonly yearly: boolean
}

/** A list of past trades as the server read it, for the phone to show and to answer. */
export interface HistoryReview {
  readonly text: string
  /** The sheet the list comes from, when the file has others. */
  readonly sheet: string | null
  /** All the sheets of that file. An older server leaves them out. */
  readonly sheets?: readonly string[]
  readonly importId: string
  readonly readingKey: string
  readonly readFrom: string
  readonly headers: readonly string[]
  readonly columns: TradeColumns
  readonly dayOrder: DayOrder | null
  readonly guessedOrder: DayOrder | null
  readonly decimalMark: DecimalMark | null
  readonly guessedMark: DecimalMark | null
  readonly currency: CurrencyCode
  readonly feesNotAdded: readonly string[]
  readonly instruments: readonly HistoryInstrument[]
  readonly choices: readonly {
    readonly id: number
    readonly name: string
    readonly closed: boolean
  }[]
  readonly rows: readonly HistoryReviewRow[]
  readonly outlooks: readonly HistoryOutlook[]
}

export type HistoryNotice =
  | { readonly code: 'read-again' | 'import-nothing' | 'import-recorded' }
  | { readonly code: 'partly-saved'; readonly saved: number; readonly of: number }

export type HistoryImportAnswer =
  | { readonly state: 'saved'; readonly count: number }
  | {
      readonly state: 'review'
      readonly review: HistoryReview
      readonly notice: HistoryNotice | null
    }

/** What the member may change about a review. */
export interface HistoryAnswers {
  readonly columns: TradeColumns
  readonly dayOrder: DayOrder | null
  readonly decimalMark: DecimalMark | null
  readonly currency: CurrencyCode
  /** The holding of each instrument, by its key. */
  readonly holdings: Readonly<Record<string, number | null>>
  readonly leftOut: readonly number[]
}

export const historyColumnField = (field: TradeField): string => `column.${field}`

export const historyHoldingField = (place: number): string => `holding.${place}`

export function historyAnswersOf(review: HistoryReview): HistoryAnswers {
  const { columns, dayOrder, decimalMark, currency, instruments, rows } = review
  return {
    columns,
    dayOrder,
    decimalMark,
    currency,
    holdings: Object.fromEntries(instruments.map(({ key, holdingId }) => [key, holdingId])),
    leftOut: rows.flatMap(({ at, state }) => (state === 'left-out' ? [at] : [])),
  }
}

/** The rows a member can tick: those that can be saved and are not recorded yet. */
export const offeredRows = ({ rows }: HistoryReview): readonly HistoryReviewRow[] =>
  rows.filter(({ state }) => state === 'new' || state === 'left-out')

/** Rows that ask for nothing: saved before, of something the member does not hold, or no trade. */
const SETTLED: readonly HistoryRowState[] = ['recorded', 'no-holding', 'type', 'tax-of-income']

/** Whether a list was imported before and leaves nothing to save, nor a trade that was misread. */
export const nothingNewIn = ({ rows }: Pick<HistoryReview, 'rows'>): boolean =>
  rows.some(({ state }) => state === 'recorded') &&
  rows.every(({ state }) => SETTLED.includes(state))

export interface HistoryCounts {
  readonly fresh: number
  readonly recorded: number
  readonly noHolding: number
  readonly unreadable: number
  readonly leftOut: number
}

export function historyCounts(rows: readonly { readonly state: HistoryRowState }[]): HistoryCounts {
  const count = (...states: readonly HistoryRowState[]) =>
    rows.filter(({ state }) => states.includes(state)).length
  return {
    fresh: count('new'),
    recorded: count('recorded'),
    noHolding: count('no-holding'),
    unreadable: count('type', 'date', 'quantity', 'amount', 'currency'),
    leftOut: count('left-out'),
  }
}

/** The fields the import form of the website sends, for an app that has no such form. */
export function historyFields(
  review: HistoryReview,
  answers: HistoryAnswers,
  intent: 'check' | 'save',
): readonly (readonly [name: string, value: string])[] {
  const { text, importId, readingKey, readFrom, guessedMark, guessedOrder } = review
  const offered = offeredRows(review)
  return [
    ['intent', intent],
    ['text', text],
    ['importId', importId],
    ['readingKey', readingKey],
    ['readFrom', readFrom],
    ['guessedMark', guessedMark ?? ''],
    ['guessedOrder', guessedOrder ?? ''],
    ['decimalMark', answers.decimalMark ?? ''],
    ['dayOrder', answers.dayOrder ?? ''],
    ['currency', answers.currency],
    ...TRADE_FIELDS.map(
      (field) => [historyColumnField(field), String(answers.columns[field] ?? '')] as const,
    ),
    ...review.instruments.flatMap(({ key }, place) => [
      ['instrument', key] as const,
      [historyHoldingField(place), String(answers.holdings[key] ?? '')] as const,
    ]),
    ...offered.map(({ at }) => ['offered', String(at)] as const),
    ...offered
      .filter(({ at }) => !answers.leftOut.includes(at))
      .map(({ at }) => ['include', String(at)] as const),
  ]
}
