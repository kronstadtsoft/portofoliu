import { toCurrencyCode } from './currencies'
import { asFiniteNumber, asRecord } from './json'
import { type CurrencyCode, HOLDING_KINDS, type HoldingKind, LIABILITY_KIND } from './types'

/** The most rows one import takes, so that it ends within the time a request has. */
const MAX_IMPORT_ROWS = 100

const MAX_IMPORT_NAME = 200

// Above any real holding, and low enough that a ledger of them still adds up to a finite sum.
const MAX_IMPORT_AMOUNT = 1e13

interface ImportMoney {
  readonly amount: number
  readonly currency: CurrencyCode
}

/** One position as a broker or a spreadsheet lists it. With a symbol it is priced by the feed. */
interface ImportRow {
  readonly name: string
  readonly symbol: string | null
  readonly kind: HoldingKind
  readonly quantity: number | null
  readonly costBasis: ImportMoney | null
  readonly manualValue: ImportMoney | null
}

type ImportProblem =
  | 'no-name'
  | 'kind'
  | 'quantity'
  | 'cost'
  | 'value'
  | 'debt-with-symbol'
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
      readonly problem: ImportProblem
    }

/** An open holding the import is compared with. */
interface ImportHolding {
  readonly id: number
  readonly name: string
  readonly symbol: string | null
  readonly accountId: number | null
  readonly quantity: number
  readonly costBasis: ImportMoney | null
  readonly manualValue: ImportMoney | null
}

interface ImportChange<T> {
  readonly from: T | null
  readonly to: T
}

interface ImportChanges {
  readonly quantity?: ImportChange<number>
  readonly costBasis?: ImportChange<ImportMoney>
  readonly manualValue?: ImportChange<ImportMoney>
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
  value !== undefined && value >= 0 && value <= MAX_IMPORT_AMOUNT

const absent = (value: unknown): boolean => value === undefined || value === null

const moneyOf = (value: unknown): ImportMoney | 'bad' | null => {
  if (absent(value)) {
    return null
  }
  const record = asRecord(value)
  const amount = asFiniteNumber(record?.['amount'])
  const currency = toCurrencyCode(trimmed(record?.['currency']).toUpperCase())
  return within(amount) && currency !== undefined ? { amount, currency } : 'bad'
}

const kindOf = (value: unknown): HoldingKind | null => {
  if (absent(value)) {
    return 'stock'
  }
  return HOLDING_KINDS.find((kind) => kind === value) ?? null
}

const readImportRow = (value: unknown): ReadRow => {
  const record = asRecord(value) ?? {}
  const symbol = trimmed(record['symbol']).toUpperCase()
  const name = (trimmed(record['name']) || symbol).slice(0, MAX_IMPORT_NAME)
  const refused = (problem: ImportProblem): ReadRow => ({
    ok: false,
    name,
    symbol: symbol === '' ? null : symbol,
    problem,
  })
  const kind = kindOf(record['kind'])
  const quantity = asFiniteNumber(record['quantity'])
  const costBasis = moneyOf(record['costBasis'])
  const manualValue = moneyOf(record['manualValue'])
  if (name === '') {
    return refused('no-name')
  }
  if (kind === null) {
    return refused('kind')
  }
  if (symbol !== '' && kind === LIABILITY_KIND) {
    return refused('debt-with-symbol')
  }
  // Priced by the feed, the value is price times quantity, so a missing quantity is a wrong value.
  if (symbol === '' ? !absent(record['quantity']) && !within(quantity) : !within(quantity)) {
    return refused('quantity')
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
    },
  }
}

/** What makes two entries the same position: the symbol, or the name of one valued by hand. */
const identityOf = ({
  name,
  symbol,
}: {
  readonly name: string
  readonly symbol: string | null
}): string =>
  symbol === null || symbol.trim() === ''
    ? `name:${name.trim().toLowerCase()}`
    : `symbol:${symbol.trim().toUpperCase()}`

const sameMoney = (left: ImportMoney | null, right: ImportMoney): boolean =>
  left !== null && left.amount === right.amount && left.currency === right.currency

const changesTo = (held: ImportHolding, row: ImportRow): ImportChanges => ({
  ...(row.quantity === null || row.quantity === held.quantity
    ? {}
    : { quantity: { from: held.quantity, to: row.quantity } }),
  ...(row.costBasis === null || sameMoney(held.costBasis, row.costBasis)
    ? {}
    : { costBasis: { from: held.costBasis, to: row.costBasis } }),
  ...(row.manualValue === null || sameMoney(held.manualValue, row.manualValue)
    ? {}
    : { manualValue: { from: held.manualValue, to: row.manualValue } }),
})

const grouped = <T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const key = keyOf(item)
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return groups
}

/**
 * What importing the rows into an account would do to the open holdings. It never closes one,
 * because a list that leaves a position out does not say that it was sold.
 */
const planImport = (
  rows: readonly ReadRow[],
  holdings: readonly ImportHolding[],
  accountId: number | null,
): ImportPlan => {
  const here = holdings.filter((holding) => holding.accountId === accountId)
  const held = grouped(here, identityOf)
  const heldElsewhere = grouped(
    holdings.filter((holding) => holding.accountId !== accountId),
    identityOf,
  )
  const listed = grouped(
    rows.map((read) => (read.ok ? read.row : read)),
    identityOf,
  )

  const lineFor = (read: ReadRow, index: number): ImportLine => {
    if (!read.ok) {
      const { name, symbol, problem } = read
      return { row: index + 1, name, symbol, action: 'problem', problem }
    }
    const { row } = read
    const base = { row: index + 1, name: row.name, symbol: row.symbol }
    const identity = identityOf(row)
    const [match, second] = held.get(identity) ?? []
    if ((listed.get(identity) ?? []).length > 1) {
      return { ...base, action: 'problem', problem: 'repeated' }
    }
    if (second !== undefined) {
      return { ...base, action: 'problem', problem: 'ambiguous' }
    }
    if (match === undefined) {
      const elsewhere = (heldElsewhere.get(identity) ?? []).map((holding) => holding.id)
      return { ...base, action: 'create', holding: row, elsewhere }
    }
    const changes = changesTo(match, row)
    return Object.keys(changes).length === 0
      ? { ...base, action: 'unchanged', holdingId: match.id }
      : { ...base, action: 'update', holdingId: match.id, changes }
  }

  return {
    lines: rows.map(lineFor),
    notListed: here
      .filter((holding) => !listed.has(identityOf(holding)))
      .map(({ id, name }) => ({ id, name })),
  }
}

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
  ImportChange,
  ImportChanges,
  ImportHolding,
  ImportLine,
  ImportMoney,
  ImportOutcome,
  ImportPlan,
  ImportProblem,
  ImportRow,
  ReadRow,
}
export { MAX_IMPORT_ROWS, planImport, readImportRow }
