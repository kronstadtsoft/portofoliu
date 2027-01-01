import type { CollectionAfterChangeHook, PayloadRequest } from 'payload'
import { APIError } from 'payload'
import { describe, expect, it } from 'vitest'
import { Transactions } from '../src/collections/Transactions'
import { applyTrade } from '../src/hooks/trade'
import { beforeValidate } from './fakes/chain'
import { createFakePayload, type OwnedRow } from './fakes/payload'
import { messageOf } from './fakes/symbolCheck'

const MEMBER = { id: 2, role: 'member', status: 'active' } as const

const HELD = {
  collection: 'holdings',
  id: 20,
  owner: 2,
  kind: 'stock',
  quantity: 4,
  costBasis: { amount: 400, currency: 'EUR' },
  closedAt: null,
  updatedAt: '2026-12-01T08:00:00.000Z',
}

const LEDGER = [
  HELD,
  { ...HELD, id: 21, closedAt: '2026-11-01T00:00:00.000Z' },
  { ...HELD, id: 22, kind: 'liability' },
  { ...HELD, id: 23, owner: 3 },
  { ...HELD, id: 24, costBasis: { amount: null, currency: null } },
  {
    ...HELD,
    id: 25,
    valuation: 'price-feed',
    symbol: 'SPLT',
    lifecycle: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    ...HELD,
    id: 26,
    valuation: 'price-feed',
    symbol: 'SPLT',
    lifecycle: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    splitDecisions: { '2026-12-01T00:00:00.000Z': 'applied' },
  },
  { collection: 'market-history', series: 'EUR-USD', days: { '2026-12-09': 1.25 } },
  { collection: 'prices', symbol: 'SPLT', splitAt: '2026-12-01T00:00:00.000Z', splitRatio: 2 },
] as unknown as readonly OwnedRow[]

const BUY = {
  holding: 20,
  type: 'buy',
  date: '2026-12-10',
  quantity: 1,
  amount: 150,
  currency: 'EUR',
}

const ledger = () => createFakePayload(LEDGER, MEMBER)

const recorded = async (entry: Record<string, unknown>) => {
  const fake = ledger()
  const data = await beforeValidate(Transactions, fake.req, { data: entry })
  await stored(fake.req, data)
  return { data, updates: fake.updates, deletes: fake.deletes }
}

const stored = (req: PayloadRequest, data: Record<string, unknown>, operation = 'create') =>
  applyTrade({
    doc: { ...data, id: 9 },
    operation,
    req,
  } as unknown as Parameters<CollectionAfterChangeHook>[0])

const refusal = (entry: Record<string, unknown>, originalDoc?: Record<string, unknown>) =>
  beforeValidate(Transactions, ledger().req, { data: entry, originalDoc }).then(() => '', messageOf)

describe('recording a trade', () => {
  it('adds a purchase to the holding, as the member', async () => {
    const { data, updates } = await recorded(BUY)
    expect(data).toMatchObject({ date: '2026-12-10T00:00:00.000Z', changesHolding: true })
    expect(updates).toEqual([
      {
        collection: 'holdings',
        id: 20,
        overrideAccess: false,
        data: {
          quantity: 5,
          costBasis: { amount: 550, currency: 'EUR', asOf: '2026-12-10T00:00:00.000Z' },
        },
      },
    ])
  })

  it('adds what was paid in another currency at the rate of its day', async () => {
    const { data, updates } = await recorded({ ...BUY, currency: 'USD' })
    expect(data).toMatchObject({ amount: 150, currency: 'USD' })
    expect(updates[0]?.data).toMatchObject({
      quantity: 5,
      costBasis: { amount: 520, currency: 'EUR' },
    })
  })

  it('takes a sale off at the average cost, whatever currency it was paid in', async () => {
    const { updates } = await recorded({ ...BUY, type: 'sell', currency: 'USD' })
    expect(updates[0]?.data).toMatchObject({ quantity: 3, costBasis: { amount: 300 } })
    expect(updates[0]?.data).not.toHaveProperty('closedAt')
  })

  it('closes the holding on the day its last unit is sold', async () => {
    const { updates } = await recorded({ ...BUY, type: 'sell', quantity: 4 })
    expect(updates[0]?.data).toMatchObject({ quantity: 0, closedAt: '2026-12-10T00:00:00.000Z' })
  })

  it('changes a holding whose split was answered', async () => {
    expect((await recorded({ ...BUY, holding: 26 })).updates).toHaveLength(1)
  })

  it('leaves a cost nobody recorded alone', async () => {
    const { updates } = await recorded({ ...BUY, holding: 24 })
    expect(updates[0]?.data).toEqual({ quantity: 5 })
  })

  it('leaves the holding alone when it already includes the trade, and for income', async () => {
    expect((await recorded({ ...BUY, changesHolding: false, holding: 21 })).updates).toEqual([])
    const income = await recorded({ ...BUY, type: 'dividend' })
    expect(income.updates).toEqual([])
    expect(income.data).toMatchObject({ quantity: null, changesHolding: false })
  })

  it('keeps the tax withheld on income only, and never below zero', async () => {
    const paid = { ...BUY, type: 'dividend', taxWithheld: 15 }
    expect((await recorded(paid)).data).toMatchObject({ taxWithheld: 15 })
    expect((await recorded({ ...BUY, taxWithheld: 15 })).data).toMatchObject({ taxWithheld: null })
    const original = { ...paid, id: 9, owner: 2, changesHolding: false }
    const corrected = (data: Record<string, unknown>) =>
      beforeValidate(Transactions, ledger().req, {
        data,
        originalDoc: original,
      })
    expect(await corrected({ type: 'fee' })).toMatchObject({ taxWithheld: null })
    expect(await corrected({ amount: 90 })).not.toHaveProperty('taxWithheld')
    expect(await refusal({ ...paid, taxWithheld: -1 })).toContain('below zero')
  })

  it('never changes the holding when an entry is corrected', async () => {
    const fake = ledger()
    const original = { ...BUY, id: 9, owner: 2, changesHolding: true }
    const data = await beforeValidate(Transactions, fake.req, {
      data: { quantity: 3 },
      originalDoc: original,
    })
    await stored(fake.req, data, 'update')
    expect(fake.updates).toEqual([])
  })
})

describe('refusing a trade', () => {
  it.each([
    ['more units than are held', { type: 'sell', quantity: 5 }, 'more units'],
    ['a cost in a currency without a rate that day', { currency: 'GBP' }, 'is in EUR'],
    ['a closed holding', { holding: 21 }, 'is closed'],
    ['a holding with a split nobody answered', { holding: 25 }, 'has split'],
    ['a debt', { holding: 22, type: 'interest' }, 'A debt has no transactions'],
    ['the holding of someone else', { holding: 23 }, 'No holding with that id'],
    ['no units', { quantity: null }, 'how many units'],
    ['an amount below zero', { amount: -1 }, 'below zero'],
    ['income of nothing', { type: 'dividend', amount: 0 }, 'greater than zero'],
    ['a day that does not exist', { date: '2026-02-30' }, 'not on the calendar'],
    ['a day to come', { date: '2999-01-01' }, 'has not come yet'],
  ])('refuses %s', async (_, change, message) => {
    expect(await refusal({ ...BUY, ...change })).toContain(message)
  })

  it('checks a correction as the entry will stand', async () => {
    expect(await refusal({ type: 'buy' }, { ...BUY, type: 'dividend', quantity: null })).toContain(
      'how many units',
    )
  })
})

describe('a holding that could not be changed', () => {
  const failing = async (error: Error) => {
    const fake = ledger()
    const data = await beforeValidate(Transactions, fake.req, { data: BUY })
    const payload = fake.req.payload as unknown as Record<string, unknown>
    payload['update'] = () => Promise.reject(error)
    const said = await stored(fake.req, data).then(() => '', messageOf)
    return { said, deletes: fake.deletes, context: fake.req.context }
  }

  it('takes the entry back and says the holding changed meanwhile', async () => {
    const { said, deletes } = await failing(new APIError('stale', 409))
    expect(said).toContain('Record it again')
    expect(deletes).toEqual([expect.objectContaining({ collection: 'transactions' })])
  })

  it('keeps the entry when the holding took the change and only the answer was lost', async () => {
    const fake = ledger()
    const data = await beforeValidate(Transactions, fake.req, { data: BUY })
    const payload = fake.req.payload as unknown as Record<string, unknown>
    payload['update'] = () => Promise.reject(new Error('the answer was lost'))
    payload['findByID'] = () =>
      Promise.resolve({ ...HELD, quantity: 5, costBasis: { amount: 550, currency: 'EUR' } })
    await expect(stored(fake.req, data)).resolves.toMatchObject({ id: 9 })
    expect(fake.deletes).toEqual([])
  })

  it('passes on any other refusal, after taking the entry back', async () => {
    const { said, deletes } = await failing(new APIError('The ledger is full.', 400))
    expect(said).toContain('The ledger is full.')
    expect(deletes).toHaveLength(1)
  })
})
