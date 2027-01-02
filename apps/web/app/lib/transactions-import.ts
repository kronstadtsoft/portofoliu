import {
  asFiniteNumber,
  type CurrencyCode,
  type DayOrder,
  type DecimalMark,
  feesNotAdded,
  folded,
  followsLayout,
  guessCurrency,
  guessDayOrder,
  guessSigns,
  guessTradeColumns,
  guessTradeMark,
  type HistoryInstrument,
  type HistoryRow,
  headersKey,
  historyColumnField,
  historyCounts,
  historyHoldingField,
  historyKeyOf,
  type ImportLayout,
  type ImportMemory,
  type LearntImport,
  LIABILITY_KIND,
  layoutFor,
  learntLayout,
  learntSymbols,
  MAX_TRADE_ROWS,
  MS_PER_DAY,
  NO_IMPORT_MEMORY,
  type PlannedRow,
  readTradeTable,
  symbolKnown,
  TRADE_FIELDS,
  type TradeColumns,
  type TradeField,
  type TradeReading,
  type TradeRow,
  type TradeRowProblem,
  tradeRowFrom,
  utcDay,
  withSharedIsin,
} from '@portfolio/shared'
import { counted, phrase, t } from '../i18n/text'
import type { HoldingDoc } from './cms-docs.server'
import { type ColumnSelect, NOT_LISTED, withIsin } from './holdings-import'
import { currencyOf, HELD_DIRECTLY, textOf } from './ledger-fields'
import {
  answerAt,
  draftIdOf,
  type ListedInstrument,
  type NewHolding,
  newHoldingsIn,
} from './new-holdings'
import type { SelectOption } from './select-options'

const FIELD_LABELS: Record<TradeField, string> = {
  date: phrase('Date'),
  type: phrase('Type'),
  name: phrase('Name'),
  symbol: phrase('Symbol'),
  isin: phrase('ISIN'),
  quantity: phrase('Quantity'),
  price: phrase('Price per unit'),
  amount: phrase('Total amount'),
  fee: phrase('Fee to add'),
  currency: phrase('Currency'),
}

export const ROW_PROBLEM_TEXT: Record<TradeRowProblem, string> = {
  type: phrase('Not a purchase, sale, dividend, interest or fee.'),
  date: phrase('The date could not be read, or has not come yet.'),
  quantity: phrase('The quantity is missing or could not be read.'),
  amount: phrase('The amount is missing or could not be read.'),
  currency: phrase('The currency is not supported, or the fee is in another one.'),
  'tax-of-income': phrase('Tax, counted with the dividend or interest it was kept back from.'),
}

export const EMPTY_HISTORY = phrase(
  'Choose a file or paste a list with one transaction on each row.',
)

export const READ_AGAIN = phrase(
  'Nothing was saved yet, because the list is read in another way since the last check. These are the rows as they are now.',
)

export const NOTHING_TO_SAVE = phrase('Every row is left out. Tick at least one to import it.')

export const ALL_RECORDED = phrase('There is nothing new to save in this list.')

export function tooManyTrades(count: number): string {
  return t(
    'That list has {count} rows, and one import takes {MAX_TRADE_ROWS}. Split it into smaller files, the oldest first.',
    { count, MAX_TRADE_ROWS },
  )
}

export const PICK_AN_ORDER = phrase(
  'Some dates can be read two ways: 03/04/2025 is in April or in March. Pick how dates look in this list, then check again.',
)

const ORDER_OPTIONS: readonly SelectOption[] = [
  { value: 'day-first', label: phrase('Day first: 31/12/2025') },
  { value: 'month-first', label: phrase('Month first: 12/31/2025') },
]

export function orderOptions(order: DayOrder | null): readonly SelectOption[] {
  return order === null ? [{ value: '', label: t('Pick one') }, ...ORDER_OPTIONS] : ORDER_OPTIONS
}

export interface ReadHistory {
  readonly text: string
  readonly reading: TradeReading
  /** What the list itself points to, which the member may overrule. */
  readonly guessedMark: DecimalMark | null
  readonly guessedOrder: DayOrder | null
  /** Read the way the member had a list with the same headings read before. */
  readonly remembered: boolean
  /** What to remember once the list is saved. */
  readonly learnt: LearntImport
  readonly headers: readonly string[]
  /** Columns of fees or taxes that may be missing from the amounts. */
  readonly feesNotAdded: readonly string[]
  readonly instruments: readonly ListedInstrument[]
  /** What the ledger does not have and the trades lead to, on a page that can add it. */
  readonly newHoldings: readonly NewHolding[]
  readonly rows: readonly HistoryRow[]
}

/** The columns the rows and their holdings were read from, so that other ones start over. */
export const readFrom = ({ type, date, name, symbol, isin }: TradeColumns): string =>
  [type, date, name, symbol, isin].map((column) => column ?? '').join('.')

const isinReadFrom = (from: string): number | undefined => {
  const column = from.split('.')[4] ?? ''
  return column === '' ? undefined : asFiniteNumber(Number(column))
}

function columnsIn(form: FormData): TradeColumns {
  const columns: Partial<Record<TradeField, number>> = {}
  for (const field of TRADE_FIELDS) {
    const picked = textOf(form, historyColumnField(field))
    if (/^\d+$/u.test(picked)) {
      columns[field] = Number(picked)
    }
  }
  return columns
}

/** What the member chose over the page's own guess, which is made again with the columns. */
const picked = <Choice extends string>(
  form: FormData,
  name: string,
  guessed: string,
  choices: readonly Choice[],
): Choice | undefined => {
  const value = textOf(form, name)
  return value === textOf(form, guessed) ? undefined : choices.find((choice) => choice === value)
}

// The endings of the price feed. Not every ending is one: BRK.A and BRK.B are two shares.
const MARKET_ENDING =
  /\.(?:as|ax|be|bd|br|co|de|du|f|hk|he|hm|ir|is|l|ls|mc|mi|mu|ol|pa|pr|ro|sg|st|sw|to|v|vi|wa)$/u

// Shorter symbols stand for different companies on different markets: T is AT&T, and T.TO Telus.
const SURE_LENGTH = 3

type Match = (holding: HoldingDoc) => boolean

/** The surest match first: the symbol, the symbol without its market, then the name. */
function matchesOf({ symbol: typed, name: named }: Pick<TradeRow, 'symbol' | 'name'>) {
  const symbol = folded(typed).trim()
  const name = folded(named).trim()
  const bare = symbol.replace(MARKET_ENDING, '')
  const symbolOf = (holding: HoldingDoc) => folded(holding.symbol ?? '')
  const matches: readonly Match[] = [
    ...(symbol === ''
      ? []
      : [
          (holding: HoldingDoc) => symbolOf(holding) === symbol,
          // One of the two has to leave the market out: VOD.L and VOD.DE are priced apart.
          (holding: HoldingDoc) =>
            symbolOf(holding).replace(MARKET_ENDING, '') === bare &&
            (symbolOf(holding) === bare || symbol === bare) &&
            (bare.length >= SURE_LENGTH || folded(holding.name).trim() === name),
        ]),
    (holding) =>
      name !== '' &&
      folded(holding.name).trim() === name &&
      (symbol === '' || symbolOf(holding) === ''),
  ]
  return matches
}

/** The one holding a row is of, open ones first, or null when there is none or several. */
function holdingFor(
  holdings: readonly HoldingDoc[],
  row: Pick<TradeRow, 'symbol' | 'name'>,
): number | null {
  for (const matches of matchesOf(row)) {
    const found = holdings.filter(matches)
    const open = found.filter((holding) => holding.closedAt === null)
    const [first, second] = open.length > 0 ? open : found
    if (first !== undefined && second === undefined) {
      return first.id
    }
  }
  return null
}

/** Whether the ledger has anything that a row can be of. */
const isLikeOne =
  (holdings: readonly HoldingDoc[], { symbols }: ImportMemory) =>
  ({ symbol, name, isin }: Pick<TradeRow, 'symbol' | 'name' | 'isin'>): boolean => {
    const given = symbols[isin ?? '']
    return (
      matchesOf({ symbol, name }).some((matches) => holdings.some(matches)) ||
      (given !== undefined && holdings.some((holding) => holding.symbol === given))
    )
  }

/** The holding of a row, except by a name that the list gives to several securities. */
const holdingFinder = (rows: readonly TradeRow[]) => {
  const isins = new Map<string, Set<string>>()
  for (const { name, isin } of rows) {
    if (isin !== null) {
      isins.set(folded(name), (isins.get(folded(name)) ?? new Set()).add(isin))
    }
  }
  return (
    holdings: readonly HoldingDoc[],
    { symbol, name }: Pick<TradeRow, 'symbol' | 'name'>,
  ): number | null =>
    holdingFor(holdings, { symbol, name: (isins.get(folded(name))?.size ?? 0) > 1 ? '' : name })
}

function instrumentsIn(
  rows: readonly TradeRow[],
  find: (row: TradeRow) => number | null,
): readonly HistoryInstrument[] {
  const named = new Map<string, TradeRow[]>()
  for (const row of rows) {
    const key = historyKeyOf(row)
    if (typeof row.read === 'object') {
      named.set(key, [...(named.get(key) ?? []), row])
    }
  }
  return [...named].flatMap(([key, own]) => {
    const [first] = own
    return first === undefined
      ? []
      : [
          {
            key,
            label:
              [...new Set([first.symbol, first.name, first.isin])].filter(Boolean).join(' · ') ||
              t('Rows without a name'),
            rows: own.length,
            holdingId: find(first),
          },
        ]
  })
}

/**
 * Reads the list the form carries. A list seen for the first time is read the way the member had
 * one with the same headings read, and otherwise by its headings.
 */
export function readHistory(
  form: FormData,
  text: string,
  fallback: CurrencyCode,
  ledger: readonly HoldingDoc[],
  memory: ImportMemory = NO_IMPORT_MEMORY,
): ReadHistory {
  const holdings = ledger.filter((holding) => holding.kind !== LIABILITY_KIND)
  const table = readTradeTable(text)
  const checked = form.has('readFrom')
  const headers = headersKey(table.headers)
  const layout: ImportLayout | null = checked ? null : layoutFor(memory, 'trades', headers)
  const guessed = guessTradeColumns(table)
  const guessedCurrency = guessCurrency(table.headers, fallback) ?? fallback
  const sent = columnsIn(form)
  const columns: TradeColumns = checked
    ? form.has(historyColumnField('isin'))
      ? sent
      : // An older phone app, which sends this column back only in what the rows were read from.
        withIsin(sent, isinReadFrom(textOf(form, 'readFrom')))
    : layout === null
      ? guessed
      : layout.columns
  const guessedMark = guessTradeMark(table, columns)
  const guessedOrder = guessDayOrder(table, columns)
  const decimalMark =
    picked<DecimalMark>(form, 'decimalMark', 'guessedMark', ['.', ',']) ??
    guessedMark ??
    layout?.decimalMark ??
    null
  const reading: TradeReading = {
    columns,
    decimalMark,
    signs: guessSigns(table, columns, decimalMark),
    dayOrder:
      picked<DayOrder>(form, 'dayOrder', 'guessedOrder', ['day-first', 'month-first']) ??
      guessedOrder ??
      layout?.dayOrder ??
      null,
    currency: currencyOf(form, 'currency') ?? layout?.currency ?? guessedCurrency,
  }
  const tomorrow = utcDay(Date.now() + MS_PER_DAY)
  const listedRows = withSharedIsin(
    table.rows.map((row) => tradeRowFrom(row, table.headers, reading)),
  )
  const read = listedRows.map((listed): TradeRow => {
    const trade = { ...listed, symbol: symbolKnown(memory, listed.isin, listed.symbol) }
    return typeof trade.read === 'object' && trade.read.day > tomorrow
      ? { ...trade, read: 'date' }
      : trade
  })
  // Which rows can be read decides which instruments there are, and so the place of each.
  const same = checked && textOf(form, 'readFrom') === readFrom(columns)
  const keys = form.getAll('instrument').map(String)
  const account = textOf(form, 'account')
  const inAccount = holdings.filter(
    ({ accountId }) => String(accountId ?? HELD_DIRECTLY) === account,
  )
  const findHolding = holdingFinder(read)
  const instruments = instrumentsIn(read, (row) => findHolding(holdings, row)).map(
    (instrument, place): ListedInstrument => {
      const was = same ? keys.indexOf(instrument.key) : -1
      if (was === -1) {
        return { ...instrument, place, was }
      }
      const id = Number(textOf(form, historyHoldingField(was)))
      const chosen = holdings.find((holding) => holding.id === id)?.id ?? null
      const answer = answerAt(form, was)
      const first = read.find((row) => historyKeyOf(row) === instrument.key)
      return {
        ...instrument,
        place,
        was,
        holdingId:
          chosen === null && answer?.adding === true && !answer.alike && first !== undefined
            ? // It can be there by now, added by a save that did not finish.
              findHolding(inAccount, { ...first, symbol: answer.symbol })
            : chosen,
      }
    },
  )
  // While it is not known which ones are added, each goes by the id it would have.
  const drafted = new Map(
    instruments.map(({ key, holdingId, place }) => [key, holdingId ?? draftIdOf(place)]),
  )
  // Only a row the page offered can have been left out. One that is readable by now is new.
  const offered = new Set(form.getAll('offered').map(String))
  const included = new Set(form.getAll('include').map(String))
  const draft = read.map(
    (row, at): HistoryRow => ({
      ...row,
      at,
      holdingId: drafted.get(historyKeyOf(row)) ?? null,
      included:
        typeof row.read === 'object' &&
        (!(same && offered.has(String(at))) || included.has(String(at))),
    }),
  )
  const newHoldings = newHoldingsIn(form, {
    rows: draft,
    instruments,
    isHeld: isLikeOne(holdings, memory),
  })
  const added = new Map(
    newHoldings.flatMap(({ place, symbol, adding }) =>
      adding ? [[draftIdOf(place), symbol] as const] : [],
    ),
  )
  const rows = draft.map((row) =>
    row.holdingId === null || row.holdingId >= 0 || added.has(row.holdingId)
      ? row
      : { ...row, holdingId: null },
  )
  const { currency, dayOrder } = reading
  const symbols = new Map([...holdings.map(({ id, symbol }) => [id, symbol] as const), ...added])
  const asRead = { columns, choices: { currency, decimalMark, dayOrder } }
  const guess = {
    columns: guessed,
    choices: { currency: guessedCurrency, decimalMark: guessedMark, dayOrder: guessedOrder },
  }
  const learnt: LearntImport = {
    ...learntLayout(memory, { list: 'trades', headers }, asRead, guess),
    symbols: learntSymbols(
      memory,
      rows
        .filter((row) => row.included)
        .map(({ isin, symbol, holdingId }) => ({
          isin,
          written: symbol.toUpperCase(),
          symbol: symbols.get(holdingId ?? 0) ?? '',
        })),
    ),
  }
  return {
    text,
    reading,
    guessedMark,
    guessedOrder,
    remembered: followsLayout(layout, asRead, guess),
    learnt,
    headers: table.headers,
    feesNotAdded: feesNotAdded(table, columns),
    instruments,
    newHoldings,
    rows,
  }
}

export function historySelects({ reading }: ReadHistory): readonly ColumnSelect[] {
  return TRADE_FIELDS.map((field) => ({
    name: historyColumnField(field),
    label: FIELD_LABELS[field],
    value: String(reading.columns[field] ?? NOT_LISTED),
  }))
}

/** `blocked` counts the new rows whose holding cannot be added as it stands. */
export function historySummary(rows: readonly PlannedRow[], blocked = 0): string {
  const counts = historyCounts(rows)
  const parts = [
    [counts.fresh - blocked, phrase('new transaction'), phrase('new transactions')],
    [
      blocked,
      phrase('row whose holding cannot be added yet'),
      phrase('rows whose holdings cannot be added yet'),
    ],
    [counts.recorded, phrase('already recorded'), phrase('already recorded')],
    [counts.noHolding, phrase('row without a holding'), phrase('rows without a holding')],
    [counts.unreadable, phrase('row that is not imported'), phrase('rows that are not imported')],
    [counts.leftOut, phrase('row left out'), phrase('rows left out')],
  ] as const
  return parts
    .filter(([total]) => total > 0)
    .map(([total, one, many]) => counted(total, one, many))
    .join(', ')
}

/** The message Transactions shows after an import, from the count in its address. */
export function importedTradesNotice(params: URLSearchParams): string | null {
  const count = Number(params.get('imported'))
  return params.has('imported') && Number.isSafeInteger(count) && count > 0
    ? t('Imported {count}. The holdings you already had were not changed.', {
        count: counted(count, 'transaction', 'transactions'),
      })
    : null
}

const ESSENTIAL = 100

/** How well a sheet fits the import of a history, to find the right one in a file with several. */
export function fitsHistory(text: string): number {
  const columns = guessTradeColumns(readTradeTable(text))
  const isDated = columns.date !== undefined
  const isPaid = columns.amount !== undefined || columns.price !== undefined
  const says = columns.type !== undefined || columns.quantity !== undefined
  return Object.keys(columns).length + (isDated && isPaid && says ? ESSENTIAL : 0)
}

export const historyNameColumn = (headings: readonly string[]): number | undefined =>
  guessTradeColumns({ headers: headings, rows: [] }).name
