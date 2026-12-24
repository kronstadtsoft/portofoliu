import { matchesSearch } from './textSearch'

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

type GroupMode = 'account' | 'category'

function searchGroups<G extends SearchableGroup>(
  groups: readonly G[],
  query: string,
  mode: GroupMode,
): readonly G[] {
  return groups.flatMap((group) => {
    const rows = group.rows.filter((row) =>
      matchesSearch(query, `${row.name} ${row.symbol ?? ''} ${row.about ?? ''}`),
    )
    if (rows.length === 0) {
      return []
    }
    const meta = mode === 'category' ? [holdingCount(rows.length)] : group.meta
    return [{ ...group, ...groupTotals(rows), meta, rows }]
  })
}

export const rowCount = (groups: readonly { readonly rows: readonly unknown[] }[]): number =>
  groups.reduce((sum, group) => sum + group.rows.length, 0)

/** The three sections of the holdings screen, as they arrive. */
interface Sections<G> {
  readonly mode: GroupMode
  readonly groups: readonly G[]
  readonly archivedGroups: readonly G[]
  readonly closedGroups: readonly G[]
}

/**
 * The sections with only the matching rows left, each group totalled again. `count` is every
 * holding found; `total` leaves the closed ones out, as net worth does.
 */
export function searchHoldings<G extends SearchableGroup>(sections: Sections<G>, query: string) {
  const { mode } = sections
  const searching = query.trim() !== ''
  const narrowed = (section: readonly G[]): readonly G[] =>
    searching ? searchGroups(section, query, mode) : section
  const groups = narrowed(sections.groups)
  const archivedGroups = narrowed(sections.archivedGroups)
  const closedGroups = narrowed(sections.closedGroups)
  const held = [...groups, ...archivedGroups]
  return {
    searching,
    groups,
    archivedGroups,
    closedGroups,
    count: rowCount([...held, ...closedGroups]),
    total: held.reduce((sum, group) => sum + group.subtotal, 0),
  }
}
