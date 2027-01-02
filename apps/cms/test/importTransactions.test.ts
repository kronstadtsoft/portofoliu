import type { RecordedEntry } from '@portfolio/shared'
import { type PayloadRequest, ValidationError } from 'payload'
import { describe, expect, it, vi } from 'vitest'
import { importTransactions } from '../src/auth/importTransactions'

const MEMBER = 2

const member = { id: MEMBER, collection: 'users', role: 'member', status: 'active' }

const entry = (requestId: string, over: Record<string, unknown> = {}) => ({
  requestId,
  holding: 4,
  type: 'buy',
  date: '2025-01-03T00:00:00.000Z',
  quantity: 2,
  amount: 100,
  currency: 'EUR',
  ...over,
})

const staged = (user: unknown = member) => {
  const saved: Record<string, unknown>[] = []
  const create = vi.fn((args: Record<string, unknown>) => {
    const data = args['data'] as Record<string, unknown>
    if (data['holding'] === 99) {
      throw new ValidationError({
        collection: 'transactions',
        errors: [{ message: 'No such holding.', path: 'holding' }],
      })
    }
    if (saved.some((row) => row['requestId'] === data['requestId'])) {
      throw new Error('D1_ERROR: UNIQUE constraint failed')
    }
    saved.push(data)
    return Promise.resolve(data)
  })
  const send = async (entries: unknown) => {
    const response = await importTransactions.handler({
      body: JSON.stringify({ entries }),
      context: {},
      headers: new Headers({ 'Content-Type': 'application/json' }),
      method: 'POST',
      payload: {
        create,
        find: ({ where }: { where: { and: { requestId?: { equals: string } }[] } }) =>
          Promise.resolve({
            docs: saved.filter((row) => row['requestId'] === where.and[1]?.requestId?.equals),
          }),
        logger: { error: vi.fn() },
      },
      text: () => Promise.resolve(JSON.stringify({ entries })),
      json: () => Promise.resolve({ entries }),
      user,
    } as unknown as PayloadRequest)
    return {
      status: response.status,
      outcomes: ((await response.json()) as { outcomes?: RecordedEntry[] }).outcomes,
    }
  }
  return { saved, create, send }
}

describe('a history of transactions', () => {
  it('is recorded in order, as the member’s own, without changing a holding', async () => {
    const { saved, create, send } = staged()
    const { outcomes } = await send([
      entry('import-1:0', { changesHolding: true, owner: 3 }),
      entry('import-1:1', { type: 'dividend', quantity: null, taxWithheld: 15, notes: 'May' }),
    ])
    expect(outcomes).toEqual([{ requestId: 'import-1:0' }, { requestId: 'import-1:1' }])
    expect(saved).toMatchObject([
      { owner: MEMBER, changesHolding: false, type: 'buy' },
      { owner: MEMBER, changesHolding: false, type: 'dividend', taxWithheld: 15, notes: 'May' },
    ])
    expect(create.mock.calls[0]?.[0]).toMatchObject({ overrideAccess: false })
  })

  it('records each entry once, and goes on after one that is refused', async () => {
    const { saved, send } = staged()
    await send([entry('import-1:0')])
    const { outcomes } = await send([
      entry('import-1:0'),
      entry('import-1:1', { holding: 99 }),
      entry('import-1:2', { currency: 'XYZ' }),
      entry('import-1:3'),
    ])
    expect(outcomes).toEqual([
      { requestId: 'import-1:0' },
      { requestId: 'import-1:1', failure: 'No such holding.' },
      { requestId: 'import-1:2', failure: 'This row is not a transaction.' },
      { requestId: 'import-1:3' },
    ])
    expect(saved).toHaveLength(2)
  })

  it('refuses too many entries, shared or missing ids, and whoever may not write', async () => {
    const many = Array.from({ length: 51 }, (_, at) => entry(`import-1:${at}`))
    for (const wrong of [[], many, [entry('import-1:0'), entry('import-1:0')], [entry('x')]]) {
      expect((await staged().send(wrong)).status).toBe(400)
    }
    expect((await staged(null).send([entry('import-1:0')])).status).toBe(401)
    const reader = { ...member, status: 'suspended' }
    const { saved, send } = staged(reader)
    expect((await send([entry('import-1:0')])).status).toBe(403)
    expect(saved).toHaveLength(0)
  })
})
