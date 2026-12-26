import {
  type CurrencyCode,
  type DecimalMark,
  guessColumns,
  guessCurrency,
  guessDecimalMark,
  HOLDING_KIND_LABELS,
  HOLDING_KINDS,
  type HoldingKind,
  IMPORT_FIELDS,
  type ImportColumns,
  type ImportField,
  type ImportLine,
  type ImportProblem,
  type ImportReading,
  type ImportTable,
  importRowFrom,
  MAX_IMPORT_ROWS,
  readImportTable,
} from '@portfolio/shared'
import { counted } from './formats'
import { currencyOf, HELD_DIRECTLY, textOf } from './ledger-fields'
import type { SelectOption } from './select-options'

/** A list of a hundred positions is a few kilobytes, so this is far above any real one. */
export const MAX_LIST_BYTES = 262_144

export const FIELD_LABELS: Record<ImportField, string> = {
  name: 'Name',
  symbol: 'Symbol',
  kind: 'Kind',
  quantity: 'Quantity',
  unitCost: 'Cost per unit',
  totalCost: 'Total cost',
  currency: 'Currency',
  value: 'Value',
}

const MARK_OPTIONS: readonly SelectOption[] = [
  { value: '.', label: '1,234.56' },
  { value: ',', label: '1.234,56' },
]

/** With no mark to go by, the member has to pick one. */
export function markOptions(mark: DecimalMark | null): readonly SelectOption[] {
  return mark === null ? [{ value: '', label: 'Pick one' }, ...MARK_OPTIONS] : MARK_OPTIONS
}

export const PICK_A_MARK =
  'Some figures can be read two ways: 1.500 is a thousand and a half, or one and a half. Pick how numbers look in this list, then check again.'

export const PROBLEM_TEXT: Record<ImportProblem, string> = {
  'no-name': 'This row has no name and no symbol.',
  kind: 'The kind could not be read.',
  quantity: 'The quantity is missing or could not be read.',
  cost: 'The cost could not be read, or its currency is not supported.',
  value: 'A holding without a symbol needs a value in a supported currency.',
  'debt-with-symbol': 'A debt has no symbol. Leave the symbol empty.',
  repeated: 'Another row is the same holding. Leave one out, or join them in the file.',
  ambiguous: 'Two holdings in this account match this row. Edit the right one by hand.',
  symbol: 'No price source knows this symbol. Many need an exchange ending, such as VWCE.DE.',
}

export const EMPTY_LIST = 'Choose a file or paste a list with one holding on each row.'

export const TOO_LONG = 'That file is too large for a list of holdings.'

export const NOT_TEXT =
  'That is not a CSV file. In Excel or Google Sheets, save the sheet as CSV first.'

export const NOTHING_CHOSEN = 'Every row is left out. Tick at least one to import it.'

export function tooManyRows(count: number): string {
  return `That list has ${count} rows, and one import takes ${MAX_IMPORT_ROWS}. Split it into smaller files.`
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
  /** Null when the list does not say, or says it in words that were not recognised. */
  readonly kind: HoldingKind | null
  /** The same before the member picked another, to tell a pick from a reading that was shown. */
  readonly readKind: HoldingKind | null
  readonly included: boolean
}

export interface ReadList {
  /** The mark the list itself points to, which the member may overrule. */
  readonly guessedMark: DecimalMark | null
  readonly draft: ImportDraft
  readonly headers: readonly string[]
  readonly rows: readonly ImportRowDraft[]
  /** The rows to import, in the shape the ledger takes. */
  readonly sent: readonly Record<string, unknown>[]
}

const NOT_LISTED = ''

const columnName = (field: ImportField): string => `column.${field}`

export const symbolName = (at: number): string => `symbol.${at}`

export const kindName = (at: number): string => `kind.${at}`

export const readKindName = (at: number): string => `readKind.${at}`

export const IMPORT_KIND_OPTIONS: readonly SelectOption[] = [
  { value: NOT_LISTED, label: 'Kind not given' },
  ...HOLDING_KINDS.map((kind) => ({ value: kind, label: HOLDING_KIND_LABELS[kind] })),
]

function columnsIn(form: FormData): ImportColumns {
  const columns: Partial<Record<ImportField, number>> = {}
  for (const field of IMPORT_FIELDS) {
    const picked = textOf(form, columnName(field))
    if (/^\d+$/u.test(picked)) {
      columns[field] = Number(picked)
    }
  }
  return columns
}

const kindOf = (value: unknown): HoldingKind | null =>
  HOLDING_KINDS.find((kind) => kind === value) ?? null

const TOTAL_ROW = /^(?:grand |sub)?total\b/iu

function readRows(form: FormData, table: ImportTable, draft: ImportDraft, checked: boolean) {
  const included = new Set(form.getAll('include').map(String))
  // What is on the page belongs to the column it was read from. Another column starts over.
  const sameColumn = (field: 'symbol' | 'kind') =>
    checked && textOf(form, `${field}Column`) === String(draft.columns[field] ?? '')
  const symbolsTyped = sameColumn('symbol')
  const kindsPicked = sameColumn('kind')
  return table.rows.map((row, at) => {
    const symbol = symbolsTyped ? textOf(form, symbolName(at)) : undefined
    const listed = importRowFrom(row, table.headers, draft, symbol)
    const readKind = kindOf(listed['kind'])
    // Only a pick stays: what the page showed is read again, since it depends on the symbol.
    const picked =
      kindsPicked && textOf(form, kindName(at)) !== textOf(form, readKindName(at))
        ? kindOf(textOf(form, kindName(at)))
        : readKind
    const read = { ...listed, kind: picked }
    const name = String(listed['name'] || listed['symbol'])
    return {
      read,
      row: {
        at,
        name,
        symbol: String(listed['symbol']),
        kind: picked,
        readKind,
        included: checked
          ? included.has(String(at))
          : listed['symbol'] !== '' || !TOTAL_ROW.test(name),
      },
    }
  })
}

/** The mark the member chose. The page's own guess is made again, with the columns as they are. */
function pickedMark(form: FormData): DecimalMark | null {
  const mark = textOf(form, 'decimalMark')
  return (mark === ',' || mark === '.') && mark !== textOf(form, 'guessedMark') ? mark : null
}

/** Reads the list the form carries. A list seen for the first time is read by its headings. */
export function readList(form: FormData, text: string, fallback: CurrencyCode): ReadList {
  const table = readImportTable(text)
  const checked = form.has('symbolColumn')
  const columns = checked ? columnsIn(form) : guessColumns(table.headers)
  const draft: ImportDraft = {
    text,
    account: textOf(form, 'account'),
    columns,
    decimalMark: pickedMark(form) ?? guessDecimalMark(table, columns),
    currency: currencyOf(form, 'currency') ?? guessCurrency(table.headers, fallback) ?? fallback,
  }
  const rows = readRows(form, table, draft, checked)
  return {
    guessedMark: guessDecimalMark(table, columns),
    draft,
    headers: table.headers,
    rows: rows.map(({ row }) => row),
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
    name: columnName(field),
    label: FIELD_LABELS[field],
    value: String(columns[field] ?? NOT_LISTED),
  }))
}

export function columnOptions(headers: readonly string[]): readonly SelectOption[] {
  return [
    { value: NOT_LISTED, label: 'Not in the list' },
    ...headers.map((label, at) => ({ value: String(at), label })),
  ]
}

/** What the plan comes to, in one sentence. */
export function planSummary(lines: readonly ImportLine[]): string {
  const count = (action: ImportLine['action']) =>
    lines.filter((line) => line.action === action).length
  const parts = [
    [count('create'), 'new holding', 'new holdings'],
    [count('update'), 'change', 'changes'],
    [count('unchanged'), 'already up to date', 'already up to date'],
    [count('problem'), 'row to fix or leave out', 'rows to fix or leave out'],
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
    ? `Imported ${counted(count, 'holding', 'holdings')}. New prices are on their way.`
    : null
}
