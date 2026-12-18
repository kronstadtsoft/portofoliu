type DeleteSubject = 'holding' | 'research'

type DependentCollection = 'alerts' | 'events' | 'artifacts'

type RowId = number | string

type DependentCondition = Record<string, { equals: RowId } | { exists: false }>

type DependentWhere = DependentCondition | { and: DependentCondition[] }

interface DependentRule {
  readonly collection: DependentCollection
  readonly where: (id: RowId) => DependentWhere
}

const OTHER: Readonly<Record<DeleteSubject, DeleteSubject>> = {
  holding: 'research',
  research: 'holding',
}

const rulesFor = (subject: DeleteSubject): readonly DependentRule[] => {
  const own = (id: RowId): DependentCondition => ({ [subject]: { equals: id } })
  const rules: DependentRule[] = [
    { collection: 'alerts', where: own },
    {
      collection: 'events',
      where: (id) => ({ and: [own(id), { [OTHER[subject]]: { exists: false } }] }),
    },
  ]
  return subject === 'research' ? [...rules, { collection: 'artifacts', where: own }] : rules
}

/**
 * What deleting a holding or a research note takes with it: its price alerts, the calendar
 * entries that belong to it alone (one that also names the other kind of subject stays), and
 * for a note the documents filed under it. The CMS deletes by this table and the web app counts
 * by it, so the confirmation and the act cannot drift apart.
 */
const DELETE_DEPENDENTS: Readonly<Record<DeleteSubject, readonly DependentRule[]>> = {
  holding: rulesFor('holding'),
  research: rulesFor('research'),
}

export type { DeleteSubject, DependentCollection, DependentRule, DependentWhere }
export { DELETE_DEPENDENTS }
