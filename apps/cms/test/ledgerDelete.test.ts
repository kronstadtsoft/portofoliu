import type { CollectionBeforeDeleteHook } from 'payload'
import { describe, expect, it } from 'vitest'
import { Holdings } from '../src/collections/Holdings'
import { Research } from '../src/collections/Research'
import { removeDependents } from '../src/hooks/ledgerDelete'

interface Call {
  readonly collection: string
  readonly where: unknown
  readonly overrideAccess: unknown
}

const deleting = async (
  hook: CollectionBeforeDeleteHook,
  id: number,
  stuck = '',
  calls: Call[] = [],
): Promise<Call[]> => {
  const req = {
    context: {},
    user: { id: 2, collection: 'users', role: 'member', status: 'active' },
    payload: {
      db: {
        deleteMany: (args: Call) => {
          calls.push({ collection: args.collection, where: args.where, overrideAccess: false })
          return Promise.resolve()
        },
      },
      delete: (args: Call) => {
        calls.push({
          collection: args.collection,
          where: args.where,
          overrideAccess: args.overrideAccess,
        })
        const errors = args.collection === stuck ? [{ id: 1, message: 'storage is down' }] : []
        return Promise.resolve({ docs: [], errors })
      },
    },
  }
  await hook({ id, req } as unknown as Parameters<CollectionBeforeDeleteHook>[0])
  return calls
}

describe('removeDependents', () => {
  it('takes a holding’s alerts, its transactions and the calendar entries that are its alone', async () => {
    expect(await deleting(removeDependents('holding'), 4)).toEqual([
      { collection: 'alerts', where: { holding: { equals: 4 } }, overrideAccess: false },
      {
        collection: 'events',
        where: { and: [{ holding: { equals: 4 } }, { research: { exists: false } }] },
        overrideAccess: false,
      },
      {
        collection: 'transactions',
        where: { and: [{ holding: { equals: 4 } }, { owner: { equals: 2 } }] },
        overrideAccess: false,
      },
    ])
  })

  it('takes a note’s documents too, so their stored files go with them', async () => {
    const calls = await deleting(removeDependents('research'), 9)
    expect(calls.map((call) => call.collection)).toEqual(['alerts', 'events', 'artifacts'])
    expect(calls[1]?.where).toEqual({
      and: [{ research: { equals: 9 } }, { holding: { exists: false } }],
    })
    expect(calls[2]?.where).toEqual({ research: { equals: 9 } })
  })

  it('deletes as the caller, never with access lifted', async () => {
    const calls = await deleting(removeDependents('research'), 9)
    expect(calls.every((call) => call.overrideAccess === false)).toBe(true)
  })

  it.each(['alerts', 'events', 'artifacts'])(
    'refuses the delete when one of its %s could not be deleted',
    async (stuck) => {
      const calls: Call[] = []
      await expect(deleting(removeDependents('research'), 9, stuck, calls)).rejects.toThrow(
        'Not deleted',
      )
      expect(calls.at(-1)?.collection).toBe(stuck)
    },
  )

  it('runs before the delete on both collections, while the links still exist', () => {
    expect(Holdings.hooks?.beforeDelete).toHaveLength(1)
    expect(Research.hooks?.beforeDelete).toHaveLength(1)
    expect(Holdings.hooks?.afterDelete ?? []).toHaveLength(0)
    expect(Research.hooks?.afterDelete ?? []).toHaveLength(0)
  })
})
