import type { CollectionAfterChangeHook } from 'payload'
import { findOwnRows, ownerIdOf } from '../fields/owner'

const CURRENT = 'current'

const ARCHIVED = 'archived'

const idOf = (row: Record<string, unknown>): number | string | null => {
  const id = row['id']
  return typeof id === 'number' || typeof id === 'string' ? id : null
}

const demoteOtherCurrent: CollectionAfterChangeHook = async ({ doc, req }) => {
  const row = doc as Record<string, unknown>
  if (row['status'] !== CURRENT) {
    return doc
  }
  const owner = ownerIdOf(row['owner'])
  const self = idOf(row)
  if (owner === null || self === null) {
    return doc
  }
  const others = await findOwnRows(
    req,
    'policies',
    {
      and: [
        { owner: { equals: owner } },
        { status: { equals: CURRENT } },
        { id: { not_equals: self } },
      ],
    },
    { status: true },
  )
  for (const other of others) {
    const id = idOf(other)
    if (id !== null) {
      await req.payload.update({
        collection: 'policies',
        data: { status: ARCHIVED },
        id,
        overrideAccess: true,
        req,
      })
    }
  }
  return doc
}

export { demoteOtherCurrent }
