import { toCurrencyCode } from './currencies'
import type { DecimalMark } from './decimal'
import { IMPORT_FIELDS, unnamed } from './importTable'
import { isinIn } from './isin'
import { asArray, asRecord } from './json'
import { type DayOrder, TRADE_FIELDS } from './tradeTable'
import type { CurrencyCode } from './types'

/** What kind of list a layout is of. The same headings mean other things in each. */
export type ListKind = 'holdings' | 'trades'

/** How the member had a broker's list read, where that differs from what the app would guess. */
export interface ImportLayout {
  readonly list: ListKind
  /** The headings of the list, which tell one broker's from another's. */
  readonly headers: string
  /** All the columns, by their places. */
  readonly columns: Readonly<Record<string, number>>
  readonly currency?: CurrencyCode
  readonly decimalMark?: DecimalMark
  readonly dayOrder?: DayOrder
}

/** What earlier imports taught about the lists of this member. */
export interface ImportMemory {
  /** The latest first. */
  readonly layouts: readonly ImportLayout[]
  /** The symbol the member gave to each ISIN. */
  readonly symbols: Readonly<Record<string, string>>
}

export const NO_IMPORT_MEMORY: ImportMemory = { layouts: [], symbols: {} }

const MAX_LAYOUTS = 30

const MAX_SYMBOLS = 1000

const MAX_HEADERS_LENGTH = 2000

const MAX_SYMBOL_LENGTH = 32

const COLUMN_FIELDS: ReadonlySet<string> = new Set([...IMPORT_FIELDS, ...TRADE_FIELDS])

const columnsOf = (value: unknown): Readonly<Record<string, number>> =>
  Object.fromEntries(
    Object.entries(asRecord(value) ?? {}).filter(
      (entry): entry is [string, number] =>
        COLUMN_FIELDS.has(entry[0]) && Number.isSafeInteger(entry[1]) && Number(entry[1]) >= 0,
    ),
  )

const layoutOf = (value: unknown): readonly ImportLayout[] => {
  const record = asRecord(value)
  const list = record?.['list']
  const headers = record?.['headers']
  if ((list !== 'holdings' && list !== 'trades') || typeof headers !== 'string') {
    return []
  }
  const currency = toCurrencyCode(String(record?.['currency'] ?? ''))
  const mark = record?.['decimalMark']
  const order = record?.['dayOrder']
  return [
    {
      list,
      headers,
      columns: columnsOf(record?.['columns']),
      ...(currency === undefined ? {} : { currency }),
      ...(mark === ',' || mark === '.' ? { decimalMark: mark } : {}),
      ...(order === 'day-first' || order === 'month-first' ? { dayOrder: order } : {}),
    },
  ]
}

/** The memory as stored, without anything in it that cannot be used. */
export const readImportMemory = (value: unknown): ImportMemory => {
  const record = asRecord(value)
  return {
    layouts: (asArray(record?.['layouts']) ?? []).flatMap(layoutOf).slice(0, MAX_LAYOUTS),
    symbols: Object.fromEntries(
      Object.entries(asRecord(record?.['symbols']) ?? {})
        .filter(
          (entry): entry is [string, string] =>
            isinIn(entry[0]) === entry[0] &&
            typeof entry[1] === 'string' &&
            entry[1] !== '' &&
            entry[1].length <= MAX_SYMBOL_LENGTH,
        )
        .slice(-MAX_SYMBOLS),
    ),
  }
}

/** One text for the headings of a list, or null when they cannot tell it from others. */
export const headersKey = (headers: readonly string[]): string | null => {
  const key = JSON.stringify(headers)
  return headers.some((heading, at) => heading !== unnamed(at)) && key.length <= MAX_HEADERS_LENGTH
    ? key
    : null
}

const sameLayout = (layout: ImportLayout, { list, headers }: ImportLayout): boolean =>
  layout.list === list && layout.headers === headers

/** What one saved import taught. */
export interface LearntImport {
  /** How the list was read. Null when its headings cannot tell it from others. */
  readonly layout: ImportLayout | null
  /** That is just what the app guesses by itself, so there is nothing to remember. */
  readonly guessed: boolean
  readonly symbols: Readonly<Record<string, string>>
}

/** The memory with what was learnt, or null when that changes nothing. */
export const learnImport = (
  memory: ImportMemory,
  { layout, guessed, symbols }: LearntImport,
): ImportMemory | null => {
  const others =
    layout === null ? memory.layouts : memory.layouts.filter((known) => !sameLayout(known, layout))
  const next = readImportMemory({
    layouts: layout === null || guessed ? others : [layout, ...others],
    symbols: { ...memory.symbols, ...symbols },
  })
  return JSON.stringify(next) === JSON.stringify(memory) ? null : next
}

export const layoutFor = (
  { layouts }: ImportMemory,
  list: ListKind,
  headers: string | null,
): ImportLayout | null =>
  layouts.find((layout) => layout.list === list && layout.headers === headers) ?? null
