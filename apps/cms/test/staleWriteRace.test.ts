import { EXPECTED_UPDATED_AT_HEADER } from '@portfolio/shared'
import {
  type PayloadRequest,
  type SanitizedCollectionConfig,
  updateByIDOperation,
  type Where,
} from 'payload'
import { describe, expect, it } from 'vitest'
import { refuseStaleWrite, STALE_WRITE } from '../src/hooks/staleWrite'
import { matches } from './fakes/payload'

// Two saves made from the same form version both pass the beforeValidate check when they read
// the row before either writes. The patched update must let exactly one of them land.

const ID = 3
const OPENED = '2026-12-17T09:00:00.000Z'

const holdings = (): SanitizedCollectionConfig => {
  const fields = ['name', 'quantity', 'splitDecisions'].map((name) => ({
    name,
    type: name === 'quantity' ? 'number' : name === 'splitDecisions' ? 'json' : 'text',
    hooks: {},
    access: {},
  }))
  const none = { beforeOperation: [], beforeChange: [], afterOperation: [] }
  return {
    slug: 'holdings',
    access: {},
    custom: {},
    endpoints: [],
    fields,
    flattenedFields: fields,
    hooks: {
      ...none,
      beforeValidate: [refuseStaleWrite],
      afterChange: [],
      afterRead: [],
      beforeRead: [],
    },
    lockDocuments: false,
    timestamps: true,
    upload: false,
    versions: undefined,
  } as unknown as SanitizedCollectionConfig
}

// Each save reads the row, then waits until the other has read it too, so both see the version
// the form opened before either writes.
const ledger = (readers: number) => {
  const row: Record<string, unknown> = {
    id: ID,
    name: 'Apple',
    quantity: 100,
    splitDecisions: null,
    updatedAt: OPENED,
    createdAt: OPENED,
  }
  const claims: unknown[] = []
  let waiting = readers
  let release: () => void = () => undefined
  const allRead = new Promise<void>((resolve) => {
    release = resolve
  })
  const config = holdings()
  const payload = {
    config: { localization: false, routes: { graphQL: '/graphql' } },
    collections: { holdings: { config } },
    logger: { error: () => undefined },
    db: {
      findOne: async () => {
        const snapshot = { ...row }
        waiting -= 1
        if (waiting <= 0) {
          release()
        }
        await allRead
        return snapshot
      },
      // As the adapter does: with no id, the write is conditional on `where`.
      updateOne: ({
        data,
        id,
        where,
      }: {
        data: Record<string, unknown>
        id?: unknown
        where?: Where
      }) => {
        if (id === undefined && where !== undefined) {
          if (!matches(row, where)) {
            return Promise.resolve(null)
          }
          claims.push(data['updatedAt'])
        }
        Object.assign(row, data)
        return Promise.resolve({ ...row })
      },
    },
  }
  const save = (data: Record<string, unknown>, expected = OPENED) =>
    updateByIDOperation({
      collection: { config } as never,
      data: data as never,
      depth: 0,
      disableTransaction: true,
      id: ID,
      overrideAccess: true,
      req: {
        context: {},
        headers: new Headers({ [EXPECTED_UPDATED_AT_HEADER]: expected }),
        payload,
        payloadDataLoader: undefined,
        query: {},
        routeParams: { collection: 'holdings', id: String(ID) },
        t: (key: string) => key,
        user: { id: 1, collection: 'users' },
      } as unknown as PayloadRequest,
    })
  return { claims, row, save }
}

const race = async (first: Record<string, unknown>, second: Record<string, unknown>) => {
  const { row, save } = ledger(2)
  const outcomes = await Promise.allSettled([save(first), save(second)])
  return { row, outcomes }
}

describe('two saves from the same version of a holding', () => {
  it('lands one edit and refuses the other with the stale-write answer', async () => {
    const { row, outcomes } = await race({ name: 'Apple Inc.' }, { name: 'AAPL' })
    const refused = outcomes.filter((outcome) => outcome.status === 'rejected')

    expect(refused).toHaveLength(1)
    expect(refused[0]).toMatchObject({ reason: { status: 409, message: STALE_WRITE } })
    expect(row['updatedAt']).not.toBe(OPENED)
  })

  it('never applies a split and its undo both', async () => {
    const decision = (choice: string) => ({ AAPL: { at: '2026-12-16T00:00:00.000Z', choice } })
    const { row, outcomes } = await race(
      { quantity: 400, splitDecisions: decision('applied') },
      { quantity: 25, splitDecisions: decision('undone') },
    )
    const landed = outcomes.findIndex((outcome) => outcome.status === 'fulfilled')

    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1)
    expect(row['quantity']).toBe(landed === 0 ? 400 : 25)
  })

  // The MCP's expectedQuantity check reads the row, compares its quantity and sends the stamp it
  // read; two assistants that both checked 100 must not both apply their change to it.
  it('keeps one of two quantity changes checked against the same quantity', async () => {
    const { row, outcomes } = await race({ quantity: 110 }, { quantity: 80 })
    const landed = outcomes.findIndex((outcome) => outcome.status === 'fulfilled')
    const refused = outcomes.filter((outcome) => outcome.status === 'rejected')

    expect(refused).toHaveLength(1)
    expect(refused[0]).toMatchObject({ reason: { status: 409 } })
    expect(row['quantity']).toBe(landed === 0 ? 110 : 80)
  })

  it('refuses a save made from the claimed row before the real write landed', async () => {
    const { claims, row, save } = ledger(0)
    await save({ name: 'Apple Inc.' })

    expect(claims).toHaveLength(1)
    expect(row['updatedAt']).not.toBe(claims[0])
    await expect(save({ name: 'AAPL' }, claims[0] as string)).rejects.toMatchObject({
      status: 409,
      message: STALE_WRITE,
    })
    expect(row['name']).toBe('Apple Inc.')
  })
})
