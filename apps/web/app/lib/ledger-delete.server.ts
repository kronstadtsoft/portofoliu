import { asNumber, asRecord, query } from './cms-json'
import type { CmsReader } from './cms-read.server'

export type DeleteSubject = 'holding' | 'research'

/** What deleting a holding or a note takes with it, counted the way the CMS hook deletes it. */
export interface Dependents {
  readonly alerts: number
  readonly events: number
  readonly files: number
}

const OTHER: Record<DeleteSubject, DeleteSubject> = { holding: 'research', research: 'holding' }

async function countOf(
  cms: CmsReader,
  collection: string,
  where: Record<string, string>,
): Promise<number> {
  const body = asRecord(
    await cms.read(`/api/${collection}?${query({ depth: '0', limit: '1', ...where })}`),
  )
  return asNumber(body?.['totalDocs']) ?? 0
}

export async function dependentsOf(
  cms: CmsReader,
  subject: DeleteSubject,
  id: string,
): Promise<Dependents> {
  const own = { [`where[${subject}][equals]`]: id }
  const [alerts, events, files] = await Promise.all([
    countOf(cms, 'alerts', own),
    countOf(cms, 'events', { ...own, [`where[${OTHER[subject]}][exists]`]: 'false' }),
    subject === 'research' ? countOf(cms, 'artifacts', own) : Promise.resolve(0),
  ])
  return { alerts, events, files }
}
