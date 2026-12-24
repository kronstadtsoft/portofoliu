import { toCurrencyCode } from './currencies'
import { type DecimalMark, parseDecimal } from './decimal'
import type { CurrencyCode, HoldingKind } from './types'

/** What a column of a broker's or a spreadsheet's list can say about a position. */
const IMPORT_FIELDS = [
  'name',
  'symbol',
  'kind',
  'quantity',
  'unitCost',
  'totalCost',
  'currency',
  'value',
] as const

type ImportField = (typeof IMPORT_FIELDS)[number]

/** The column each field is read from, by its place in the row. */
type ImportColumns = Readonly<Partial<Record<ImportField, number>>>

interface ImportTable {
  readonly headers: readonly string[]
  readonly rows: readonly (readonly string[])[]
}

interface ImportReading {
  readonly columns: ImportColumns
  readonly decimalMark: DecimalMark
  /** The currency of an amount that the list writes without one. */
  readonly currency: CurrencyCode
}

const BYTE_ORDER_MARK = '\uFEFF'

const DELIMITERS = [',', ';', '\t', '|'] as const

/** Reads quoted fields as spreadsheets write them, with a doubled quote for a quote. */
const splitTable = (text: string, delimiter: string): string[][] => {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const endCell = () => {
    row.push(cell.trim())
    cell = ''
  }
  const endRow = () => {
    endCell()
    rows.push(row)
    row = []
  }
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at] ?? ''
    if (quoted) {
      if (char !== '"') {
        cell += char
      } else if (text[at + 1] === '"') {
        cell += char
        at += 1
      } else {
        quoted = false
      }
    } else if (char === '"' && cell.trim() === '') {
      cell = ''
      quoted = true
    } else if (char === delimiter) {
      endCell()
    } else if (char === '\n') {
      endRow()
    } else if (char !== '\r') {
      cell += char
    }
  }
  endRow()
  return rows.filter((cells) => cells.some((value) => value !== ''))
}

const widthOf = (rows: readonly (readonly string[])[]): number =>
  Math.max(0, ...rows.map((row) => row.length))

// The delimiter that gives the most rows of the same width as the row before them.
const bestSplit = (text: string): string[][] => {
  let best: { rows: string[][]; score: number } = { rows: [], score: -1 }
  for (const delimiter of DELIMITERS) {
    const rows = splitTable(text, delimiter)
    const steady = rows.filter(
      (row, index) => row.length > 1 && row.length === (rows[index - 1] ?? row).length,
    )
    const score = steady.length * widthOf(rows)
    if (score > best.score) {
      best = { rows, score }
    }
  }
  return best.rows
}

// In English and Romanian, lower case and without accents. The first entries are the surest.
const HEADINGS: Readonly<Record<ImportField, readonly string[]>> = {
  symbol: ['symbol', 'ticker', 'simbol', 'instrument symbol', 'price-feed symbol'],
  name: [
    'name',
    'product',
    'description',
    'instrument',
    'security',
    'company',
    'nume',
    'denumire',
    'produs',
    'emitent',
    'holding',
  ],
  kind: ['asset class', 'asset category', 'asset type', 'type', 'kind', 'tip', 'clasa de active'],
  quantity: [
    'quantity',
    'shares',
    'units',
    'position',
    'qty',
    'no. of shares',
    'number of shares',
    'cantitate',
    'unitati',
    'actiuni',
    'numar actiuni',
    'amount',
    'volume',
    'volum',
  ],
  unitCost: [
    'average price',
    'avg price',
    'average cost',
    'avg cost',
    'average open price',
    'average buy price',
    'purchase price',
    'buy price',
    'open price',
    'cost price',
    'costbasisprice',
    'cost basis price',
    'pret mediu',
    'pret mediu de achizitie',
    'pret de achizitie',
    'pret achizitie',
    'pret cumparare',
  ],
  totalCost: [
    'cost basis',
    'total cost',
    'costbasismoney',
    'cost basis money',
    'cost',
    'book cost',
    'book value',
    'invested',
    'invested value',
    'amount invested',
    'purchase value',
    'cost total',
    'valoare achizitie',
    'valoare de achizitie',
    'suma investita',
  ],
  currency: ['currency', 'currencyprimary', 'ccy', 'cost currency', 'moneda', 'valuta'],
  value: [
    'market value',
    'current value',
    'value',
    'position value',
    'positionvalue',
    'total value',
    'balance',
    'valoare',
    'valoare de piata',
    'valoare curenta',
    'sold',
  ],
}

const plain = (text: string): string =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/gu, ' ').trim()

/** The columns a heading row names, each field and each column used once. */
const guessColumns = (headers: readonly string[]): ImportColumns => {
  const names = headers.map(plain)
  const found: Partial<Record<ImportField, number>> = {}
  const used = new Set<number>()
  const claim = (matches: (heading: string, wanted: string) => boolean) => {
    for (const field of ['symbol', 'unitCost', 'totalCost', ...IMPORT_FIELDS] as const) {
      if (found[field] !== undefined) {
        continue
      }
      for (const wanted of HEADINGS[field]) {
        const at = names.findIndex((name, index) => !used.has(index) && matches(name, wanted))
        if (at !== -1) {
          found[field] = at
          used.add(at)
          break
        }
      }
    }
  }
  claim((name, wanted) => name === wanted)
  // A heading often carries more, as in `Average price (EUR)` or `Symbol/ISIN`.
  claim((name, wanted) => wanted.length > 3 && new RegExp(`^${wanted}\\b`, 'u').test(name))
  return found
}

const HEADING_ROWS_SEARCHED = 20

const hasNumber = (row: readonly string[]): boolean =>
  row.some((cell) => cell !== '' && parseDecimal(cell).kind === 'number')

/** Reads a list pasted or saved as CSV: finds the delimiter and the heading row, if it has one. */
const readImportTable = (text: string): ImportTable => {
  const rows = bestSplit(text.replace(BYTE_ORDER_MARK, ''))
  const named = rows
    .slice(0, HEADING_ROWS_SEARCHED)
    .map((row) => Object.keys(guessColumns(row)).length)
  const most = Math.max(0, ...named)
  const heading = most >= 2 ? named.indexOf(most) : 0
  const first = rows[heading] ?? []
  const width = widthOf(rows.slice(heading))
  if (most < 2 && hasNumber(first)) {
    return { headers: Array.from({ length: width }, (_, at) => `Column ${at + 1}`), rows }
  }
  return {
    headers: Array.from({ length: width }, (_, at) => first[at] || `Column ${at + 1}`),
    rows: rows.slice(heading + 1),
  }
}

const SIGNS: readonly (readonly [RegExp, CurrencyCode])[] = [
  [/€/u, 'EUR'],
  [/£/u, 'GBP'],
  [/\$/u, 'USD'],
  [/\b(?:lei|leu)\b/iu, 'RON'],
]

interface Cell {
  /** The figure with nothing around it, or empty. */
  readonly figure: string
  readonly currency: CurrencyCode | null
  readonly pence: boolean
}

const PENCE = /GBX|GBp|(?<=\d)p$/u

/** Takes a figure out of the currency, sign and quotes that lists write around it. */
const readCell = (text: string): Cell => {
  const code = /[A-Za-z]{3}/u.exec(text)?.[0] ?? ''
  const pence = PENCE.test(text)
  const sign = SIGNS.find(([pattern]) => pattern.test(text))?.[1]
  const bare = text
    .replace(/[A-Za-z]+|[€£$'’%]/gu, '')
    .trim()
    .replace(/^\((.*)\)$/u, '-$1')
  return {
    figure: bare === '-' || bare === '–' || bare === '—' ? '' : bare,
    currency: pence ? 'GBP' : (toCurrencyCode(code) ?? sign ?? null),
    pence,
  }
}

/** The currency the headings name, as in `Value in EUR`, when they agree on one. */
const guessCurrency = (headers: readonly string[]): CurrencyCode | null => {
  const named = new Set(
    headers.flatMap((header) => {
      const codes = header.match(/\b[A-Z]{3}\b/gu) ?? []
      return codes.flatMap((code) => toCurrencyCode(code) ?? [])
    }),
  )
  const [only] = named
  return named.size === 1 && only !== undefined ? only : null
}

/** The mark the figures use before their decimals, from the first that can be read one way only. */
const guessDecimalMark = (table: ImportTable, columns: ImportColumns): DecimalMark => {
  const { quantity, unitCost, totalCost, value } = columns
  const counts = { ',': 0, '.': 0 }
  for (const row of table.rows) {
    for (const column of [quantity, unitCost, totalCost, value]) {
      const { figure } = readCell(column === undefined ? '' : (row[column] ?? ''))
      const entry = parseDecimal(figure)
      const last = /[.,](?=\d*$)/u.exec(figure)?.[0] as DecimalMark | undefined
      if (entry.kind === 'number' && entry.ambiguous === null && last !== undefined) {
        const decimal = Number.isInteger(entry.value) && figure.split(last).length > 2
        counts[decimal ? (last === ',' ? '.' : ',') : last] += 1
      }
    }
  }
  return counts[','] > counts['.'] ? ',' : '.'
}

const KIND_WORDS: readonly (readonly [RegExp, HoldingKind])[] = [
  [/\betf|\betp|\betc\b/u, 'etf'],
  [/stock|equit|share|actiun|^stk$|^cs$/u, 'stock'],
  [/fund|fond/u, 'fund'],
  [/bond|obligat|titlu|treasur/u, 'bond'],
  [/crypto|cripto|coin/u, 'crypto'],
  [/cash|numerar|deposit|depozit/u, 'cash'],
  [/gold|\baur\b/u, 'gold'],
  [/loan|debt|liabilit|mortgage|credit|datorie/u, 'liability'],
  [/real estate|property|imobil/u, 'real-estate'],
]

const kindIn = (text: string): HoldingKind | undefined => {
  const word = plain(text)
  return word === '' ? undefined : KIND_WORDS.find(([pattern]) => pattern.test(word))?.[1]
}

const SIGNIFICANT_DIGITS = 12

const PENCE_IN_A_POUND = 100

/**
 * One row as `readImportRow` takes it. A figure that cannot be read stays as text, so that the
 * row is reported as a problem rather than imported without it.
 */
const importRowFrom = (
  row: readonly string[],
  { columns, decimalMark, currency }: ImportReading,
  typedSymbol?: string,
): Record<string, unknown> => {
  const cell = (field: ImportField): string => {
    const at = columns[field]
    return at === undefined ? '' : (row[at] ?? '')
  }
  const figureOf = (text: string): number | string | undefined => {
    const { figure } = readCell(text)
    if (figure === '') {
      return text === '' || !/[A-Za-z0-9]/u.test(text) ? undefined : text
    }
    const entry = parseDecimal(figure, decimalMark)
    return entry.kind === 'number' ? entry.value : text
  }
  const listed = readCell(cell('currency'))
  const moneyOf = (text: string, times: number): object | undefined => {
    const read = readCell(text)
    const amount = figureOf(text)
    if (amount === undefined) {
      return
    }
    // A currency the app does not have must not turn into the default one.
    const named = cell('currency') === '' ? (read.currency ?? currency) : listed.currency
    const pence = read.pence || listed.pence ? PENCE_IN_A_POUND : 1
    return typeof amount === 'number'
      ? {
          amount: Number(((amount * times) / pence).toPrecision(SIGNIFICANT_DIGITS)),
          currency: named ?? cell('currency'),
        }
      : { amount }
  }
  const quantity = figureOf(cell('quantity'))
  const total = moneyOf(cell('totalCost'), 1)
  const costBasis =
    total ?? (typeof quantity === 'number' ? moneyOf(cell('unitCost'), quantity) : undefined)
  const symbol = typedSymbol ?? cell('symbol')
  return {
    name: cell('name'),
    symbol,
    kind: kindIn(cell('kind')),
    quantity,
    costBasis,
    ...(symbol === '' ? { manualValue: moneyOf(cell('value'), 1) } : {}),
  }
}

export type { ImportColumns, ImportField, ImportReading, ImportTable }
export {
  guessColumns,
  guessCurrency,
  guessDecimalMark,
  IMPORT_FIELDS,
  importRowFrom,
  readImportTable,
}
