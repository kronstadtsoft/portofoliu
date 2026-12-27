import {
  type CurrencyCode,
  type DayOrder,
  type DecimalMark,
  feesNotAdded,
  folded,
  guessCurrency,
  guessDayOrder,
  guessSigns,
  guessTradeColumns,
  guessTradeMark,
  type HistoryInstrument,
  type HistoryRowState,
  historyColumnField,
  historyCounts,
  historyHoldingField,
  type LedgerTransaction,
  LIABILITY_KIND,
  MS_PER_DAY,
  type ReadTrade,
  readTradeTable,
  sha256Hex,
  TRADE_FIELDS,
  type TradeColumns,
  type TradeField,
  type TradeReading,
  type TradeRow,
  type TradeRowProblem,
  tradeRowFrom,
  utcDay,
} from '@portfolio/shared'
import type { HoldingDoc } from './cms-docs.server'
import { counted } from './formats'
import { type ColumnSelect, NOT_LISTED } from './holdings-import'
import { currencyOf, textOf } from './ledger-fields'
import type { SelectOption } from './select-options'

/** As many as one save can record while the member waits. */
export const MAX_TRADE_ROWS = 500

const FIELD_LABELS: Record<TradeField, string> = {
  date: 'Date',
  type: 'Type',
  name: 'Name',
  symbol: 'Symbol',
  quantity: 'Quantity',
  price: 'Price per unit',
  amount: 'Total amount',
  fee: 'Fee to add',
  currency: 'Currency',
}

export const ROW_PROBLEM_TEXT: Record<TradeRowProblem, string> = {
  type: 'Not a purchase, sale, dividend, interest or fee.',
  date: 'The date could not be read, or has not come yet.',
  quantity: 'The quantity is missing or could not be read.',
  amount: 'The amount is missing or could not be read.',
  currency: 'The currency is not supported, or the fee is in another one.',
}

export const EMPTY_HISTORY = 'Choose a file or paste a list with one transaction on each row.'

export const READ_AGAIN =
  'Nothing was saved yet, because the list is read in another way since the last check. These are the rows as they are now.'

export const NOTHING_TO_SAVE = 'Every row is left out. Tick at least one to import it.'

export const ALL_RECORDED = 'There is nothing new to save in this list.'

export function tooManyTrades(count: number): string {
  return `That list has ${count} rows, and one import takes ${MAX_TRADE_ROWS}. Split it into smaller files, the oldest first.`
}

export const PICK_AN_ORDER =
  'Some dates can be read two ways: 03/04/2025 is in April or in March. Pick how dates look in this list, then check again.'

const ORDER_OPTIONS: readonly SelectOption[] = [
  { value: 'day-first', label: 'Day first: 31/12/2025' },
  { value: 'month-first', label: 'Month first: 12/31/2025' },
]

export function orderOptions(order: DayOrder | null): readonly SelectOption[] {
  return order === null ? [{ value: '', label: 'Pick one' }, ...ORDER_OPTIONS] : ORDER_OPTIONS
}

export interface HistoryRow extends TradeRow {
  /** The place of the row in the list, from 0. */
  readonly at: number
  readonly included: boolean
  readonly holdingId: number | null
}

export interface ReadHistory {
  readonly text: string
  readonly reading: TradeReading
  /** What the list itself points to, which the member may overrule. */
  readonly guessedMark: DecimalMark | null
  readonly guessedOrder: DayOrder | null
  readonly headers: readonly string[]
  /** Columns of fees or taxes that may be missing from the amounts. */
  readonly feesNotAdded: readonly string[]
  readonly instruments: readonly HistoryInstrument[]
  readonly rows: readonly HistoryRow[]
}

/** The columns the rows and their holdings were read from, so that other ones start over. */
export const readFrom = ({ type, date, name, symbol }: TradeColumns): string =>
  [type, date, name, symbol].map((column) => column ?? '').join('.')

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

const keyOf = ({ symbol, name }: TradeRow): string => folded(symbol || name).trim()

// The endings of the price feed. Not every ending is one: BRK.A and BRK.B are two shares.
const MARKET_ENDING =
  /\.(?:as|ax|be|bd|br|co|de|du|f|hk|he|hm|ir|is|l|ls|mc|mi|mu|ol|pa|pr|ro|sg|st|sw|to|v|vi|wa)$/u

// Shorter symbols stand for different companies on different markets: T is AT&T, and T.TO Telus.
const SURE_LENGTH = 3

/** The one holding this passes for, open ones first, or null when there is none or several. */
const onlyOne = (
  holdings: readonly HoldingDoc[],
  matches: (holding: HoldingDoc) => boolean,
): number | null => {
  const found = holdings.filter(matches)
  const open = found.filter((holding) => holding.closedAt === null)
  const [first, second] = open.length > 0 ? open : found
  return first === undefined || second !== undefined ? null : first.id
}

/** The surest match first: the symbol, the symbol without its market, then the name. */
function holdingFor(holdings: readonly HoldingDoc[], row: TradeRow): number | null {
  const symbol = folded(row.symbol).trim()
  const name = folded(row.name).trim()
  const bare = symbol.replace(MARKET_ENDING, '')
  const symbolOf = (holding: HoldingDoc) => folded(holding.symbol ?? '')
  const tries: ((holding: HoldingDoc) => boolean)[] = [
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
  for (const matches of tries) {
    const id = onlyOne(holdings, matches)
    if (id !== null) {
      return id
    }
  }
  return null
}

function instrumentsIn(
  rows: readonly TradeRow[],
  holdings: readonly HoldingDoc[],
): readonly HistoryInstrument[] {
  const named = new Map<string, TradeRow[]>()
  for (const row of rows) {
    const key = keyOf(row)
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
              [...new Set([first.symbol, first.name])].filter(Boolean).join(' · ') ||
              'Rows without a name',
            rows: own.length,
            holdingId: holdingFor(holdings, first),
          },
        ]
  })
}

/** Reads the list the form carries. A list seen for the first time is read by its headings. */
export function readHistory(
  form: FormData,
  text: string,
  fallback: CurrencyCode,
  ledger: readonly HoldingDoc[],
): ReadHistory {
  const holdings = ledger.filter((holding) => holding.kind !== LIABILITY_KIND)
  const table = readTradeTable(text)
  const checked = form.has('readFrom')
  const columns = checked ? columnsIn(form) : guessTradeColumns(table)
  const guessedMark = guessTradeMark(table, columns)
  const guessedOrder = guessDayOrder(table, columns)
  const decimalMark =
    picked<DecimalMark>(form, 'decimalMark', 'guessedMark', ['.', ',']) ?? guessedMark
  const reading: TradeReading = {
    columns,
    decimalMark,
    signs: guessSigns(table, columns, decimalMark),
    dayOrder:
      picked<DayOrder>(form, 'dayOrder', 'guessedOrder', ['day-first', 'month-first']) ??
      guessedOrder,
    currency: currencyOf(form, 'currency') ?? guessCurrency(table.headers, fallback) ?? fallback,
  }
  const tomorrow = utcDay(Date.now() + MS_PER_DAY)
  const read = table.rows.map((row): TradeRow => {
    const trade = tradeRowFrom(row, table.headers, reading)
    return typeof trade.read === 'object' && trade.read.day > tomorrow
      ? { ...trade, read: 'date' }
      : trade
  })
  // Which rows can be read decides which instruments there are, and so the place of each.
  const same = checked && textOf(form, 'readFrom') === readFrom(columns)
  const keys = form.getAll('instrument').map(String)
  const instruments = instrumentsIn(read, holdings).map((instrument) => {
    const place = same ? keys.indexOf(instrument.key) : -1
    if (place === -1) {
      return instrument
    }
    const id = Number(textOf(form, historyHoldingField(place)))
    return { ...instrument, holdingId: holdings.find((holding) => holding.id === id)?.id ?? null }
  })
  const held = new Map(instruments.map(({ key, holdingId }) => [key, holdingId]))
  // Only a row the page offered can have been left out. One that is readable by now is new.
  const offered = new Set(form.getAll('offered').map(String))
  const included = new Set(form.getAll('include').map(String))
  return {
    text,
    reading,
    guessedMark,
    guessedOrder,
    headers: table.headers,
    feesNotAdded: feesNotAdded(table, columns),
    instruments,
    rows: read.map((row, at) => ({
      ...row,
      at,
      holdingId: held.get(keyOf(row)) ?? null,
      included:
        typeof row.read === 'object' &&
        (!(same && offered.has(String(at))) || included.has(String(at))),
    })),
  }
}

export function historySelects({ reading }: ReadHistory): readonly ColumnSelect[] {
  return TRADE_FIELDS.map((field) => ({
    name: historyColumnField(field),
    label: FIELD_LABELS[field],
    value: String(reading.columns[field] ?? NOT_LISTED),
  }))
}

export interface PlannedRow extends HistoryRow {
  readonly state: HistoryRowState
}

export interface NewEntry extends ReadTrade {
  readonly at: number
  readonly holdingId: number
}

const sameness = (holdingId: number, entry: ReadTrade): string =>
  [holdingId, entry.type, entry.day, entry.quantity, entry.amount, entry.currency].join('|')

/** The items by a key, in the order in which each key first appears. */
function grouped<T, K>(items: readonly T[], keyFor: (item: T) => K): ReadonlyMap<K, readonly T[]> {
  const groups = new Map<K, T[]>()
  for (const item of items) {
    const group = groups.get(keyFor(item)) ?? []
    group.push(item)
    groups.set(keyFor(item), group)
  }
  return groups
}

interface DatedRow {
  readonly row: HistoryRow
  readonly day: string
}

/** Above zero for rows whose days run forward, and below it when the latest comes first. */
const directionOf = (rows: readonly DatedRow[]): number =>
  rows.reduce((sum, { day }, at) => sum + Math.sign(day.localeCompare(rows[at - 1]?.day ?? day)), 0)

/**
 * The oldest first, because the return reads one day of a holding in the order it was recorded.
 * Trades of one day go by their times. Without times they keep the order of the list, or its
 * reverse when the days run backwards: those of the holding, or of the whole list if the holding
 * has only one day.
 */
function inOrder(rows: readonly HistoryRow[]): readonly HistoryRow[] {
  const dated = rows.flatMap((row) =>
    typeof row.read === 'object' ? [{ row, day: row.read.day }] : [],
  )
  const groups = [...grouped(dated, ({ row }) => row.holdingId ?? keyOf(row)).values()]
  const overall = groups.reduce((sum, group) => sum + directionOf(group), 0)
  return groups
    .flatMap((group) =>
      [
        ...grouped(
          (directionOf(group) || overall) < 0 ? [...group].reverse() : group,
          ({ day }) => day,
        ),
      ].map(([day, own]) => {
        const trades = own.map(({ row }) => row)
        const untimed = trades.some(
          ({ time, read }) => time === null && typeof read === 'object' && read.quantity !== null,
        )
        return {
          day,
          trades: untimed
            ? trades
            : trades.sort((left, right) => (left.time ?? '').localeCompare(right.time ?? '')),
        }
      }),
    )
    .sort((left, right) => left.day.localeCompare(right.day))
    .flatMap(({ trades }) => trades)
}

/**
 * What each row comes to. A row that the ledger already has is not saved again, so a longer list
 * from the same broker adds only what is new. Of two equal rows the one that is saved first counts
 * as recorded first, so that a save that stopped between them goes on with the other.
 */
export function planHistory(
  rows: readonly HistoryRow[],
  recorded: readonly LedgerTransaction[],
): readonly PlannedRow[] {
  const there = new Map<string, number>()
  for (const entry of recorded) {
    const key = sameness(entry.holdingId, entry)
    there.set(key, (there.get(key) ?? 0) + 1)
  }
  const recordedAt = new Set<number>()
  // A twin that was left out was not the one recorded, as long as another could be.
  const inTurn = inOrder(rows)
  for (const { at, read, holdingId } of [
    ...inTurn.filter(({ included }) => included),
    ...inTurn.filter(({ included }) => !included),
  ]) {
    const key = typeof read === 'object' && holdingId !== null ? sameness(holdingId, read) : ''
    const left = there.get(key) ?? 0
    if (left > 0) {
      there.set(key, left - 1)
      recordedAt.add(at)
    }
  }
  const stateOf = ({ at, read, holdingId, included }: HistoryRow): HistoryRowState => {
    if (typeof read === 'string') {
      return read
    }
    if (holdingId === null) {
      return 'no-holding'
    }
    if (recordedAt.has(at)) {
      return 'recorded'
    }
    return included ? 'new' : 'left-out'
  }
  return rows.map((row) => ({ ...row, state: stateOf(row) }))
}

/** The rows to save, in the order to save them. */
export function newEntriesIn(rows: readonly PlannedRow[]): readonly NewEntry[] {
  const fresh = new Set(rows.flatMap(({ at, state }) => (state === 'new' ? [at] : [])))
  return inOrder(rows).flatMap(({ at, read, holdingId }) =>
    fresh.has(at) && typeof read === 'object' && holdingId !== null
      ? [{ ...read, at, holdingId }]
      : [],
  )
}

/** Names what the page shows of each row, so that a save cannot record another reading of it. */
export const readingKey = (rows: readonly HistoryRow[]): Promise<string> =>
  sha256Hex(JSON.stringify(rows.map(({ holdingId, read }) => [holdingId, read])))

export function historySummary(rows: readonly PlannedRow[]): string {
  const counts = historyCounts(rows)
  const parts = [
    [counts.fresh, 'new transaction', 'new transactions'],
    [counts.recorded, 'already recorded', 'already recorded'],
    [counts.noHolding, 'row without a holding', 'rows without a holding'],
    [counts.unreadable, 'row that is not imported', 'rows that are not imported'],
    [counts.leftOut, 'row left out', 'rows left out'],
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
    ? `Imported ${counted(count, 'transaction', 'transactions')}. Your holdings were not changed.`
    : null
}
