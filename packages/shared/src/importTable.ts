import { normalizeMinorUnits, toCurrencyCode } from './currencies'
import { type DecimalMark, parseDecimal } from './decimal'
import { FOREIGN_HEADINGS, inContext } from './foreignHeadings'
import { isinIn } from './isin'
import { folded } from './textSearch'
import { CURRENCY_CODES, type CurrencyCode, type HoldingKind } from './types'

/** What a column of a broker's or a spreadsheet's list can say about a position. */
const IMPORT_FIELDS = [
  'name',
  'symbol',
  'isin',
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
  /** Null when the list has figures such as `1.500` and nothing in it says how to read them. */
  readonly decimalMark: DecimalMark | null
  /** The currency of an amount that the list writes without one. */
  readonly currency: CurrencyCode
}

/** What a row names its security by. */
interface SecurityCodes {
  readonly symbol: string
  readonly isin: string | null
}

const BYTE_ORDER_MARK = '\uFEFF'

// The comma comes last, because it can also stand inside a figure.
const DELIMITERS = ['\t', ';', '|', ','] as const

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
  rows.reduce((widest, row) => Math.max(widest, row.length), 0)

/** The first delimiter that splits most lines alike, or else the one that comes closest. */
const bestSplit = (text: string): string[][] => {
  let best: { rows: string[][]; score: number } = { rows: [], score: -1 }
  for (const delimiter of DELIMITERS) {
    const rows = splitTable(text, delimiter)
    const steady = rows.filter(
      (row, index) => row.length > 1 && row.length === (rows[index - 1] ?? row).length,
    )
    if (steady.length > 0 && steady.length * 2 >= rows.length) {
      return rows
    }
    const score = steady.length * widthOf(rows)
    if (score > best.score) {
      best = { rows, score }
    }
  }
  return best.rows
}

// In English and Romanian, lower case and without accents. The first entries are the surest. Those
// of other languages come after them, from `foreignHeadings.ts`.
const HEADINGS: Readonly<Record<ImportField, readonly string[]>> = {
  symbol: ['symbol', 'ticker', 'simbol', 'instrument symbol', 'price-feed symbol'],
  isin: ['isin', 'isin code', 'isin number', 'cod isin'],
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
  kind: [
    'asset class',
    'asset category',
    'asset type',
    'security type',
    'instrument type',
    'product type',
    'investment type',
    'type',
    'kind',
    'tip',
    'tip instrument',
    'clasa de active',
  ],
  quantity: [
    'quantity',
    'shares',
    'units',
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
    // Last, because in some lists it is the number of the position.
    'position',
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
    'cost basis per share',
    'cost per share',
    'cost per unit',
    'unit cost',
    'price paid',
    'cost unitar',
    'pret unitar',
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
  currency: ['currency', 'currencyprimary', 'ccy', 'cost currency', 'moneda'],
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

const plain = (text: string): string => folded(text).replace(/\s+/gu, ' ').trim()

interface Heading {
  readonly words: string
  /** Matches a heading that says more, as in `Average price (EUR)` or `Symbol/ISIN`: in `more`. */
  readonly start: RegExp
}

interface HeadingSearch<Field extends string> {
  readonly field: Field
  readonly headings: readonly Heading[]
}

const freely = (words: string): Heading => ({
  words,
  start: new RegExp(`^${words}\\b(?<more>.*)`, 'u'),
})

/** The fields in the order they are looked for, each with the headings it goes by. */
const searchFor = <Field extends string>(
  order: readonly Field[],
  headings: Readonly<Record<Field, readonly string[]>>,
  foreign: Readonly<Partial<Record<Field, readonly string[]>>>,
): readonly HeadingSearch<Field>[] =>
  [...new Set(order)].map((field) => ({
    field,
    headings: [
      ...headings[field].map(freely),
      // Only a currency or a mark may follow, as in `Wert in EUR`: `Numero` starts an order number.
      // Romanian shares `valuta`, and goes on after it: `Valuta instrumentului`.
      ...(foreign[field] ?? []).map((words) =>
        words === 'valuta'
          ? freely(words)
          : {
              words,
              start: new RegExp(
                `^${words}(?<more> ?(?:[([/].*|(?:(?:in|en) )?[a-z]{3}|\\p{Sc}))$`,
                'u',
              ),
            },
      ),
    ],
  }))

// The costs come first, so that a heading they share a word with is not taken for another field.
const SEARCH_ORDER = searchFor(
  ['symbol', 'unitCost', 'totalCost', ...IMPORT_FIELDS],
  HEADINGS,
  FOREIGN_HEADINGS,
)

// `Position ID`, `Security type` and `Value %` say something about the field, not the field itself.
const ABOUT_THE_FIELD =
  /%|\b(?:id|type|tip|date|data|currency|moneda|code|cod|number|percent|procent|change|gain)\b/u

const PER_UNIT =
  /(?:\b(?:per|pro|je|pe|par|por)\b|\/) ?(?:share|unit|stuck|stk|anteil|titre|action|part\b|aandeel|stuk|azione|titolo|quota|accion|titulo|participacion|actiune)|\bunita[ir]|\beinzel/u

/** A figure for all the units, which a heading with the words for one unit does not hold. */
const OF_ALL_UNITS: ReadonlySet<string> = new Set(['totalCost', 'value', 'amount'])

// `Bestand in EUR` is what the units are worth, not how many there are.
const IN_MONEY = new RegExp(`\\p{Sc}|\\b(?:${CURRENCY_CODES.join('|').toLowerCase()})\\b`, 'u')

/** The columns a heading row names, each field and each column used once. */
const columnsNamed = <Field extends string>(
  headers: readonly string[],
  search: readonly HeadingSearch<Field>[],
  isOther: (field: Field, name: string) => boolean = () => false,
): Partial<Record<Field, number>> => {
  const names = inContext(headers.map(plain))
  const found: Partial<Record<Field, number>> = {}
  const used = new Set<number>()
  const claim = (matches: (name: string, heading: Heading, field: Field) => boolean) => {
    for (const { field, headings } of search) {
      for (const heading of found[field] === undefined ? headings : []) {
        const at = names.findIndex(
          (name, index) =>
            !used.has(index) && !isOther(field, name) && matches(name, heading, field),
        )
        if (at !== -1) {
          found[field] = at
          used.add(at)
          break
        }
      }
    }
  }
  claim((name, { words }) => name === words)
  claim((name, { start }, field) => {
    const more = start.exec(name)?.groups?.['more']
    return (
      more !== undefined &&
      !ABOUT_THE_FIELD.test(more) &&
      !(OF_ALL_UNITS.has(field) && PER_UNIT.test(name)) &&
      !(field === 'totalCost' && /\bper\b/u.test(name)) &&
      !(field === 'quantity' && IN_MONEY.test(more))
    )
  })
  return found
}

const guessColumns = (headers: readonly string[]): ImportColumns =>
  columnsNamed(headers, SEARCH_ORDER)

const SIGNS: Readonly<Record<string, string>> = {
  '€': 'EUR',
  '£': 'GBP',
  us$: 'USD',
  lei: 'RON',
  leu: 'RON',
  '₺': 'TRY',
  '₹': 'INR',
  '₩': 'KRW',
  '₪': 'ILS',
  '฿': 'THB',
  r$: 'BRL',
  hk$: 'HKD',
  p: 'GBp',
  pence: 'GBp',
}

// Written for the member's own dollar as often as for the American one, so it is kept as it is
// until the rest of the row says which. The Mexican peso is written with the same sign.
const ANY_DOLLAR = '$'
const DOLLARS: ReadonlySet<string> = new Set(['USD', 'CAD', 'AUD', 'NZD', 'HKD', 'SGD', 'MXN'])

// Words that say what is counted and change nothing about the figure.
const UNITS: ReadonlySet<string> = new Set([
  'share',
  'shares',
  'unit',
  'units',
  'pcs',
  'buc',
  'actiuni',
  'unitati',
  'stuck',
  'stk',
  'titres',
  'stuks',
  'azioni',
  'acciones',
])

interface Cell {
  readonly figure: string
  /** The currency written beside the figure, which may be a minor unit such as pence. */
  readonly currency: string | null
}

/** The currency a word names, a minor unit included, when the app knows it. */
const currencyNamed = (word: string): string | null => {
  if (word === ANY_DOLLAR) {
    return word
  }
  const isMinor = normalizeMinorUnits(1, word).amount !== 1
  return isMinor ? word : (toCurrencyCode(word) ?? SIGNS[word.toLowerCase()] ?? null)
}

/**
 * A figure that a program wrote and nobody typed, as a spreadsheet formula has it: `=7.25`. Its
 * mark is always the point, and it says nothing about the figures beside it that were typed.
 */
const EXACT = /^=-?\d+(?:\.\d+)?(?![\d.,\s]*\d)/u

/** A cell that is read as words, where a figure such as the name `=7.25` is only its digits. */
const wordsOf = (text: string): string => (EXACT.test(text) ? text.slice(1) : text)

// How lists write that there is no figure.
const NO_FIGURE = /^(?:[-–—]+|n\/?a)$/iu

/**
 * Takes a figure out of the currency, unit and quotes that lists write around it. Null when
 * something else is written there, such as `1.5M` or a currency the app does not have: without it
 * the figure would be another one.
 */
const readCell = (text: string): Cell | null => {
  if (EXACT.test(text)) {
    return readCell(text.slice(1))
  }
  if (NO_FIGURE.test(text)) {
    return { figure: '', currency: null }
  }
  let currency: string | null = null
  // A percentage is a share of something, never the amount or the quantity itself.
  let strange = /\d\p{L}+\d|%/u.test(text)
  const bare = text.replace(/\p{L}*\p{Sc}|\p{L}+/gu, (word) => {
    const named = currencyNamed(word)
    currency ??= named
    strange ||= named === null && !UNITS.has(folded(word))
    return ''
  })
  const figure = bare
    .replace(/['’.]*$|['’]/gu, '')
    .trim()
    .replace(/^\((.*)\)$/u, '-$1')
  return strange ? null : { figure: NO_FIGURE.test(figure) ? '' : figure, currency }
}

/** The figure in a cell, or nothing when it cannot be read. */
const bareFigure = (text: string): string => {
  const read = readCell(text)
  return read === null ? '' : read.figure
}

const HEADING_ROWS_SEARCHED = 20

const hasNumber = (row: readonly string[]): boolean =>
  row.some((cell) => parseDecimal(bareFigure(cell)).kind === 'number')

const unnamed = (at: number): string => `Column ${at + 1}`

/** Reads a list pasted or saved as CSV: finds the delimiter and the heading row, if it has one. */
const readImportTable = (
  text: string,
  columnsOf: (headers: readonly string[]) => object = guessColumns,
): ImportTable => {
  const rows = bestSplit(text.replace(BYTE_ORDER_MARK, ''))
  const named = rows
    .slice(0, HEADING_ROWS_SEARCHED)
    .map((row) => Object.keys(columnsOf(row)).length)
  const most = Math.max(0, ...named)
  const heading = most >= 2 ? named.indexOf(most) : 0
  const first = rows[heading] ?? []
  const width = widthOf(rows.slice(heading))
  if (most < 2 && hasNumber(first)) {
    return { headers: Array.from({ length: width }, (_, at) => unnamed(at)), rows }
  }
  return {
    headers: Array.from({ length: width }, (_, at) => first[at] || unnamed(at)),
    rows: rows.slice(heading + 1),
  }
}

// Asked for only when a list is read: the phone app loads this file too, and its engine does not
// have this function.
const isCurrency = (code: string): boolean => Intl.supportedValuesOf('currency').includes(code)

/**
 * The currency a heading names, as in `Value in EUR`, `Price (p)` or `Valoare (lei)`. One that the
 * app does not have is returned as written, so that its figures are not taken for the default's.
 */
const currencyInHeading = (heading: string): string | null => {
  const marked = /[([]([^()[\]]*)[)\]]/u.exec(heading)?.[1]?.trim()
  const [before = '', last] = heading.split(/\s/u).filter(Boolean).slice(-2)
  const unit = marked ?? (['in', 'în'].includes(before.toLowerCase()) ? last : undefined)
  const named = unit === undefined ? null : currencyNamed(unit)
  if (named !== null) {
    return named
  }
  for (const word of heading.match(/\p{L}*\p{Sc}|\p{L}+/gu) ?? []) {
    const isCode = /^[A-Z]{2}[A-Za-z]$/u.test(word)
    const isSign = /^le[iu]$|\p{Sc}$/iu.test(word)
    const known = isCode || isSign ? currencyNamed(word) : null
    if (known !== null || isSign || (isCode && isCurrency(word))) {
      return known ?? word
    }
  }
  return null
}

/** Which dollar a bare `$` is: the row's or the default one, and otherwise the American. */
const dollarFor = (listed: string | null, byDefault: string): string => {
  if (listed !== null && toCurrencyCode(listed) === undefined) {
    return listed
  }
  return [listed, byDefault].find((code) => code !== null && DOLLARS.has(code)) ?? 'USD'
}

/** The currency the headings name, when they agree on one. A bare `$` is the member's dollar. */
const guessCurrency = (headers: readonly string[], fallback: CurrencyCode): CurrencyCode | null => {
  const named = new Set(headers.flatMap((heading) => currencyInHeading(heading) ?? []))
  const [only] = named
  if (named.size !== 1 || only === undefined) {
    return null
  }
  return toCurrencyCode(only === ANY_DOLLAR ? dollarFor(null, fallback) : only) ?? null
}

const FIGURES = ['quantity', 'unitCost', 'totalCost', 'value'] as const

/**
 * The mark the figures use before their decimals, from those that can be read one way only. Null
 * when there are only figures such as `1.500`, which is a thousand times more in one reading.
 */
const decimalMarkIn = (table: ImportTable, mapped: readonly number[]): DecimalMark | null => {
  const cells = table.rows.flatMap((row) =>
    mapped.length === 0 ? row : mapped.map((column) => row[column] ?? ''),
  )
  const counts = { ',': 0, '.': 0 }
  let ambiguous = false
  for (const cell of cells) {
    if (EXACT.test(cell)) {
      continue
    }
    const figure = bareFigure(cell)
    const entry = parseDecimal(figure)
    const last = /[.,](?=\d*$)/u.exec(figure)?.[0] as DecimalMark | undefined
    if (entry.kind !== 'number' || last === undefined) {
      continue
    }
    if (entry.ambiguous !== null) {
      ambiguous = true
      continue
    }
    // The same mark twice groups thousands, so the decimals would follow the other one.
    const groups = figure.split(last).length > 2
    counts[groups === (last === ',') ? '.' : ','] += 1
  }
  if (counts[','] === counts['.']) {
    return ambiguous ? null : '.'
  }
  return counts[','] > counts['.'] ? ',' : '.'
}

const guessDecimalMark = (table: ImportTable, columns: ImportColumns): DecimalMark | null =>
  decimalMarkIn(
    table,
    FIGURES.flatMap((field) => columns[field] ?? []),
  )

const KIND_WORDS: readonly (readonly [RegExp, HoldingKind])[] = [
  [/\betf|\betp|\betc\b|exchange.traded/u, 'etf'],
  [/fund|fond/u, 'fund'],
  [/bond|obligat|obbligaz|obligac|anleihe|\bbonos?\b|titlu|treasur/u, 'bond'],
  [
    /stock|equit|share|actiun|^actions?\b|aktie|aandeel|aandel|azion|accion|depositary|^[ag]dr$|^stk$|^cs$/u,
    'stock',
  ],
  [/crypto|cripto|krypto|coin/u, 'crypto'],
  [
    /cash|numerar|deposit|depozit|\bliquid(?:it|ez|idad|e mid)|contant|efectivo|especes|tagesgeld|festgeld/u,
    'cash',
  ],
  [/gold|\b(?:aur|goud|oro)\b|^or$/u, 'gold'],
  [
    /loan|debt|liabilit|mortgage|overdraft|credit|datori|imprumut|ipotec|leasing|kredit|darlehen|hypothe|emprunt|lening|prestit|mutuo|prestam|hipotec/u,
    'liability',
  ],
  [/real estate|property|imm?obil|inmueble|inmobil|vastgoed/u, 'real-estate'],
]

const kindIn = (text: string): HoldingKind | undefined => {
  const word = plain(text)
  return word === '' ? undefined : KIND_WORDS.find(([pattern]) => pattern.test(word))?.[1]
}

const SIGNIFICANT_DIGITS = 12

/** The figure in a cell, nothing for an empty one, or its text when it cannot be read. */
const figureIn = (text: string, listed: DecimalMark | null): number | string | undefined => {
  const mark = EXACT.test(text) ? '.' : listed
  const read = readCell(text)
  if (read?.figure === '') {
    return
  }
  const entry = parseDecimal(read === null ? text : read.figure, mark ?? '.')
  const guessed = entry.kind === 'number' && entry.ambiguous !== null && mark === null
  return read !== null && entry.kind === 'number' && !guessed ? entry.value : text
}

interface MoneyCell {
  readonly text: string
  readonly heading: string
  /** What the row writes as its currency, or nothing. */
  readonly listed: string
  readonly fallback: CurrencyCode
}

/** An amount in the currency nearest to it: beside it, over its column, in the row, the default. */
const moneyFrom = (figure: number, { text, heading, listed: written, fallback }: MoneyCell) => {
  const listed = written === '' ? null : (currencyNamed(written) ?? written)
  const named = readCell(text)?.currency ?? currencyInHeading(heading) ?? listed ?? fallback
  const money = normalizeMinorUnits(
    figure,
    named === ANY_DOLLAR ? dollarFor(listed === ANY_DOLLAR ? null : listed, fallback) : named,
  )
  return { ...money, amount: Number(money.amount.toPrecision(SIGNIFICANT_DIGITS)) }
}

/** Some lists write the ISIN in the column of the symbol, where no price source would know it. */
const codesIn = (
  row: readonly string[],
  columns: { readonly symbol?: number; readonly isin?: number },
): SecurityCodes => {
  const symbol = wordsOf(row[columns.symbol ?? -1] ?? '')
  const isin = isinIn(symbol)
  return {
    symbol: isin === null ? symbol : '',
    isin: isinIn(wordsOf(row[columns.isin ?? -1] ?? '')) ?? isin,
  }
}

/**
 * One row as `readImportRow` takes it. A figure that cannot be read stays as text, so that the
 * row is reported as a problem rather than imported without it.
 */
const importRowFrom = (
  row: readonly string[],
  headers: readonly string[],
  { columns, decimalMark, currency }: ImportReading,
  typedSymbol?: string,
): Record<string, unknown> => {
  const cell = (field: ImportField): string => row[columns[field] ?? -1] ?? ''
  const moneyIn = (field: ImportField, times = 1): object | undefined => {
    const text = cell(field)
    const figure = figureIn(text, decimalMark)
    if (typeof figure !== 'number') {
      return figure === undefined ? undefined : { amount: figure }
    }
    return moneyFrom(figure * times, {
      text,
      heading: headers[columns[field] ?? -1] ?? '',
      listed: cell('currency'),
      fallback: currency,
    })
  }
  const quantity = figureIn(cell('quantity'), decimalMark)
  const perUnit = typeof quantity === 'number' ? moneyIn('unitCost', quantity) : undefined
  const symbol = typedSymbol ?? codesIn(row, columns).symbol
  const kind = kindIn(cell('kind'))
  return {
    name: wordsOf(cell('name')),
    symbol,
    // Some brokers write the account's type, `Cash` or `Margin`, beside each of its shares.
    kind: symbol !== '' && kind === 'cash' ? undefined : kind,
    quantity,
    costBasis: moneyIn('totalCost') ?? perUnit,
    ...(symbol === '' ? { manualValue: moneyIn('value') } : {}),
  }
}

export type { ImportColumns, ImportField, ImportReading, ImportTable }
export {
  codesIn,
  columnsNamed,
  currencyNamed,
  decimalMarkIn,
  figureIn,
  guessColumns,
  guessCurrency,
  guessDecimalMark,
  HEADINGS,
  IMPORT_FIELDS,
  importRowFrom,
  moneyFrom,
  plain,
  readImportTable,
  searchFor,
  unnamed,
  wordsOf,
}
