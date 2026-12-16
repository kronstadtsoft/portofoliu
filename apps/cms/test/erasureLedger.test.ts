import type { PayloadRequest } from 'payload'
import { describe, expect, it } from 'vitest'
import type { BucketReach } from '../src/env'
import { erasureChain } from '../src/hooks/cascade'
import { parseLedgerKey, replayErasures } from '../src/hooks/erasureLedger'
import { createFakeBucket } from './fakes/bucket'
import { runChain } from './fakes/chain'
import { createFakePayload, type OwnedRow } from './fakes/payload'

type Actor = Parameters<typeof createFakePayload>[1]

const agent = { id: 1, role: 'agent', status: 'active' } as Actor

const member = { id: 2, role: 'member', status: 'active' } as Actor

const JAN = '2026-01-05T09:00:00.000Z'

const MAR = '2026-03-11T14:30:00.000Z'

const JUN = '2026-06-20T18:45:00.000Z'

const account = (id: number, createdAt: string): OwnedRow => ({
  id,
  owner: id,
  collection: 'users',
  createdAt,
  role: 'member',
  status: 'active',
})

const replay = async (
  rows: readonly OwnedRow[],
  ledger: () => BucketReach,
  actor: Actor = agent,
) => {
  const fake = createFakePayload(rows, actor)
  const response = await replayErasures(ledger).handler(fake.req as PayloadRequest)

  return { body: (await response.json()) as Record<string, unknown>, fake, status: response.status }
}

describe('reading a ledger key', () => {
  it('yields the account id and the creation time it was erased under', () => {
    expect(parseLedgerKey(`erasures/12/${MAR}`)).toEqual({ createdAt: MAR, userId: 12 })
  })

  it('refuses a key that could not have come from an erasure', () => {
    expect(parseLedgerKey(`d1/portfolio-db/12/${MAR}`)).toBeNull()
    expect(parseLedgerKey(`erasures/twelve/${MAR}`)).toBeNull()
    expect(parseLedgerKey(`erasures/0/${MAR}`)).toBeNull()
    expect(parseLedgerKey('erasures/12/')).toBeNull()
    expect(parseLedgerKey('erasures/12')).toBeNull()
  })
})

describe('replaying the ledger against a restored database', () => {
  it('erases an account the restore brought back', async () => {
    const ledger = createFakeBucket([`erasures/5/${JAN}`])

    const { body, fake } = await replay([account(5, JAN)], () => ledger.bucket)

    expect(fake.userDeletes.map((call) => call.context)).toEqual([{ systemErasure: true }])
    expect(fake.surviving()).toEqual([])
    expect(body).toEqual({ checked: 1, erased: [5], failed: [], remaining: 0 })
  })

  it('spares a later account that was given an erased accounts id', async () => {
    const ledger = createFakeBucket([`erasures/6/${JAN}`])

    const { body, fake } = await replay([account(6, JUN)], () => ledger.bucket)

    expect(fake.userDeletes).toEqual([])
    expect(body).toEqual({ checked: 1, erased: [], failed: [], remaining: 0 })
  })

  it('reads every page of the ledger', async () => {
    const keys = [1, 2, 3, 4, 5].map((id) => `erasures/${id}/${MAR}`)
    const ledger = createFakeBucket(keys, [], { pageSize: 2 })

    const { body } = await replay([account(5, MAR)], () => ledger.bucket)

    expect(body).toMatchObject({ checked: 5, erased: [5] })
  })

  it('erases ten accounts a call and says how many are still waiting', async () => {
    const ids = Array.from({ length: 12 }, (_, index) => index + 1)
    const ledger = createFakeBucket(ids.map((id) => `erasures/${id}/${MAR}`))

    const { body } = await replay(
      ids.map((id) => account(id, MAR)),
      () => ledger.bucket,
    )

    expect(body).toMatchObject({ erased: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], remaining: 2 })
  })

  it('answers only the machine identity', async () => {
    const ledger = createFakeBucket([`erasures/5/${JAN}`])

    const { fake, status } = await replay([account(5, JAN)], () => ledger.bucket, member)

    expect(status).toBe(403)
    expect(fake.userDeletes).toEqual([])
  })

  it('says the ledger is missing rather than reporting nothing to replay', async () => {
    const { status } = await replay([account(5, JAN)], () => 'unbound')

    expect(status).toBe(503)
  })
})

describe('the erasure a replay asks for', () => {
  const run = async (context: Record<string, unknown>) => {
    const fake = createFakePayload([account(5, JAN)], agent)
    fake.req.context = context

    await runChain(
      erasureChain({
        database: () => fake.d1,
        files: () => 'off-worker',
        grants: () => 'off-worker',
        ledger: () => 'off-worker',
      }),
      5,
      fake.req,
    )
  }

  it('is let through for the machine identity only when the replay asked for it', async () => {
    await expect(run({ systemErasure: true })).resolves.toBeUndefined()
    await expect(run({})).rejects.toThrow()
  })
})
