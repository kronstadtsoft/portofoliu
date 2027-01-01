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

/**
 * The symbol of a row. What the list writes counts, unless the member gave the same one with its
 * market before: one ISIN can be held on two markets, and each row says which one it is of.
 */
export const symbolKnown = (
  { symbols }: ImportMemory,
  isin: string | null,
  written: string,
): string => {
  const known = symbols[isin ?? '']
  return known !== undefined &&
    (written === '' || known.toUpperCase().startsWith(`${written.toUpperCase()}.`))
    ? known
    : written
}

/** A row that was saved: the symbol in the list, and the one of its holding. */
export interface NamedSecurity {
  readonly isin: string | null
  readonly written: string
  readonly symbol: string
}

/**
 * The symbols a saved list teaches. One that the list writes itself never replaces what is known,
 * and an ISIN with several symbols teaches nothing.
 */
export const learntSymbols = (
  { symbols }: ImportMemory,
  rows: readonly NamedSecurity[],
): Readonly<Record<string, string>> => {
  const found = new Map<string, Set<string>>()
  for (const { isin, written, symbol } of rows) {
    if (isin !== null && symbol !== '' && (written !== symbol || symbols[isin] === undefined)) {
      found.set(isin, (found.get(isin) ?? new Set()).add(symbol))
    }
  }
  return Object.fromEntries(
    [...found].flatMap(([isin, [symbol, other]]) =>
      symbol === undefined || other !== undefined ? [] : [[isin, symbol]],
    ),
  )
}

/** What the member can choose about a list beside its columns. */
type LayoutChoices = Pick<ImportLayout, 'currency' | 'decimalMark' | 'dayOrder'>

/** Whether two readings take the same fields from the same places. */
export const sameColumns = (
  left: Readonly<Partial<Record<string, number>>>,
  right: Readonly<Partial<Record<string, number>>>,
): boolean => {
  const fields = new Set([...Object.keys(left), ...Object.keys(right)])
  return [...fields].every((field) => left[field] === right[field])
}

interface Read {
  readonly columns: Readonly<Partial<Record<string, number>>>
  readonly choices: { readonly [Name in keyof LayoutChoices]: LayoutChoices[Name] | null }
}

/**
 * How a list was read, as far as the app would not read it so by itself. A choice made before
 * stays when this list happens to point to the same: the next one may not.
 */
export const learntLayout = (
  memory: ImportMemory,
  { list, headers }: { readonly list: ListKind; readonly headers: string | null },
  read: Read,
  guess: Read,
): Pick<LearntImport, 'layout' | 'guessed'> => {
  if (headers === null) {
    return { layout: null, guessed: true }
  }
  const before = layoutFor(memory, list, headers)
  const overGuess = <Name extends keyof LayoutChoices>(name: Name) => {
    const chosen = read.choices[name] ?? null
    return chosen === null || chosen === guess.choices[name] ? undefined : chosen
  }
  // A list that shows its mark or its order of days wins over what was chosen before, which then
  // stays for one that does not. The currency chosen before wins, so another is a new choice.
  const sameCurrency = read.choices.currency === before?.currency ? before?.currency : undefined
  const currency = overGuess('currency') ?? sameCurrency
  const decimalMark = overGuess('decimalMark') ?? before?.decimalMark
  const dayOrder = overGuess('dayOrder') ?? before?.dayOrder
  const choices: LayoutChoices = {
    ...(currency === undefined ? {} : { currency }),
    ...(decimalMark === undefined ? {} : { decimalMark }),
    ...(dayOrder === undefined ? {} : { dayOrder }),
  }
  return {
    layout: { list, headers, columns: columnsOf(read.columns), ...choices },
    guessed: sameColumns(read.columns, guess.columns) && Object.keys(choices).length === 0,
  }
}

/** Whether a list is read otherwise than the app would by itself, because of a layout. */
export const followsLayout = (
  layout: ImportLayout | null,
  { columns, choices }: Read,
  guess: Read,
): boolean =>
  layout !== null &&
  (!sameColumns(columns, guess.columns) ||
    (['currency', 'decimalMark', 'dayOrder'] as const).some(
      (name) => (choices[name] ?? null) !== (guess.choices[name] ?? null),
    ))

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
