import {
  DELETE_DEPENDENTS,
  type DeleteSubject,
  type DependentCollection,
  type DependentWhere,
} from '@portfolio/shared'
import { asNumber, asRecord, query } from './cms-json'
import type { CmsReader } from './cms-read.server'

/** What deleting a holding or a note takes with it, counted by the rule the CMS hook deletes by. */
export interface Dependents {
  readonly alerts: number
  readonly events: number
  readonly files: number
  readonly transactions: number
}

function whereParams(value: unknown, key: string, out: Record<string, string>): void {
  if (typeof value === 'object' && value !== null) {
    for (const [name, inner] of Object.entries(value)) {
      whereParams(inner, `${key}[${name}]`, out)
    }
  } else {
    out[key] = String(value)
  }
}

async function countOf(
  cms: CmsReader,
  collection: DependentCollection,
  where: DependentWhere,
): Promise<number> {
  const params: Record<string, string> = {}
  whereParams(where, 'where', params)
  const body = asRecord(await cms.read(`/api/${collection}/count?${query(params)}`))
  return asNumber(body?.['totalDocs']) ?? 0
}

export async function dependentsOf(
  cms: CmsReader,
  subject: DeleteSubject,
  id: string,
): Promise<Dependents> {
  const counts = new Map(
    await Promise.all(
      DELETE_DEPENDENTS[subject].map(
        async ({ collection, where }) =>
          [collection, await countOf(cms, collection, where(id))] as const,
      ),
    ),
  )
  return {
    alerts: counts.get('alerts') ?? 0,
    events: counts.get('events') ?? 0,
    files: counts.get('artifacts') ?? 0,
    transactions: counts.get('transactions') ?? 0,
  }
}
