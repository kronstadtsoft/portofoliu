import {
  type LedgerTransaction,
  matchesSearch,
  TRANSACTION_TYPES,
  type TransactionType,
} from '@portfolio/shared'
import type { ActivityData } from './types'

/** What the list of transactions is narrowed to. An empty text leaves that part out. */
export interface EntryFilter {
  /** Words from the name or the symbol of a holding. */
  readonly query: string
  readonly type: string
  readonly year: string
}

export const NO_FILTER: EntryFilter = { query: '', type: '', year: '' }

export const isFiltered = ({ query, type, year }: EntryFilter): boolean =>
  query.trim() !== '' || type !== '' || year !== ''

const yearOf = ({ day }: LedgerTransaction): string => day.slice(0, 4)

/** The kinds and the years that the entries have, so that no choice leads to an empty list. */
export function choicesOf(entries: readonly LedgerTransaction[]): {
  readonly types: readonly TransactionType[]
  readonly years: readonly string[]
} {
  const types = new Set(entries.map(({ type }) => type))
  return {
    types: TRANSACTION_TYPES.filter((type) => types.has(type)),
    years: [...new Set(entries.map(yearOf))].sort().reverse(),
  }
}

export function narrowed(
  { entries, names, symbols = [] }: Pick<ActivityData, 'entries' | 'names' | 'symbols'>,
  filter: EntryFilter,
): readonly LedgerTransaction[] {
  const { query, type, year } = filter
  const symbolOf = new Map(symbols)
  const named = new Set(
    names
      .filter(([id, name]) => matchesSearch(query, `${name} ${symbolOf.get(id) ?? ''}`))
      .map(([id]) => id),
  )
  return entries.filter(
    (entry) =>
      (query.trim() === '' || named.has(entry.holdingId)) &&
      (type === '' || entry.type === type) &&
      (year === '' || yearOf(entry) === year),
  )
}
