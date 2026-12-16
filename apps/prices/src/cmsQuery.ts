import { asRecord, inBatches, readPages } from '@portfolio/shared'
import { allDocs, relationId } from './cmsTypes'

const LATEST_PAGE_FACTOR = 10

type Requester = (method: string, path: string, body?: unknown) => Promise<unknown>

const query = (params: Record<string, string>): string => new URLSearchParams(params).toString()

const latestQuery = (where: Record<string, string>, limit: number): string =>
  query({ ...where, sort: '-fetchedAt', depth: '0', limit: String(limit) })

const firstPerKey = <T>(
  docs: readonly unknown[],
  read: (doc: unknown) => T | null,
  keyOf: (doc: T) => string,
): ReadonlyMap<string, T> => {
  const latest = new Map<string, T>()

  for (const raw of docs) {
    const doc = read(raw)

    if (doc !== null && !latest.has(keyOf(doc))) {
      latest.set(keyOf(doc), doc)
    }
  }

  return latest
}

const readAllPages = async (
  request: Requester,
  collection: string,
  params: Record<string, string>,
): Promise<readonly unknown[]> => {
  const { payloads } = await readPages((paging) =>
    request('GET', `/api/${collection}?${query({ ...params, ...paging })}`),
  )

  return payloads.flatMap(allDocs)
}

const listByOwner = async <T>(
  request: Requester,
  collection: string,
  where: Record<string, string>,
  owners: readonly number[],
  read: (doc: unknown) => T | null,
): Promise<ReadonlyMap<number, readonly T[]>> => {
  const grouped = new Map<number, T[]>(owners.map((owner) => [owner, []]))

  for (const batch of inBatches(owners)) {
    const docs = await readAllPages(request, collection, {
      ...where,
      'where[owner][in]': batch.join(','),
      depth: '0',
      sort: 'id',
    })

    for (const raw of docs) {
      const owner = relationId(asRecord(raw)?.['owner'])
      const rows = owner === undefined ? undefined : grouped.get(owner)
      const doc = rows === undefined ? null : read(raw)

      if (doc !== null) {
        rows?.push(doc)
      }
    }
  }

  return grouped
}

const listLatestIn = async <F extends string, T extends Record<F, string>>(
  request: Requester,
  collection: string,
  field: F,
  values: readonly string[],
  where: Record<string, string>,
  read: (doc: unknown) => T | null,
): Promise<ReadonlyMap<string, T>> => {
  const docs: unknown[] = []

  for (const batch of inBatches(values)) {
    const payload = await request(
      'GET',
      `/api/${collection}?${latestQuery(
        { ...where, [`where[${field}][in]`]: batch.join(',') },
        batch.length * LATEST_PAGE_FACTOR,
      )}`,
    )

    docs.push(...allDocs(payload))
  }

  return firstPerKey(docs, read, (doc) => doc[field])
}

const patchIn = async (
  request: Requester,
  collection: string,
  ids: readonly number[],
  body: unknown,
): Promise<void> => {
  for (const batch of inBatches(ids)) {
    await request(
      'PATCH',
      `/api/${collection}?${query({ 'where[id][in]': batch.join(','), depth: '0' })}`,
      body,
    )
  }
}

export type { Requester }
export { latestQuery, listByOwner, listLatestIn, patchIn, query, readAllPages }
