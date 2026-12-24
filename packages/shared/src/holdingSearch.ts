const DIACRITIC_SHAPE = /[\u0300-\u036f]/g

/** Text as a search compares it: no accents, no case, so "timisoara" finds "Timișoara". */
export const folded = (text: string): string =>
  text.normalize('NFD').replace(DIACRITIC_SHAPE, '').toLowerCase()

/** Whether every word of the query appears somewhere in the text, in any order. */
export function matchesSearch(query: string, text: string): boolean {
  const haystack = folded(text)
  return folded(query)
    .split(/\s+/)
    .every((word) => haystack.includes(word))
}

export const holdingCount = (count: number): string => `${count} holding${count === 1 ? '' : 's'}`

interface TotalledRow {
  readonly value: number | null
  readonly owed: boolean
}

export interface GroupTotals {
  readonly subtotal: number
  readonly gross: number
  readonly owed: number
  readonly unvaluedCount: number
}

export function groupTotals(rows: readonly TotalledRow[]): GroupTotals {
  const sum = (wanted: boolean): number =>
    rows.reduce((total, row) => (row.owed === wanted ? total + (row.value ?? 0) : total), 0)
  const gross = sum(false)
  const owed = sum(true)
  return {
    subtotal: gross - owed,
    gross,
    owed,
    unvaluedCount: rows.filter((row) => row.value === null).length,
  }
}

interface SearchableRow extends TotalledRow {
  readonly name: string
  readonly symbol: string | null
  /** The account, institution and kind, which a member may search by too. */
  readonly about?: string
}

interface SearchableGroup extends GroupTotals {
  readonly meta: readonly string[]
  readonly rows: readonly SearchableRow[]
}

/** The groups with only the matching rows left, each totalled again. An empty query keeps all. */
export function searchGroups<G extends SearchableGroup>(
  groups: readonly G[],
  query: string,
  mode: 'account' | 'category',
): readonly G[] {
  if (query.trim() === '') {
    return groups
  }
  return groups.flatMap((group) => {
    const rows = group.rows.filter((row) =>
      matchesSearch(query.trim(), `${row.name} ${row.symbol ?? ''} ${row.about ?? ''}`),
    )
    return rows.length === 0
      ? []
      : [
          {
            ...group,
            ...groupTotals(rows),
            meta: mode === 'category' ? [holdingCount(rows.length)] : group.meta,
            rows,
          },
        ]
  })
}

/** How many holdings a search found, and what the ones still held come to. */
export function searchResult(
  held: readonly SearchableGroup[],
  closed: readonly SearchableGroup[],
): { readonly count: number; readonly total: number } {
  return {
    count: [...held, ...closed].reduce((sum, group) => sum + group.rows.length, 0),
    total: held.reduce((sum, group) => sum + group.subtotal, 0),
  }
}
