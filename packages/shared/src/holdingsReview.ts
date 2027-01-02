import type { DecimalMark } from './decimal'
import type { ImportLine } from './holdingsImport'
import { IMPORT_FIELDS, type ImportColumns, type ImportField } from './importTable'
import { type FIND_SYMBOLS, ISIN_ASKED, type ListingHint, type SymbolSearch } from './symbolSearch'
import type { CurrencyCode, HoldingKind } from './types'

export interface HoldingsReviewRow {
  /** The place of the row in the list, from 0. */
  readonly at: number
  readonly name: string
  readonly symbol: string
  /** Null when the list does not say, or says it in words that were not recognised. */
  readonly kind: HoldingKind | null
  /** The same before the member picked another. */
  readonly readKind: HoldingKind | null
  readonly included: boolean
  /** What the import would do with it. Null for a row left out, or while that is not known. */
  readonly line: ImportLine | null
  /** Why it was not saved. `code` is null when the ledger said it in words of its own. */
  readonly failure: { readonly code: string | null; readonly message: string } | null
  /** Left out by an older server, as `search` is. */
  readonly listing?: ListingHint | null
}

/** A list of holdings as the server read it, for the phone to show and to answer. */
export interface HoldingsReview {
  readonly text: string
  /** The sheet the list comes from, when the file has others. */
  readonly sheet: string | null
  /** All the sheets of that file. An older server leaves them out. */
  readonly sheets?: readonly string[]
  /** Null for holdings that are in no account. */
  readonly account: number | null
  readonly headers: readonly string[]
  readonly columns: ImportColumns
  readonly decimalMark: DecimalMark | null
  readonly guessedMark: DecimalMark | null
  readonly currency: CurrencyCode
  readonly rows: readonly HoldingsReviewRow[]
  /** Names what the member saw, so that nothing else is saved. Empty when there is no plan. */
  readonly planKey: string
  /** Open holdings in the account that the list does not name. */
  readonly notListed: readonly string[]
  readonly search?: SymbolSearch
}

export type HoldingsNotice =
  | { readonly code: 'changed' | 'import-nothing' }
  | { readonly code: 'partly-saved'; readonly saved: number; readonly of: number }

export type HoldingsImportAnswer =
  | { readonly state: 'saved'; readonly count: number }
  | {
      readonly state: 'review'
      readonly review: HoldingsReview
      readonly notice: HoldingsNotice | null
    }

/** What the member may change about a review. Symbols and kinds are by the place of the row. */
export interface HoldingsAnswers {
  readonly account: number | null
  readonly columns: ImportColumns
  readonly decimalMark: DecimalMark | null
  readonly currency: CurrencyCode
  readonly symbols: Readonly<Record<number, string>>
  readonly kinds: Readonly<Record<number, HoldingKind | null>>
  readonly leftOut: readonly number[]
}

export const importColumnField = (field: ImportField): string => `column.${field}`

export const symbolName = (at: number): string => `symbol.${at}`

export const kindName = (at: number): string => `kind.${at}`

export const readKindName = (at: number): string => `readKind.${at}`

export function holdingsAnswersOf(review: HoldingsReview): HoldingsAnswers {
  const { account, columns, decimalMark, currency, rows } = review
  return {
    account,
    columns,
    decimalMark,
    currency,
    symbols: Object.fromEntries(rows.map(({ at, symbol }) => [at, symbol])),
    kinds: Object.fromEntries(rows.map(({ at, kind }) => [at, kind])),
    leftOut: rows.flatMap(({ at, included }) => (included ? [] : [at])),
  }
}

/** The fields the import form of the website sends, for an app that has no such form. */
export function holdingsFields(
  review: HoldingsReview,
  answers: HoldingsAnswers,
  intent: 'check' | 'save' | typeof FIND_SYMBOLS,
): readonly (readonly [name: string, value: string])[] {
  return [
    ['intent', intent],
    ['text', review.text],
    ['planKey', review.planKey],
    ['account', String(answers.account ?? '')],
    // The columns the symbols and kinds on the screen were read from, not the ones picked since.
    ['isinColumn', String(review.columns.isin ?? '')],
    ['symbolColumn', String(review.columns.symbol ?? '')],
    ['kindColumn', String(review.columns.kind ?? '')],
    ['guessedMark', review.guessedMark ?? ''],
    ['decimalMark', answers.decimalMark ?? ''],
    ['currency', answers.currency],
    ...IMPORT_FIELDS.map(
      (field) => [importColumnField(field), String(answers.columns[field] ?? '')] as const,
    ),
    ...review.rows.flatMap(({ at, symbol, kind, readKind }) => [
      [symbolName(at), answers.symbols[at] ?? symbol] as const,
      [kindName(at), (at in answers.kinds ? answers.kinds[at] : kind) ?? ''] as const,
      [readKindName(at), readKind ?? ''] as const,
    ]),
    ...review.rows
      .filter(({ at }) => !answers.leftOut.includes(at))
      .map(({ at }) => ['include', String(at)] as const),
    ...(review.search?.asked ?? []).map((asked) => [ISIN_ASKED, asked] as const),
  ]
}
