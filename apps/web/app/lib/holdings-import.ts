import {
  type CurrencyCode,
  codesIn,
  type DecimalMark,
  folded,
  followsLayout,
  guessColumns,
  guessCurrency,
  guessDecimalMark,
  guessTradeColumns,
  HOLDING_KIND_LABELS,
  HOLDING_KINDS,
  type HoldingKind,
  headersKey,
  IMPORT_FIELDS,
  type ImportColumns,
  type ImportField,
  type ImportLayout,
  type ImportLine,
  type ImportMemory,
  type ImportProblem,
  type ImportReading,
  type ImportTable,
  importColumnField,
  importRowFrom,
  kindName,
  type LearntImport,
  layoutFor,
  learntLayout,
  learntSymbols,
  MAX_IMPORT_ROWS,
  NO_IMPORT_MEMORY,
  readImportTable,
  readKindName,
  readTradeTable,
  symbolKnown,
  symbolName,
} from '@portfolio/shared'
import { counted, phrase, t } from '../i18n/text'
import { currencyOf, HELD_DIRECTLY, textOf } from './ledger-fields'
import type { SelectOption } from './select-options'

export const FIELD_LABELS: Record<ImportField, string> = {
  name: phrase('Name'),
  symbol: phrase('Symbol'),
  isin: phrase('ISIN'),
  kind: phrase('Kind'),
  quantity: phrase('Quantity'),
  unitCost: phrase('Cost per unit'),
  totalCost: phrase('Total cost'),
  currency: phrase('Currency'),
  value: phrase('Value'),
}

const MARK_OPTIONS: readonly SelectOption[] = [
  { value: '.', label: '1,234.56' },
  { value: ',', label: '1.234,56' },
]

/** With no mark to go by, the member has to pick one. */
export function markOptions(mark: DecimalMark | null): readonly SelectOption[] {
  return mark === null ? [{ value: '', label: t('Pick one') }, ...MARK_OPTIONS] : MARK_OPTIONS
}

export const PICK_A_MARK = phrase(
  'Some figures can be read two ways: 1.500 is a thousand and a half, or one and a half. Pick how numbers look in this list, then check again.',
)

export const PROBLEM_TEXT: Record<ImportProblem, string> = {
  'no-name': phrase('This row has no name and no symbol.'),
  kind: phrase('The kind could not be read.'),
  quantity: phrase('The quantity is missing or could not be read.'),
  cost: phrase('The cost could not be read, or its currency is not supported.'),
  value: phrase('A holding without a symbol needs a value in a supported currency.'),
  'debt-with-symbol': phrase('A debt has no symbol. Leave the symbol empty.'),
  'closed-on': phrase('The day it was sold is not on the calendar.'),
  repeated: phrase('Another row is the same holding. Leave one out, or join them in the file.'),
  ambiguous: phrase('Two holdings in this account match this row. Edit the right one by hand.'),
  symbol: phrase(
    'No price source knows this symbol. Many need an exchange ending, such as VWCE.DE.',
  ),
}

export const AS_LAST_TIME = phrase(
  'Read the way you chose the last time you imported a list with these headings.',
)

export const EMPTY_LIST = phrase('Choose a file or paste a list with one holding on each row.')

export const NOTHING_CHOSEN = phrase('Every row is left out. Tick at least one to import it.')

export function tooManyRows(count: number): string {
  return t(
    'That list has {count} rows, and one import takes {MAX_IMPORT_ROWS}. Split it into smaller files.',
    { count, MAX_IMPORT_ROWS },
  )
}

/** A list as it stands on the page: the text, how it is read, and what the member changed. */
export interface ImportDraft extends ImportReading {
  readonly text: string
  readonly account: string
}

export interface ImportRowDraft {
  /** The place of the row in the list, from 0. */
  readonly at: number
  readonly name: string
  readonly symbol: string
  readonly isin: string | null
  /** Null when the list does not say, or says it in words that were not recognised. */
  readonly kind: HoldingKind | null
  /** The same before the member picked another, to tell a pick from a reading that was shown. */
  readonly readKind: HoldingKind | null
  readonly included: boolean
}

export interface ReadList {
  /** The mark the list itself points to, which the member may overrule. */
  readonly guessedMark: DecimalMark | null
  /** Read the way the member had a list with the same headings read before. */
  readonly remembered: boolean
  /** Whether the symbols and kinds are those of the page, and not read again from other columns. */
  readonly asOnPage: boolean
  /** What to remember once the list is saved. */
  readonly learnt: LearntImport
  readonly draft: ImportDraft
  readonly headers: readonly string[]
  readonly rows: readonly ImportRowDraft[]
  /**
   * The rows whose symbol can be looked up. Not one of a holding that is there without a symbol:
   * with one, the row would add it a second time.
   */
  readonly findable: readonly ImportRowDraft[]
  /** The rows to import, in the shape the ledger takes. */
  readonly sent: readonly Record<string, unknown>[]
}

/** The row in the list behind each number of the plan, which counts only the rows that were sent. */
export const sentRows = (list: ReadList): readonly number[] =>
  list.rows.flatMap((row) => (row.included ? [row.at] : []))

export const NOT_LISTED = ''

export const IMPORT_KIND_OPTIONS: readonly SelectOption[] = [
  { value: NOT_LISTED, label: phrase('Kind not given') },
  ...HOLDING_KINDS.map((kind) => ({ value: kind, label: HOLDING_KIND_LABELS[kind] })),
]

function columnsIn(form: FormData): ImportColumns {
  const columns: Partial<Record<ImportField, number>> = {}
  for (const field of IMPORT_FIELDS) {
    const picked = textOf(form, importColumnField(field))
    if (/^\d+$/u.test(picked)) {
      columns[field] = Number(picked)
    }
  }
  return columns
}

/** Columns with that of the ISIN, where there is one. */
export const withIsin = <Columns extends ImportColumns>(
  columns: Columns,
  isin: number | undefined,
): Columns => (isin === undefined ? columns : { ...columns, isin })

const kindOf = (value: unknown): HoldingKind | null =>
  HOLDING_KINDS.find((kind) => kind === value) ?? null

const wordsIn = (row: readonly string[], column: number | undefined): string =>
  row[column ?? -1] ?? ''

const TOTAL_ROW = /^(?:grand |sub)?total\b/iu

/** What is known of the securities in a list before the member says anything. */
export interface KnownSecurities {
  readonly memory: ImportMemory
  /** The symbols of open holdings by their names, where a name has only one. */
  readonly byName: ReadonlyMap<string, string>
  /** The names of open holdings in the account of the list that have no symbol. */
  readonly unpriced: ReadonlySet<string>
}

export const NOTHING_KNOWN: KnownSecurities = {
  memory: NO_IMPORT_MEMORY,
  byName: new Map(),
  unpriced: new Set(),
}

/** How names are compared: a broker's capitals and accents make no other name. */
export const nameKey = (name: string): string => folded(name).trim()

interface Reading {
  readonly draft: ImportDraft
  readonly checked: boolean
  readonly known: KnownSecurities
}

function readRows(form: FormData, table: ImportTable, { draft, checked, known }: Reading) {
  const included = new Set(form.getAll('include').map(String))
  // What is on the page belongs to the column it was read from. Another column starts over.
  const sameColumn = (field: 'symbol' | 'kind') =>
    checked && textOf(form, `${field}Column`) === String(draft.columns[field] ?? '')
  // Older phone apps do not know this column, so they say nothing of it.
  const sameIsin =
    !form.has('isinColumn') || textOf(form, 'isinColumn') === String(draft.columns.isin ?? '')
  const symbolsTyped = sameColumn('symbol') && sameIsin
  const kindsPicked = sameColumn('kind')
  const rows = table.rows.map((row, at) => {
    const { symbol: written, isin } = codesIn(row, draft.columns)
    const nameIn = wordsIn(row, draft.columns.name)
    const symbol = symbolsTyped
      ? textOf(form, symbolName(at))
      : symbolKnown(known.memory, isin, written) ||
        (isin === null ? '' : (known.byName.get(nameKey(nameIn)) ?? ''))
    const listed = importRowFrom(row, table.headers, draft, symbol)
    const readKind = kindOf(listed['kind'])
    // Only a pick stays: what the page showed is read again, since it depends on the symbol.
    const picked =
      kindsPicked && textOf(form, kindName(at)) !== textOf(form, readKindName(at))
        ? kindOf(textOf(form, kindName(at)))
        : readKind
    const read = { ...listed, kind: picked }
    const name = String(listed['name'] || listed['symbol'] || (isin ?? ''))
    return {
      read,
      written: written.toUpperCase(),
      row: {
        at,
        name,
        symbol: String(listed['symbol']),
        isin,
        kind: picked,
        readKind,
        included: checked
          ? included.has(String(at))
          : listed['symbol'] !== '' || isin !== null || !TOTAL_ROW.test(name),
      },
    }
  })
  return { rows, asOnPage: symbolsTyped && kindsPicked }
}

/** The mark the member chose. The page's own guess is made again, with the columns as they are. */
function pickedMark(form: FormData): DecimalMark | null {
  const mark = textOf(form, 'decimalMark')
  return (mark === ',' || mark === '.') && mark !== textOf(form, 'guessedMark') ? mark : null
}

/**
 * Reads the list the form carries. A list seen for the first time is read the way the member had
 * one with the same headings read, and otherwise by its headings.
 */
export function readList(
  form: FormData,
  text: string,
  fallback: CurrencyCode,
  known: KnownSecurities = NOTHING_KNOWN,
): ReadList {
  const table = readImportTable(text)
  const checked = form.has('symbolColumn')
  const headers = headersKey(table.headers)
  const before = layoutFor(known.memory, 'holdings', headers)
  const layout: ImportLayout | null = checked ? null : before
  const guessed = guessColumns(table.headers)
  const sent = columnsIn(form)
  const columns = checked
    ? form.has(importColumnField('isin'))
      ? sent
      : // An older phone app, which was shown the rows with this column and cannot send it back.
        withIsin(sent, (before === null ? guessed : before.columns)['isin'])
    : layout === null
      ? guessed
      : layout.columns
  const guessedMark = guessDecimalMark(table, columns)
  const guessedCurrency = guessCurrency(table.headers, fallback) ?? fallback
  const draft: ImportDraft = {
    text,
    account: textOf(form, 'account'),
    columns,
    decimalMark: pickedMark(form) ?? guessedMark ?? layout?.decimalMark ?? null,
    currency: currencyOf(form, 'currency') ?? layout?.currency ?? guessedCurrency,
  }
  const { decimalMark, currency } = draft
  const { rows, asOnPage } = readRows(form, table, { draft, checked, known })
  const reading = { columns, choices: { currency, decimalMark } }
  const guess = {
    columns: guessed,
    choices: { currency: guessedCurrency, decimalMark: guessedMark },
  }
  const learnt: LearntImport = {
    ...learntLayout(known.memory, { list: 'holdings', headers }, reading, guess),
    symbols: learntSymbols(
      known.memory,
      rows
        .filter(({ row }) => row.included)
        .map(({ written, row: { isin, symbol } }) => ({
          isin,
          written,
          symbol: symbol.toUpperCase(),
        })),
    ),
  }
  return {
    guessedMark,
    remembered: followsLayout(layout, reading, guess),
    asOnPage,
    learnt,
    draft,
    headers: table.headers,
    rows: rows.map(({ row }) => row),
    findable: rows.flatMap(({ row }) =>
      row.included &&
      row.symbol === '' &&
      row.isin !== null &&
      !known.unpriced.has(nameKey(row.name))
        ? [row]
        : [],
    ),
    sent: rows.filter(({ row }) => row.included).map(({ read }) => read),
  }
}

export function accountIdOf(draft: ImportDraft): number | null {
  return draft.account === HELD_DIRECTLY ? null : Number(draft.account)
}

export interface ColumnSelect {
  readonly name: string
  readonly label: string
  readonly value: string
}

export function columnSelects({ columns }: ImportDraft): readonly ColumnSelect[] {
  return IMPORT_FIELDS.map((field) => ({
    name: importColumnField(field),
    label: FIELD_LABELS[field],
    value: String(columns[field] ?? NOT_LISTED),
  }))
}

export function columnOptions(headers: readonly string[]): readonly SelectOption[] {
  return [
    { value: NOT_LISTED, label: t('Not in the list') },
    ...headers.map((label, at) => ({ value: String(at), label, own: true as const })),
  ]
}

/** What the plan comes to, in one sentence. */
export function planSummary(lines: readonly ImportLine[]): string {
  const count = (action: ImportLine['action']) =>
    lines.filter((line) => line.action === action).length
  const parts = [
    [count('create'), phrase('new holding'), phrase('new holdings')],
    [count('update'), phrase('change'), phrase('changes')],
    [count('unchanged'), phrase('already up to date'), phrase('already up to date')],
    [count('problem'), phrase('row to fix or leave out'), phrase('rows to fix or leave out')],
  ] as const
  return parts
    .filter(([total]) => total > 0)
    .map(([total, one, many]) => counted(total, one, many))
    .join(', ')
}

export function savesIn(lines: readonly ImportLine[]): number {
  return lines.filter((line) => line.action === 'create' || line.action === 'update').length
}

/** The message Holdings shows after an import, from the counts in its address. */
export function importedNotice(params: URLSearchParams): string | null {
  const count = Number(params.get('imported'))
  return params.has('imported') && Number.isSafeInteger(count) && count > 0
    ? t('Imported {count}. New prices are on their way.', {
        count: counted(count, 'holding', 'holdings'),
      })
    : null
}

// Sheets of closed positions and of sales name the same things as the one of what is held now.
const NO_LONGER_HELD =
  /\bclos(?:e|ed|ing) (?:time|date)\b|\bproceeds\b|\breali[sz](?:ed|at)|\bsale (?:price|date|value)\b|\bdate sold\b|\b(?:inchider|inchis|vanzar|vandut)/u

const WITH_UNITS = 200

const WITH_VALUES = 100

const IS_PAST = 50

/** How well a sheet fits the import of holdings, to find the right one in a file with several. */
export function fitsHoldings(text: string): number {
  const { headers } = readImportTable(text)
  const columns = guessColumns(headers)
  const trades = guessTradeColumns(readTradeTable(text))
  const isPast =
    headers.some((header) => NO_LONGER_HELD.test(folded(header))) ||
    (trades.date !== undefined && trades.type !== undefined)
  const isNamed = [columns.name, columns.symbol, columns.isin].some((at) => at !== undefined)
  const holds =
    columns.quantity === undefined ? (columns.value === undefined ? 0 : WITH_VALUES) : WITH_UNITS
  return Object.keys(columns).length + (isNamed ? holds : 0) - (isPast ? IS_PAST : 0)
}

export const holdingsNameColumn = (headings: readonly string[]): number | undefined =>
  guessColumns(headings).name
