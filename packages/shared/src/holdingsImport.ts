import { calendarDay } from './closeDate'
import { toCurrencyCode } from './currencies'
import { asFiniteNumber, asRecord } from './json'
import { type CurrencyCode, HOLDING_KINDS, type HoldingKind, LIABILITY_KIND } from './types'

/** The most rows one import takes, so that it ends within the time a request has. */
const MAX_IMPORT_ROWS = 200

/** The same for transactions. A save stops in time, so a long history can take more than one. */
const MAX_TRADE_ROWS = 2000

const ISO_DAY_LENGTH = '2026-12-24'.length

const MAX_HOLDING_NAME = 200

// Above any real holding, and low enough that a ledger of them still adds up to a finite sum.
const MAX_HOLDING_AMOUNT = 1e13

interface ImportMoney {
  readonly amount: number
  readonly currency: CurrencyCode
}

/** One position as a broker or a spreadsheet lists it. With a symbol it is priced by the feed. */
interface ImportRow {
  readonly name: string
  readonly symbol: string | null
  /** Null when the list does not say, which then matches an asset and a debt alike. */
  readonly kind: HoldingKind | null
  readonly quantity: number | null
  readonly costBasis: ImportMoney | null
  readonly manualValue: ImportMoney | null
  /** The day a position ended that is added for its history. It is never compared with an open one. */
  readonly closedOn?: string
}

type ImportProblem =
  | 'no-name'
  | 'kind'
  | 'quantity'
  | 'cost'
  | 'value'
  | 'debt-with-symbol'
  | 'closed-on'
  /** The same position is on two rows, so neither says how much is held. */
  | 'repeated'
  /** Two holdings in the account match, so it is not clear which one the row is. */
  | 'ambiguous'
  | 'symbol'

type ReadRow =
  | { readonly ok: true; readonly row: ImportRow }
  | {
      readonly ok: false
      readonly name: string
      readonly symbol: string | null
      readonly kind: HoldingKind | null
      readonly problem: ImportProblem
    }

/** An open holding the import is compared with. */
interface ImportHolding {
  readonly id: number
  readonly name: string
  readonly symbol: string | null
  readonly kind: HoldingKind
  readonly accountId: number | null
  readonly quantity: number
  readonly costBasis: ImportMoney | null
  readonly manualValue: ImportMoney | null
  /** The day the value by hand was last true, as an ISO date. */
  readonly valuedOn: string | null
}

interface ImportChange<T> {
  readonly from: T | null
  readonly to: T
}

interface ImportChanges {
  readonly quantity?: ImportChange<number>
  readonly costBasis?: ImportChange<ImportMoney>
  readonly manualValue?: ImportChange<ImportMoney>
  /** The value is the same and the list confirms it as of today. */
  readonly valuedOn?: ImportChange<string>
}

interface ImportLineBase {
  /** Counted from 1, in the order the rows came. */
  readonly row: number
  readonly name: string
  readonly symbol: string | null
}

type ImportLine =
  | (ImportLineBase & {
      readonly action: 'create'
      readonly holding: ImportRow
      /** Open holdings of the same thing in other accounts, in case this one is a second copy. */
      readonly elsewhere: readonly number[]
      /** No price source could be reached to confirm the symbol. */
      readonly unchecked?: true
    })
  | (ImportLineBase & {
      readonly action: 'update'
      readonly holdingId: number
      readonly changes: ImportChanges
      /** The quantity changes and the list gives no cost, so the one on record may no longer fit. */
      readonly costKept?: true
    })
  | (ImportLineBase & { readonly action: 'unchanged'; readonly holdingId: number })
  | (ImportLineBase & { readonly action: 'problem'; readonly problem: ImportProblem })

interface ImportPlan {
  readonly lines: readonly ImportLine[]
  /** Open holdings in the account that no row names. An import never closes them. */
  readonly notListed: readonly { readonly id: number; readonly name: string }[]
}

const trimmed = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const within = (value: number | undefined): value is number =>
  value !== undefined && value >= 0 && value <= MAX_HOLDING_AMOUNT

const absent = (value: unknown): boolean => value === undefined || value === null

const moneyOf = (value: unknown): ImportMoney | 'bad' | null => {
  if (absent(value)) {
    return null
  }
  const record = asRecord(value)
  const amount = asFiniteNumber(record?.['amount'])
  const currency = toCurrencyCode(trimmed(record?.['currency']))
  return within(amount) && currency !== undefined ? { amount, currency } : 'bad'
}

const kindOf = (value: unknown): HoldingKind | 'bad' | null => {
  if (absent(value)) {
    return null
  }
  return HOLDING_KINDS.find((kind) => kind === value) ?? 'bad'
}

const readImportRow = (value: unknown): ReadRow => {
  const record = asRecord(value) ?? {}
  const symbol = trimmed(record['symbol']).toUpperCase()
  const name = (trimmed(record['name']) || symbol).slice(0, MAX_HOLDING_NAME)
  const kind = kindOf(record['kind'])
  const refused = (problem: ImportProblem): ReadRow => ({
    ok: false,
    name,
    symbol: symbol === '' ? null : symbol,
    kind: kind === 'bad' ? null : kind,
    problem,
  })
  const quantity = asFiniteNumber(record['quantity'])
  const closedAt = absent(record['closedOn']) ? undefined : calendarDay(record['closedOn'])
  const costBasis = moneyOf(record['costBasis'])
  const manualValue = moneyOf(record['manualValue'])
  if (name === '') {
    return refused('no-name')
  }
  if (kind === 'bad') {
    return refused('kind')
  }
  if (symbol !== '' && kind === LIABILITY_KIND) {
    return refused('debt-with-symbol')
  }
  // Priced by the feed, the value is price times quantity, so a missing quantity is a wrong value.
  if (symbol === '' ? !absent(record['quantity']) && !within(quantity) : !within(quantity)) {
    return refused('quantity')
  }
  if (closedAt === null) {
    return refused('closed-on')
  }
  if (costBasis === 'bad') {
    return refused('cost')
  }
  if (manualValue === 'bad' || (symbol === '' && manualValue === null)) {
    return refused('value')
  }
  return {
    ok: true,
    row: {
      name,
      symbol: symbol === '' ? null : symbol,
      kind,
      quantity: quantity ?? null,
      costBasis,
      manualValue: symbol === '' ? manualValue : null,
      ...(closedAt === undefined
        ? {}
        : { closedOn: new Date(closedAt).toISOString().slice(0, ISO_DAY_LENGTH) }),
    },
  }
}

interface Position {
  readonly name: string
  readonly symbol: string | null
  readonly kind: HoldingKind | null
}

const labelOf = ({ name, symbol }: Position): string =>
  symbol === null || symbol.trim() === ''
    ? `name:${name.trim().toLowerCase()}`
    : `symbol:${symbol.trim().toUpperCase()}`

/**
 * Whether two entries are the same position: the same symbol, or the same name for one valued by
 * hand. A debt is never the asset of the same name, such as a card and an account at one bank.
 */
const samePosition = (left: Position, right: Position): boolean =>
  labelOf(left) === labelOf(right) &&
  (left.kind === null ||
    right.kind === null ||
    (left.kind === LIABILITY_KIND) === (right.kind === LIABILITY_KIND))

const sameMoney = (left: ImportMoney | null, right: ImportMoney): boolean =>
  left !== null && left.amount === right.amount && left.currency === right.currency

const valueChanges = (
  held: ImportHolding,
  value: ImportMoney | null,
  today: string,
): ImportChanges => {
  if (value === null) {
    return {}
  }
  if (!sameMoney(held.manualValue, value)) {
    return { manualValue: { from: held.manualValue, to: value } }
  }
  // Without this a figure that a new statement confirms would go on counting as out of date.
  return held.valuedOn !== null && held.valuedOn >= today
    ? {}
    : { valuedOn: { from: held.valuedOn, to: today } }
}

const changesTo = (held: ImportHolding, row: ImportRow, today: string): ImportChanges => ({
  ...(row.quantity === null || row.quantity === held.quantity
    ? {}
    : { quantity: { from: held.quantity, to: row.quantity } }),
  ...(row.costBasis === null || sameMoney(held.costBasis, row.costBasis)
    ? {}
    : { costBasis: { from: held.costBasis, to: row.costBasis } }),
  ...valueChanges(held, row.manualValue, today),
})

/**
 * What importing the rows into an account would do to the open holdings. It never closes one,
 * because a list that leaves a position out does not say that it was sold. `today` is an ISO date.
 */
const planImport = (
  rows: readonly ReadRow[],
  holdings: readonly ImportHolding[],
  accountId: number | null,
  today: string,
): ImportPlan => {
  const here = holdings.filter((holding) => holding.accountId === accountId)
  const others = holdings.filter((holding) => holding.accountId !== accountId)
  const listed = rows.map((read): Position => (read.ok ? read.row : read))

  const lineFor = (read: ReadRow, index: number): ImportLine => {
    const { name, symbol } = read.ok ? read.row : read
    const base = { row: index + 1, name, symbol }
    if (!read.ok) {
      return { ...base, action: 'problem', problem: read.problem }
    }
    const { row } = read
    const [match, second] = here.filter((holding) => samePosition(row, holding))
    if (listed.some((other, at) => at !== index && samePosition(row, other))) {
      return { ...base, action: 'problem', problem: 'repeated' }
    }
    if (second !== undefined || (match !== undefined && row.closedOn !== undefined)) {
      return { ...base, action: 'problem', problem: 'ambiguous' }
    }
    if (match === undefined) {
      const elsewhere = others.filter((other) => samePosition(row, other)).map(({ id }) => id)
      return { ...base, action: 'create', holding: row, elsewhere }
    }
    const changes = changesTo(match, row, today)
    return Object.keys(changes).length === 0
      ? { ...base, action: 'unchanged', holdingId: match.id }
      : {
          ...base,
          action: 'update',
          holdingId: match.id,
          changes,
          ...(changes.quantity !== undefined && row.costBasis === null && match.costBasis !== null
            ? { costKept: true as const }
            : {}),
        }
  }

  return {
    lines: rows.map(lineFor),
    notListed: here
      .filter((holding) => !listed.some((row) => samePosition(row, holding)))
      .map(({ id, name }) => ({ id, name })),
  }
}

/** What the name of a traded fund says of itself. In capitals, since `etc.` is also a word. */
const ETF_NAME = /\b(?:ETF|ETC|ETP)\b/u

/** Families and indexes that only funds are named after. `MSCI Inc.` is a company. */
const ETF_FAMILY =
  /\b(?:UCITS|iShares|SPDR|Xtrackers|Vanguard|Lyxor|FTSE|STOXX|S&P 500|Nasdaq.?100|MSCI (?!inc\b)\w+)\b/iu

const FUND_NAME = /\b(?:fund|fond|fonds|fondo)\b/iu

const namedKind = (name: string): HoldingKind =>
  ETF_NAME.test(name) || ETF_FAMILY.test(name) ? 'etf' : FUND_NAME.test(name) ? 'fund' : 'stock'

/** The kind a new holding gets, also when the list does not say. */
const importKind = ({ kind, symbol, name }: ImportRow): HoldingKind =>
  kind ?? (symbol === null ? 'other' : name === symbol ? 'stock' : namedKind(name))

/** What one row came to when the import was saved. */
type ImportOutcome =
  | { readonly row: number; readonly holdingId: number }
  | { readonly row: number; readonly failure: string }

/** The answer of `POST /api/holdings/import`. */
interface ImportAnswer extends ImportPlan {
  /** Names this plan. Sending it back with the same rows saves them, if nothing changed since. */
  readonly planKey: string
  /** Null for a preview, which saves nothing. */
  readonly outcomes: readonly ImportOutcome[] | null
}

export type {
  ImportAnswer,
  ImportChanges,
  ImportHolding,
  ImportLine,
  ImportMoney,
  ImportOutcome,
  ImportPlan,
  ImportProblem,
  ImportRow,
}
export {
  importKind,
  MAX_HOLDING_AMOUNT,
  MAX_HOLDING_NAME,
  MAX_IMPORT_ROWS,
  MAX_TRADE_ROWS,
  planImport,
  readImportRow,
  samePosition,
}
