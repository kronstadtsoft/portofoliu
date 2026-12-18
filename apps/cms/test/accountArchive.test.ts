import { ValidationError } from 'payload'
import { describe, expect, it } from 'vitest'
import {
  ATTACH_REFUSAL,
  CLOSED_HOLDINGS,
  closeHoldingsOnArchive,
  REOPEN_REFUSAL,
  refuseOpenInArchivedAccount,
  UNPINNABLE_ARCHIVE,
} from '../src/hooks/accountArchive'
import type { User } from '../src/payload-types'
import { createFakePayload, type OwnedRow } from './fakes/payload'

const BOB = 2

const ALICE = 3

const BROKER = 10

const SAVINGS = 11

const CLOSED_ON = '2026-01-09T00:00:00.000Z'

const bob = { id: BOB, role: 'member', status: 'active' } as Pick<User, 'id' | 'role' | 'status'>

type ArchiveArgs = Parameters<typeof closeHoldingsOnArchive>[0]

type RefusalArgs = Parameters<typeof refuseOpenInArchivedAccount>[0]

const account = (id: number, archived: boolean, owner = BOB): OwnedRow => ({
  collection: 'accounts',
  archived,
  id,
  name: `Account ${id}`,
  owner,
})

const holding = (
  id: number,
  over: { account?: number | null; closedAt?: string | null; owner?: number } = {},
): OwnedRow => ({
  collection: 'holdings',
  account: over.account === undefined ? BROKER : over.account,
  closedAt: over.closedAt ?? null,
  id,
  name: `Holding ${id}`,
  owner: over.owner ?? BOB,
})

interface Saving {
  readonly archived?: boolean
  readonly wasArchived?: boolean
  readonly doc?: Record<string, unknown>
  readonly previousDoc?: Record<string, unknown>
  readonly operation?: string
}

const saving = (rows: readonly OwnedRow[], over: Saving = {}) => {
  const { archived = true, wasArchived = false, operation = 'update' } = over
  const fake = createFakePayload(rows, bob)
  const args = {
    data: { archived },
    doc: over.doc ?? account(BROKER, archived),
    operation,
    previousDoc: over.previousDoc ?? account(BROKER, wasArchived),
    req: fake.req,
  } as unknown as ArchiveArgs

  return { ...fake, run: () => Promise.resolve(closeHoldingsOnArchive(args)) }
}

const answerOf = async (outcome: Promise<unknown>): Promise<Record<string, unknown>> =>
  (await outcome) as Record<string, unknown>

describe('closeHoldingsOnArchive', () => {
  it('closes the open holdings of the account being archived', async () => {
    const { run, updates } = saving([account(BROKER, true), holding(1), holding(2)])

    const answer = await answerOf(run())

    expect(updates.map((update) => update.id)).toEqual([1, 2])
    expect(updates[0]).toMatchObject({ collection: 'holdings', overrideAccess: true })
    expect(typeof updates[0]?.data['closedAt']).toBe('string')
    expect(answer[CLOSED_HOLDINGS]).toBe(2)
  })

  it('touches neither an already closed position nor one outside the account', async () => {
    const { run, updates } = saving([
      account(BROKER, true),
      holding(1),
      holding(2, { closedAt: CLOSED_ON }),
      holding(3, { account: SAVINGS }),
      holding(4, { account: null }),
    ])

    await run()

    expect(updates.map((update) => update.id)).toEqual([1])
  })

  it('leaves another tenant’s holdings alone, and pins the search to the owner', async () => {
    const { calls, run, updates } = saving([
      account(BROKER, true),
      holding(1, { owner: ALICE }),
      holding(2),
    ])

    await run()

    expect(updates.map((update) => update.id)).toEqual([2])
    expect(calls[0]).toMatchObject({ collection: 'holdings', overrideAccess: true })
    expect(calls[0]?.where).toEqual({
      and: [
        { owner: { equals: BOB } },
        { account: { equals: BROKER } },
        { closedAt: { exists: false } },
      ],
    })
  })

  it('reports zero rather than nothing when the archived account held no open position', async () => {
    const { run, updates } = saving([account(BROKER, true), holding(1, { closedAt: CLOSED_ON })])

    const answer = await answerOf(run())

    expect(updates).toHaveLength(0)
    expect(answer[CLOSED_HOLDINGS]).toBe(0)
  })

  it('does nothing when an already archived account is edited again', async () => {
    const { calls, run, updates } = saving([account(BROKER, true), holding(1)], {
      wasArchived: true,
    })

    const answer = await answerOf(run())

    expect(updates).toHaveLength(0)
    expect(calls).toHaveLength(0)
    expect(answer[CLOSED_HOLDINGS]).toBeUndefined()
  })

  it('closes them even when ?select= projected archived and owner out of the answer', async () => {
    const { run, updates } = saving([account(BROKER, true), holding(1), holding(2)], {
      doc: { id: BROKER, name: 'Account 10' },
    })

    const answer = await answerOf(run())

    expect(updates.map((update) => update.id)).toEqual([1, 2])
    expect(answer[CLOSED_HOLDINGS]).toBe(2)
  })

  it('refuses to pass silently when the archived account names no owner', async () => {
    const { run, updates } = saving([account(BROKER, true), holding(1)], {
      previousDoc: { id: BROKER, archived: false },
    })

    await expect(run()).rejects.toThrow(UNPINNABLE_ARCHIVE)
    expect(updates).toHaveLength(0)
  })

  it('closes nothing on a create, which can hold no position yet', async () => {
    const { calls, run } = saving([account(BROKER, true), holding(1)], {
      operation: 'create',
      previousDoc: {},
    })

    const answer = await answerOf(run())

    expect(calls).toHaveLength(0)
    expect(answer[CLOSED_HOLDINGS]).toBe(0)
  })

  it('reopens nothing when the account is unarchived', async () => {
    const { run, updates } = saving([account(BROKER, false), holding(1, { closedAt: CLOSED_ON })], {
      archived: false,
      wasArchived: true,
    })

    await run()

    expect(updates).toHaveLength(0)
  })
})

const writing = (rows: readonly OwnedRow[], args: Record<string, unknown>) => {
  const fake = createFakePayload(rows, bob)

  return {
    ...fake,
    run: () =>
      Promise.resolve(
        refuseOpenInArchivedAccount({
          operation: 'create',
          req: fake.req,
          ...args,
        } as unknown as RefusalArgs),
      ),
  }
}

const refusalOf = async (run: () => Promise<unknown>): Promise<string> => {
  try {
    await run()
  } catch (error) {
    return error instanceof ValidationError
      ? error.data.errors.map((entry) => `${entry.path}: ${entry.message}`).join(' | ')
      : String(error)
  }

  return 'the write was accepted'
}

describe('refuseOpenInArchivedAccount', () => {
  it('refuses a new holding in an archived account', async () => {
    const { run } = writing([account(BROKER, true)], { data: { name: 'Gold', account: BROKER } })

    const message = await refusalOf(run)

    expect(message).toContain('account: ')
    expect(message).toContain(ATTACH_REFUSAL)
  })

  it('accepts a new holding in an account that is still open', async () => {
    const { run } = writing([account(BROKER, false)], { data: { name: 'Gold', account: BROKER } })

    await expect(run()).resolves.toEqual({ name: 'Gold', account: BROKER })
  })

  it('accepts a new holding held directly', async () => {
    const { calls, run } = writing([account(BROKER, true)], { data: { name: 'Flat' } })

    await expect(run()).resolves.toEqual({ name: 'Flat' })
    expect(calls).toHaveLength(0)
  })

  it('refuses moving an open holding into an archived account', async () => {
    const { run } = writing([account(SAVINGS, true)], {
      operation: 'update',
      data: { account: SAVINGS },
      originalDoc: { account: BROKER, closedAt: null, owner: BOB },
    })

    expect(await refusalOf(run)).toContain(ATTACH_REFUSAL)
  })

  it('refuses reopening a holding while its account is archived', async () => {
    const { run } = writing([account(BROKER, true)], {
      operation: 'update',
      data: { closedAt: null },
      originalDoc: { account: BROKER, closedAt: CLOSED_ON, owner: BOB },
    })

    const message = await refusalOf(run)

    expect(message).toContain('closedAt: ')
    expect(message).toContain(REOPEN_REFUSAL)
  })

  it('names the reopening, not a move, when the update carries the unchanged account', async () => {
    const { run } = writing([account(BROKER, true)], {
      operation: 'update',
      data: { account: BROKER, closedAt: null, name: 'Holding 1' },
      originalDoc: { account: BROKER, closedAt: CLOSED_ON, owner: BOB },
    })

    expect(await refusalOf(run)).toContain(REOPEN_REFUSAL)
  })

  it('does not look the account up for an edit that resends an open holding unchanged', async () => {
    const { calls, run } = writing([account(BROKER, true)], {
      operation: 'update',
      data: { account: BROKER, closedAt: null, quantity: 3 },
      originalDoc: { account: BROKER, closedAt: null, owner: BOB },
    })

    await expect(run()).resolves.toEqual({ account: BROKER, closedAt: null, quantity: 3 })
    expect(calls).toHaveLength(0)
  })

  it('accepts the closing write the archive itself makes', async () => {
    const { run } = writing([account(BROKER, true)], {
      operation: 'update',
      data: { closedAt: CLOSED_ON },
      originalDoc: { account: BROKER, closedAt: null, owner: BOB },
    })

    await expect(run()).resolves.toEqual({ closedAt: CLOSED_ON })
  })

  it('does not look the account up when the write touches neither account nor closedAt', async () => {
    const { calls, run } = writing([account(BROKER, true)], {
      operation: 'update',
      data: { quantity: 12 },
      originalDoc: { account: BROKER, closedAt: null, owner: BOB },
    })

    await expect(run()).resolves.toEqual({ quantity: 12 })
    expect(calls).toHaveLength(0)
  })

  it('says nothing about another tenant’s archived account', async () => {
    const { run } = writing([account(SAVINGS, true, ALICE)], {
      data: { name: 'Gold', account: SAVINGS },
    })

    await expect(run()).resolves.toEqual({ name: 'Gold', account: SAVINGS })
  })
})
