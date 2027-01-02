import {
  type CurrencyCode,
  type HistoryInstrument,
  type HistoryRow,
  HOLDING_KIND_LABELS,
  HOLDING_KINDS,
  type HoldingKind,
  type ImportMoney,
  importKind,
  LIABILITY_KIND,
  MAX_IMPORT_ROWS,
  newEntriesIn,
  planHistory,
  tradedPosition,
} from '@portfolio/shared'
import type { AccountDoc } from './cms-docs.server'
import { textOf } from './ledger-fields'
import type { SelectOption } from './select-options'

/** The page of the website can add what a list of trades names and the ledger does not have. */
export const CAN_ADD = 'canAdd'

export const ADD = 'add'

/** Named for each holding that was shown with one like it, so that ticking it means another. */
export const ALIKE = 'alike'

export const newSymbolField = (place: number): string => `newSymbol.${place}`

export const newKindField = (place: number): string => `newKind.${place}`

/** Until it is saved, a holding to add goes by its place in the list, below zero. */
export const draftIdOf = (place: number): number => -(place + 1)

/** A holding that the trades of a list lead to and the ledger does not have. */
export interface NewHolding {
  readonly place: number
  readonly label: string
  readonly name: string
  readonly isin: string | null
  readonly symbol: string
  readonly kind: HoldingKind
  readonly quantity: number
  /** What the units that are left cost. Null when the trades are in more than one currency. */
  readonly cost: ImportMoney | null
  /** The day of the last sale, when it left nothing. */
  readonly closedOn: string | null
  readonly currency: CurrencyCode
  /** The ledger has one like it already, such as in another account. */
  readonly alike: boolean
  readonly adding: boolean
}

export const NEW_KIND_OPTIONS: readonly SelectOption[] = HOLDING_KINDS.filter(
  (kind) => kind !== LIABILITY_KIND,
).map((kind) => ({ value: kind, label: HOLDING_KIND_LABELS[kind] }))

const kindIn = (form: FormData, place: number): HoldingKind | undefined =>
  HOLDING_KINDS.find((kind) => kind === textOf(form, newKindField(place)))

export interface ListedInstrument extends HistoryInstrument {
  readonly place: number
  /** Its place on the page that was answered, or -1 when that page did not have it. */
  readonly was: number
}

/** What the page says of adding an instrument, or null when it did not offer that. */
export const answerAt = (
  form: FormData,
  was: number,
): { readonly symbol: string; readonly adding: boolean; readonly alike: boolean } | null =>
  form.has(newSymbolField(was))
    ? {
        symbol: textOf(form, newSymbolField(was)).toUpperCase(),
        adding: form.getAll(ADD).map(String).includes(String(was)),
        alike: form.getAll(ALIKE).map(String).includes(String(was)),
      }
    : null

/** By the name alone. What is traded has a symbol, even where the list leaves it out. */
export const kindGuessed = (name: string, symbol = ''): HoldingKind =>
  importKind({
    name,
    symbol: symbol || 'unknown',
    kind: null,
    quantity: null,
    costBasis: null,
    manualValue: null,
  })

interface Listed {
  readonly rows: readonly HistoryRow[]
  readonly instruments: readonly ListedInstrument[]
  /** Whether the ledger already has anything of this symbol or name. */
  readonly isHeld: (security: Pick<HistoryRow, 'symbol' | 'name' | 'isin'>) => boolean
}

/**
 * The holdings that can be added. One whose trades sell more than they buy is not among them,
 * since what is held cannot be told, and neither is one without a purchase.
 */
export function newHoldingsIn(
  form: FormData,
  { rows, instruments, isHeld }: Listed,
): readonly NewHolding[] {
  if (!form.has(CAN_ADD)) {
    return []
  }
  const entries = newEntriesIn(planHistory(rows, []))
  return instruments
    .flatMap(({ place, was, label, holdingId }): NewHolding[] => {
      const id = draftIdOf(place)
      const own = entries.filter((entry) => entry.holdingId === id)
      const position = tradedPosition(own)
      const row = rows.find((one) => one.holdingId === id)
      if (holdingId !== null || position === null || row === undefined) {
        return []
      }
      const answer = answerAt(form, was)
      const symbol = answer === null ? row.symbol.toUpperCase() : answer.symbol
      const name = row.name || row.symbol || (row.isin ?? '')
      const { quantity, cost } = position
      const alike = isHeld({ symbol, name, isin: row.isin })
      return [
        {
          place,
          label,
          name,
          isin: row.isin,
          symbol,
          kind: (answer === null ? undefined : kindIn(form, was)) ?? kindGuessed(name, symbol),
          quantity,
          cost: quantity === 0 ? null : cost,
          closedOn: quantity === 0 ? position.lastDay : null,
          currency: position.currency,
          alike,
          // Left out on the page before, where it still had a holding, is an answer too.
          adding: answer === null ? was === -1 && !alike : answer.adding,
        },
      ]
    })
    .slice(0, MAX_IMPORT_ROWS)
}

/** The ones to add that have no symbol yet. One that was sold completely needs none. */
export const unpriced = (holdings: readonly NewHolding[]): readonly NewHolding[] =>
  holdings.filter(({ symbol, closedOn, adding }) => adding && symbol === '' && closedOn === null)

/** The row the ledger's own import of holdings takes. */
export const newHoldingRow = ({
  name,
  symbol,
  kind,
  quantity,
  cost,
  closedOn,
  currency,
}: NewHolding): Record<string, unknown> => ({
  name,
  symbol,
  kind,
  quantity,
  costBasis: cost ?? undefined,
  closedOn: closedOn ?? undefined,
  // Nothing is left of it, so nothing has to price it. An open one needs a symbol.
  ...(symbol === '' && closedOn !== null ? { manualValue: { amount: 0, currency } } : {}),
})

/** The account the new holdings go to: the one picked, or the first open one. */
export const newAccountOf = (form: FormData, accounts: readonly AccountDoc[]): number | null => {
  const open = accounts.filter(({ archived }) => !archived)
  const picked = textOf(form, 'account')
  return form.has('account')
    ? (open.find(({ id }) => String(id) === picked)?.id ?? null)
    : (open[0]?.id ?? null)
}
