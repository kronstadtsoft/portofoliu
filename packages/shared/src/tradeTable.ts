import { calendarDay } from './closeDate'
import { toCurrencyCode } from './currencies'
import type { DecimalMark } from './decimal'
import { FOREIGN_TRADE_HEADINGS } from './foreignHeadings'
import {
  codesIn,
  columnsNamed,
  currencyNamed,
  decimalMarkIn,
  figureIn,
  HEADINGS,
  type ImportTable,
  moneyFrom,
  plain,
  readImportTable,
  searchFor,
  unnamed,
  wordsOf,
} from './importTable'
import { folded } from './textSearch'
import { utcDay } from './time'
import { isIncome, isTrade, type TransactionType } from './transactions'
import type { CurrencyCode } from './types'
import { withUnitsFromComments } from './unitsInComments'

/** What a column of a broker's history can say about a trade or a payment. */
const TRADE_FIELDS = [
  'date',
  'type',
  'name',
  'symbol',
  'isin',
  'quantity',
  'price',
  'amount',
  'fee',
  'currency',
] as const

type TradeField = (typeof TRADE_FIELDS)[number]

type TradeColumns = Readonly<Partial<Record<TradeField, number>>>

/** Whether 03/04/2025 is a day in April or in March. */
type DayOrder = 'day-first' | 'month-first'

/** What the figures of the whole list say about the sign of one of them. */
interface ListSigns {
  /** Sales are written as fewer units. */
  readonly quantity: boolean
  /** What was paid is below zero, so that a fee above it came back. */
  readonly amount: boolean
  /** The sign of a charge in the column of fees: 1, -1, or 0 when it cannot be told. */
  readonly fee: number
}

interface TradeReading {
  readonly columns: TradeColumns
  /** Null when the list has figures such as `1.500` and nothing in it says how to read them. */
  readonly decimalMark: DecimalMark | null
  /** Null when the list has dates such as 03/04/2025 and none that can be read one way only. */
  readonly dayOrder: DayOrder | null
  /** The currency of an amount that the list writes without one. */
  readonly currency: CurrencyCode
  readonly signs: ListSigns
}

/** Why a row is not a transaction of its own. The tax of a payout is part of the payout. */
type TradeRowProblem = 'type' | 'date' | 'quantity' | 'amount' | 'currency' | 'tax-of-income'

interface ReadTrade {
  readonly type: TransactionType
  readonly day: string
  readonly quantity: number | null
  readonly amount: number
  readonly currency: CurrencyCode
  /** Kept back from income before it was paid, on top of the amount. */
  readonly taxWithheld?: number
  readonly notes?: string
}

type IncomeType = 'dividend' | 'interest'

interface TradeRow {
  readonly name: string
  readonly symbol: string
  readonly isin: string | null
  /** When on its day, as HH:MM:SS, or null in a list without times. */
  readonly time: string | null
  /** The income that a row with a tax was kept back from. */
  readonly taxOn?: IncomeType
  readonly read: ReadTrade | TradeRowProblem
}

// In some lists of positions these mean the number of units. In a history they are money.
const NOT_UNITS: ReadonlySet<string> = new Set(['amount', 'position'])

// In English and Romanian, lower case and without accents. The first entries are the surest.
const TRADE_HEADINGS: Readonly<Record<TradeField, readonly string[]>> = {
  date: [
    'data tranzactionarii',
    'trade date',
    'tradedate',
    'transaction date',
    'execution date',
    'run date',
    'activity date',
    'date/time',
    'datetime',
    'date',
    'time',
    'data tranzactiei',
    'data tranzactie',
    'data executiei',
    'data',
  ],
  type: [
    'buy/sell',
    'b/s',
    'trade type',
    'order side',
    'side',
    'action',
    'transaction type',
    'transactiontype',
    'activity type',
    'trans code',
    'direction',
    'type',
    'operation',
    'transaction',
    'tip tranzactie',
    'tip operatiune',
    'cumparare/vanzare',
    'tip',
    'sens',
    'operatiune',
    'tranzactie',
  ],
  name: HEADINGS.name,
  symbol: HEADINGS.symbol,
  isin: HEADINGS.isin,
  quantity: HEADINGS.quantity.filter((words) => !NOT_UNITS.has(words)),
  price: [
    'price/share',
    'price per share',
    'price per unit',
    'tradeprice',
    'execution price',
    'share price',
    'unit price',
    't. price',
    'price',
    'pret unitar',
    'pret executie',
    'pret',
  ],
  amount: [
    'net amount',
    'netcash',
    'net cash',
    'total amount',
    'total',
    'amount',
    'valoare neta',
    'valoare totala',
    'suma totala',
    'suma',
    'proceeds',
    'gross amount',
    'trade value',
    'value',
    'valoare',
  ],
  fee: [
    'total fees',
    'total commission',
    'commission',
    'commissions',
    'ibcommission',
    'comm/fee',
    'fees & comm',
    'transaction and/or third',
    'transaction fees',
    'fees',
    'fee',
    'comision',
    'comisioane',
  ],
  currency: HEADINGS.currency,
}

const SEARCH_ORDER = searchFor(
  ['symbol', 'price', 'fee', 'amount', ...TRADE_FIELDS],
  TRADE_HEADINGS,
  FOREIGN_TRADE_HEADINGS,
)

// An amount under one of these has no fees in it yet. Any other one is taken as the final sum.
const BEFORE_FEES =
  /^(?:proceeds|gross|trade value|value|valoare|kurswert|wert|bruttobetrag|montant brut|valeur|waarde|controvalore|valore|valor)\b(?! (?:neta|totala))/u

// The foreign words only at the start: `Wert in Fremdwährung` is an amount.
const CURRENCY_WORDS =
  /\b(?:currency|moneda|valuta)\b|^(?:\w*wahrung|devise|divisa|munt(?:eenheid)?)\b/u

const FEE_WORDS =
  /\b(?:fees?|commissions?|tax(?:es)?|charges?|comision|comisioane|taxe?|\w*(?:gebuhr(?:en)?|kosten|steuern?|belasting)|provision|entgelt|frais|courtage|impots?|commissioni|spese|impost[ae]|comisiones|costes|gastos|impuestos?)\b/u

// `Total shares` is not an amount, and the day a trade settles is not the day it happened.
const NOT_THE_FIELD: Readonly<Partial<Record<TradeField, RegExp>>> = {
  amount: new RegExp(
    `${FEE_WORDS.source}|\\b(?:quantity|shares?|units?|cantitate|actiuni)\\b`,
    'u',
  ),
  date: /settle|decontar|valuta|valeur|\bvalor\b|regolamento|liquidacion/u,
}

/** `Date / time` as `Date/time`. A pattern for this would run slowly on a long run of spaces. */
const tightSlashes = (header: string): string =>
  header
    .split('/')
    .map((part) => part.trim())
    .join('/')

const namedIn = (headers: readonly string[]): TradeColumns => {
  const found: TradeColumns = columnsNamed(
    headers.map(tightSlashes),
    SEARCH_ORDER,
    (field, name) => NOT_THE_FIELD[field]?.test(name) ?? false,
  )
  if (found.currency !== undefined) {
    return found
  }
  // `Trade currency` names it too. The currency of the price is not always that of the total.
  const currency = headers.findIndex((header) => {
    const name = plain(header)
    return (
      CURRENCY_WORDS.test(name) &&
      !FEE_WORDS.test(name) &&
      (found.amount === undefined ||
        !/price|share|pret|kurs|preis|cours|prix|koers|prijs|precio|prezzo|cotation|cotizacion|quotazione/u.test(
          name,
        ))
    )
  })
  return currency === -1 ? found : { ...found, currency }
}

// The app's own export has the tax beside an amount that is already without it. Only that export has
// the other heading.
const OWN_TAX_HEADING = 'tax withheld'

const OWN_EXPORT_HEADING = 'changed the holding'

const isOwnExport = (headers: readonly string[]): boolean =>
  headers.some((header) => plain(header) === OWN_EXPORT_HEADING)

// The export puts one in front of a note that a spreadsheet would take for a formula.
const GUARDED_NOTE = /^'(?=[=+\-@\t\r])/u

const ownColumn = (headers: readonly string[], heading: string): number =>
  isOwnExport(headers) ? headers.findIndex((header) => plain(header) === heading) : -1

/** What only the app's own export says of an entry. Null when its tax cannot be read. */
const extrasIn = (
  row: readonly string[],
  headers: readonly string[],
  type: TransactionType,
): Pick<ReadTrade, 'taxWithheld' | 'notes'> | null => {
  const under = (heading: string): string => row[ownColumn(headers, heading)] ?? ''
  const written = under(OWN_TAX_HEADING)
  // The export groups no thousands, so a comma is there only once a spreadsheet wrote it as decimal.
  const tax = isIncome(type) ? figureIn(written, written.includes(',') ? ',' : '.') : undefined
  // A form sends its line breaks as two characters, and the row has to read the same after it.
  const notes = under('notes').replace(GUARDED_NOTE, '').replaceAll('\r\n', '\n')
  return typeof tax === 'string' || (tax ?? 0) < 0
    ? null
    : {
        ...(tax === undefined ? {} : { taxWithheld: tax }),
        ...(notes === '' ? {} : { notes }),
      }
}

const HALF_A_CENT = 0.005

/**
 * Whether the amounts are the units times the price, before any fee, by the rows that have a fee.
 * Null when they do not say, such as when the amount is in another currency than the price.
 */
const leavesFeesOut = (table: ImportTable, columns: TradeColumns): boolean | null => {
  const mark = guessTradeMark(table, columns)
  const votes = new Set(
    table.rows.flatMap((row): boolean[] => {
      const [quantity, price, amount, fee] = (['quantity', 'price', 'amount', 'fee'] as const).map(
        (field) => {
          const figure = figureIn(row[columns[field] ?? -1] ?? '', mark)
          return typeof figure === 'number' ? Math.abs(figure) : 0
        },
      )
      if (!(quantity && price && amount && fee)) {
        return []
      }
      const apart = Math.abs(amount - quantity * price)
      const slack = Math.min(fee / 2, HALF_A_CENT + amount * 1e-6)
      return apart <= slack ? [true] : Math.abs(apart - fee) <= slack ? [false] : []
    }),
  )
  return votes.size === 1 ? votes.has(true) : null
}

/** The columns a history names. A column of fees counts only when the amount leaves them out. */
const guessTradeColumns = (table: ImportTable): TradeColumns => {
  const { headers } = table
  const named = namedIn(headers)
  // In German `Valuta` is the day of value, and another column has the currency.
  const isDay = table.rows.some(
    (row) => readDay(row[named.currency ?? -1] ?? '', 'day-first') !== null,
  )
  const { fee, ...columns } = isDay
    ? namedIn(headers.map((header, at) => (at === named.currency ? '' : header)))
    : named
  const amount = columns.amount === undefined ? '' : (headers[columns.amount] ?? '')
  if (fee === undefined) {
    return columns
  }
  const withFee = { ...columns, fee }
  const added = amount === '' || (leavesFeesOut(table, withFee) ?? BEFORE_FEES.test(plain(amount)))
  return added ? withFee : columns
}

/**
 * Columns of fees or taxes that no amount takes in: another one is added, or the rows do not show
 * that the amount already has them.
 */
const feesNotAdded = (table: ImportTable, columns: TradeColumns): readonly string[] => {
  const fee = columns.fee ?? namedIn(table.headers).fee
  const included =
    columns.fee === undefined &&
    fee !== undefined &&
    leavesFeesOut(table, { ...columns, fee }) === false
  const own = isOwnExport(table.headers)
  return table.headers.filter((header, at) => {
    const name = plain(header)
    return (
      at !== columns.fee &&
      !(own && name === OWN_TAX_HEADING) &&
      !(included && at === fee) &&
      FEE_WORDS.test(name) &&
      !CURRENCY_WORDS.test(name)
    )
  })
}

const readTradeTable = (text: string): ImportTable => {
  const table = readImportTable(text, namedIn)
  const { quantity, symbol } = namedIn(table.headers)
  return quantity === undefined ? withUnitsFromComments(table, symbol) : table
}

const guessSigns = (
  table: ImportTable,
  columns: TradeColumns,
  mark: DecimalMark | null,
): ListSigns => {
  const figuresIn = (field: TradeField): readonly number[] =>
    table.rows.flatMap((row) => {
      const figure = figureIn(row[columns[field] ?? -1] ?? '', mark)
      return typeof figure === 'number' ? [figure] : []
    })
  const below = (field: TradeField) => figuresIn(field).filter((figure) => figure < 0).length
  const charges = figuresIn('fee').filter((figure) => figure !== 0).length - below('fee') * 2
  return {
    quantity: below('quantity') > 0,
    amount: below('amount') > 0,
    // A rebate is rarer than a charge, so the sign that most fees have is the one of a charge.
    fee: Math.sign(charges),
  }
}

const guessTradeMark = (table: ImportTable, columns: TradeColumns): DecimalMark | null =>
  decimalMarkIn(
    table,
    (['quantity', 'price', 'amount', 'fee'] as const).flatMap((field) => columns[field] ?? []),
  )

const SHORT_DATE = /^(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/u

/** Dates with dots are the European way, unless another date in the list shows a month first. */
const guessDayOrder = (table: ImportTable, { date }: TradeColumns): DayOrder | null => {
  const found = new Set(
    table.rows.flatMap((row): (DayOrder | 'dotted' | null)[] => {
      const [, first, mark, second] = SHORT_DATE.exec(row[date ?? -1] ?? '') ?? []
      if (mark === undefined || first === second) {
        return []
      }
      if (Number(second) > MONTHS) {
        return ['month-first']
      }
      if (Number(first) > MONTHS) {
        return ['day-first']
      }
      return [mark === '.' ? 'dotted' : null]
    }),
  )
  // A list with both has dates from two places, so neither order can be trusted for the rest.
  const [known, other] = [...found].filter((order) => order !== null && order !== 'dotted')
  return other === undefined ? (known ?? (found.has(null) ? null : 'day-first')) : null
}

const MONTHS = 12

const CENTURY = 2000

// The first three letters of each month, in the languages of the headings.
const MONTH_NAMES: Readonly<Record<string, number>> = {
  jan: 1,
  ian: 1,
  gen: 1,
  ene: 1,
  feb: 2,
  fev: 2,
  mar: 3,
  mrz: 3,
  mrt: 3,
  maa: 3,
  apr: 4,
  avr: 4,
  abr: 4,
  may: 5,
  mai: 5,
  mei: 5,
  mag: 5,
  jun: 6,
  iun: 6,
  giu: 6,
  jul: 7,
  iul: 7,
  lug: 7,
  aug: 8,
  ago: 8,
  aou: 8,
  sep: 9,
  set: 9,
  oct: 10,
  okt: 10,
  ott: 10,
  nov: 11,
  noi: 11,
  dec: 12,
  dez: 12,
  dic: 12,
}

// In French these two start alike.
const monthOf = (word: string): number | undefined =>
  word.startsWith('juin') ? 6 : word.startsWith('juil') ? 7 : MONTH_NAMES[word.slice(0, 3)]

const dayOf = (year: number, month: number, day: number): string | null => {
  const at = calendarDay(
    `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
  )
  return at === null ? null : utcDay(at)
}

const yearOf = (text: string): number => (text.length === 2 ? CENTURY + Number(text) : Number(text))

/** The day a cell starts with, as it is written there: a time after it changes nothing. */
const readDay = (text: string, order: DayOrder | null): string | null => {
  const iso = /^(\d{4})([-/.]?)(\d{2})\2(\d{2})(?!\d)/u.exec(text)
  if (iso !== null) {
    return dayOf(Number(iso[1]), Number(iso[3]), Number(iso[4]))
  }
  const [, first, mark, second, year = ''] = SHORT_DATE.exec(text) ?? []
  if (first !== undefined && second !== undefined) {
    const read = order ?? (mark === '.' || first === second ? 'day-first' : null)
    if (read === null) {
      return null
    }
    const [day, month] = read === 'day-first' ? [first, second] : [second, first]
    return dayOf(yearOf(year), Number(month), Number(day))
  }
  const words = plain(text)
  const named =
    /^(?<day>\d{1,2})\.?[ -](?<month>[a-z]{3,})\.?,?[ -](?<year>\d{4}|\d{2})(?!\d)/u.exec(words) ??
    /^(?<month>[a-z]{3,})\.? (?<day>\d{1,2}),? (?<year>\d{4})(?!\d)/u.exec(words)
  const month = monthOf(named?.groups?.['month'] ?? '')
  return month === undefined
    ? null
    : dayOf(yearOf(named?.groups?.['year'] ?? ''), month, Number(named?.groups?.['day']))
}

const CLOCK =
  /(?:^|[^\d:])(\d{1,2}):(\d{2})(?::(\d{2}))?(?!\d)(?:\.\d+)?(?:\s*([ap])(?:\.?\s?m\b|(?![\p{L}/])))?/iu

const HALF_DAY = 12

// As Interactive Brokers writes it after a day without marks: `20260105;140310`.
const CLOSE_CLOCK = /^(?:\d{8}[ ;,])?(\d{2})(\d{2})(\d{2})?$/u

/** The time in a cell, such as `2026-01-05 14:03:10` or `1/5/2026 2:03 PM`. */
const readTime = (text: string): string | null => {
  const [, hour, minute, second = '00', half] = CLOCK.exec(text) ?? CLOSE_CLOCK.exec(text) ?? []
  if (hour === undefined || minute === undefined) {
    return null
  }
  const hours =
    half === undefined
      ? Number(hour)
      : (Number(hour) % HALF_DAY) + (half.toLowerCase() === 'p' ? HALF_DAY : 0)
  return `${String(hours).padStart(2, '0')}:${minute}:${second}`
}

const TIME_COLUMN = /^(?:time|trade time|execution time|ora|uhrzeit|zeit|heure|tijd|hora)$/u

// A trade that was undone or never done, money that came back, or a balance.
const NO_TRADE =
  /^(?:saldo|solde)\b|annul|erstatt|rimbors|rembours|reembols|devoluc|teruggave|terugbetal|correz|correcc|rettific|rectific|extourne|ruckbuch|terugboek|korrekt|korrig|abgelehnt|abgebrochen|rejet|refus|geweiger|rifiut|rechaz|cancel|anula|storn|revers|correct|corecti|reject|respins|expir|fail|esuat|pending|refund|rebate|ramburs|\(ca\.?\)|\bsold (?:initial|final|precedent|anterior|curent|disponibil)/u

// What the state of an order that was not carried out says. Too common to be looked for elsewhere.
const NOT_DONE =
  /pendiente|en attente|en cours|in attesa|in behandeling|ausstehend|\boffen|\b(?:nicht|no|non|niet)\b.{0,3}(?:ausgef|durchgef|execut|ejecut|esegui|uitgevoer)|ineseguit|verfallen|vervallen|scadut|caducad|gestrichen|geloscht/u

// Interactive Brokers repeats under a sale each lot that it closed.
const LOT_ROW = /^(?:closed.?lot|wash sale)s?$/u

// What a dividend says about its tax does not make it one.
const ON_ITS_TAX =
  /\b(?:tax.exempt(?:ed)?|tax.free|(?:net|after|before) (?:of )?tax|(?:vor|nach) steuern?|(?:voor|na) belasting|net(?:te)? d.impots?|(?:avant|apres) impots?|al netto (?:delle imposte|della ritenuta)|(?:antes|despues) de impuestos|non.?taxable|scutit)\b/u

// The first match counts, so a tax on a dividend is not income and a reinvested one is a purchase.
// `You sold` comes before the name of what was sold, which can have any other word in it.
const BEFORE_VERB = '^(?:(?:you|market|limit|stop) )*'

const NOT_ITS_FEE = '(?! (?:fee|commission|tax|comision))'

const TYPE_WORDS: readonly (readonly [RegExp, TransactionType])[] = [
  [
    new RegExp(
      `${BEFORE_VERB}(?:buy|bought|cumpar\\w*|achizit\\w*|kauf|koop|aankoop|achat|acquisto|compra)\\b${NOT_ITS_FEE}`,
      'u',
    ),
    'buy',
  ],
  [
    new RegExp(
      `${BEFORE_VERB}(?:sell|sold|vanzare|vandut|verkauf|verkoop|vente|vendita|venta)\\b${NOT_ITS_FEE}`,
      'u',
    ),
    'sell',
  ],
  [
    /\btax|withh|impozit|\bfees?\b|commission|comision|steuer|gebuhr|belasting|impost|impuesto|retencion|ritenuta|\bimpots?\b|\bretenues?\b|\bprelevements? (?:socia|fisca|forfait|liberatoire|.*divid)|precompte|voorheffing|solidaritatszuschlag|debiteur|sollzins|debetrente|\b(?:frais|kosten|spese|gastos)\b/u,
    'fee',
  ],
  [/reinver|reinvest|wiederanlage|herbeleg|^drip$/u, 'buy'],
  [/divid|distribution|ausschuttung|ertragsgutschrift|distribuzione/u, 'dividend'],
  [
    /\binterest\b|dobanda|dobanzi|coupon|cupon|\bzins|\binteret|\brente\b|\binteress[ie]\b|\binteres(?:es)?\b|cedol/u,
    'interest',
  ],
  [/rascumpar|redemption/u, 'sell'],
  [
    /^[bc]$|\bbuy\b|(?:\b|wertpapier|aktien)kauf\b|\b(?:aan)?koop\b|\bachat|\bacquist|\bcompra|sparplan|bought|purchase|cumpar|achizit/u,
    'buy',
  ],
  [
    /^[sv]$|\bsell\b|\bsold\b|\bsale\b|vanzare|vandut|vanz|verkauf|verkoop|\bvente|vendit|\bventa/u,
    'sell',
  ],
]

/** What happened, by the words for it, or by the sign of the units in a list without words. */
const typeIn = (
  text: string | null,
  quantity: number | string | undefined,
): TransactionType | null => {
  if (text === null) {
    return typeof quantity !== 'number' || quantity === 0 ? null : quantity > 0 ? 'buy' : 'sell'
  }
  const words = plain(text).replace(ON_ITS_TAX, '')
  return NO_TRADE.test(words)
    ? null
    : (TYPE_WORDS.find(([pattern]) => pattern.test(words))?.[1] ?? null)
}

const TAX_WORDS =
  /\btax\b|withh|impozit|steuer|belasting|impuesto|retencion|ritenuta|impost|\bimpots?\b|\bretenues?\b|precompte|voorheffing/u

// Charged on a trade, so never a part of a payout of the same day.
const TRADE_TAX = /transaction|stamp|financ|\bftt\b|\bptm\b|tranzact|purchase|\bsales?\b/u

const INTEREST_WORDS = TYPE_WORDS.find(([, type]) => type === 'interest')?.[0]

const taxedBy = (text: string): IncomeType | null => {
  const words = plain(text)
  return !TAX_WORDS.test(words) || TRADE_TAX.test(words)
    ? null
    : INTEREST_WORDS?.test(words)
      ? 'interest'
      : 'dividend'
}

const NO_NAME = /^(?:[-–—]+|#?n\/a)$/iu

const STATUS = /\b(?:status|state|stare|statut|stato|estado)\b/u

/** One row of a history, or the first thing in it that could not be read. */
const tradeRowFrom = (
  row: readonly string[],
  headers: readonly string[],
  { columns, decimalMark, dayOrder, currency, signs }: TradeReading,
): TradeRow => {
  const cell = (field: TradeField): string => row[columns[field] ?? -1] ?? ''
  /** The currency of one column: some lists give each amount its own, beside or named after it. */
  const listedFor = (field: TradeField): string => {
    const at = columns[field] ?? -1
    const heading = plain(headers[at] ?? '')
    const own = headers.findIndex((header) =>
      [
        `currency (${heading})`,
        `${heading} currency`,
        `wahrung ${heading}`,
        `devise ${heading}`,
        `divisa ${heading}`,
      ].includes(plain(header)),
    )
    const beside = headers[at + 1] === unnamed(at + 1) ? (row[at + 1] ?? '') : ''
    return row[own] || (currencyNamed(beside) === null ? '' : beside) || cell('currency')
  }
  const moneyIn = (field: TradeField, times = 1) => {
    const text = cell(field)
    const figure = figureIn(text, decimalMark)
    return typeof figure === 'number'
      ? moneyFrom(figure * times, {
          text,
          heading: headers[columns[field] ?? -1] ?? '',
          listed: listedFor(field),
          fallback: currency,
        })
      : figure
  }
  const read = (): ReadTrade | TradeRowProblem => {
    const units = figureIn(cell('quantity'), decimalMark)
    // Without a sale among them, units alone do not say that the others are purchases.
    const type =
      columns.type === undefined && !signs.quantity
        ? null
        : typeIn(columns.type === undefined ? null : cell('type'), units)
    const undone = row.some(
      (text, at) =>
        LOT_ROW.test(plain(text)) ||
        (STATUS.test(plain(headers[at] ?? '')) &&
          [NO_TRADE, NOT_DONE].some((words) => words.test(plain(text)))),
    )
    if (type === null || undone) {
      return 'type'
    }
    const day = readDay(cell('date'), dayOrder)
    if (day === null) {
      return 'date'
    }
    const quantity = isTrade(type) ? Math.abs(typeof units === 'number' ? units : 0) : null
    if (quantity === 0 || (type === 'buy' && Number(units) < 0)) {
      return 'quantity'
    }
    // The price beside a dividend is for one unit, so only a trade can go without its total.
    const total =
      columns.amount === undefined && quantity !== null
        ? moneyIn('price', quantity)
        : moneyIn('amount')
    const fee = type === 'fee' ? undefined : moneyIn('fee')
    // Income below zero and a fee above it take back an earlier entry, which has no type here.
    if (
      typeof total !== 'object' ||
      typeof fee === 'string' ||
      (isIncome(type) && total.amount < 0) ||
      (type === 'fee' && total.amount > 0 && signs.amount) ||
      (fee !== undefined && fee.amount !== 0 && signs.fee === 0) ||
      (quantity === null && total.amount === 0)
    ) {
      return 'amount'
    }
    const paidIn = toCurrencyCode(total.currency)
    if (
      paidIn === undefined ||
      (fee !== undefined && fee.amount !== 0 && fee.currency !== paidIn)
    ) {
      return 'currency'
    }
    const cost = (fee?.amount ?? 0) * signs.fee
    const charged = type === 'buy' ? cost : -cost
    const amount = Number((Math.abs(total.amount) + charged).toFixed(AMOUNT_DIGITS))
    const extras = extrasIn(row, headers, type)
    return amount < 0 || extras === null
      ? 'amount'
      : { type, day, quantity, amount, currency: paidIn, ...extras }
  }
  const named = (field: TradeField) => wordsOf(cell(field)).replace(NO_NAME, '')
  const codes = codesIn(row, columns)
  const timed = row[headers.findIndex((header) => TIME_COLUMN.test(plain(header)))] ?? ''
  const trade = read()
  const taxOn =
    typeof trade === 'object' && trade.type === 'fee' && columns.type !== undefined
      ? taxedBy(cell('type'))
      : null
  return {
    name: named('name'),
    symbol: codes.symbol.replace(NO_NAME, ''),
    isin: codes.isin,
    // The column first: a spreadsheet writes midnight after a date that has no time.
    time: readTime(timed) ?? readTime(cell('date')),
    ...(taxOn === null ? {} : { taxOn }),
    read: trade,
  }
}

const AMOUNT_DIGITS = 6

/**
 * Gives a row without a symbol or an ISIN the one ISIN that the list has for its name, so that two
 * funds of one name stay apart and the rows of each stay together.
 */
const withSharedIsin = <T extends TradeRow>(rows: readonly T[]): readonly T[] => {
  const isins = new Map<string, Set<string>>()
  for (const { symbol, name, isin } of rows) {
    if (symbol === '' && isin !== null) {
      isins.set(folded(name), (isins.get(folded(name)) ?? new Set()).add(isin))
    }
  }
  return rows.map((row) => {
    const [isin, other] =
      row.symbol === '' && row.isin === null && row.name !== ''
        ? (isins.get(folded(row.name)) ?? [])
        : []
    return isin === undefined || other !== undefined ? row : { ...row, isin }
  })
}

/**
 * Joins a tax that a broker lists in a row of its own to the payout it was kept back from: the
 * first of the same day, holding and currency that has no tax yet and is larger. The payout is then
 * what was left of it. A tax without such a payout stays a fee.
 */
const withTaxJoined = <T extends TradeRow>(
  rows: readonly T[],
  keyOf: (row: TradeRow) => string,
): readonly T[] => {
  const joined = [...rows]
  for (const [at, row] of rows.entries()) {
    const { read: tax, taxOn } = row
    if (typeof tax !== 'object' || taxOn === undefined) {
      continue
    }
    const place = joined.findIndex(
      (other) =>
        typeof other.read === 'object' &&
        other.read.type === taxOn &&
        other.read.taxWithheld === undefined &&
        other.read.day === tax.day &&
        other.read.currency === tax.currency &&
        other.read.amount > tax.amount &&
        keyOf(other) === keyOf(row),
    )
    const income = joined[place]
    if (income !== undefined && typeof income.read === 'object') {
      const amount = Number((income.read.amount - tax.amount).toFixed(AMOUNT_DIGITS))
      joined[place] = { ...income, read: { ...income.read, amount, taxWithheld: tax.amount } }
      joined[at] = { ...row, read: 'tax-of-income' }
    }
  }
  return joined
}

export type {
  DayOrder,
  ListSigns,
  ReadTrade,
  TradeColumns,
  TradeField,
  TradeReading,
  TradeRow,
  TradeRowProblem,
}
export {
  feesNotAdded,
  guessDayOrder,
  guessSigns,
  guessTradeColumns,
  guessTradeMark,
  readTradeTable,
  TRADE_FIELDS,
  tradeRowFrom,
  withSharedIsin,
  withTaxJoined,
}
