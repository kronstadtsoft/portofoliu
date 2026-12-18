import type {
  CollectionAfterChangeHook,
  CollectionBeforeChangeHook,
  CollectionBeforeLoginHook,
  Endpoint,
  PayloadRequest,
  Where,
} from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { becameUsable } from '../src/collections/standing'
import { Users } from '../src/collections/Users'
import { purgeExpiredAccounts } from '../src/hooks/accountRetention'
import { matches } from './fakes/payload'

const provisioned = vi.hoisted((): unknown[] => [])

vi.mock('../src/auth/provision', () => ({
  provisionAccount: (userId: unknown, req: { user: Record<string, unknown> }) => {
    provisioned.push(userId, req.user)
    return Promise.resolve()
  },
}))

vi.mock('payload', async (original) => ({
  ...(await original<typeof import('payload')>()),
  createLocalReq: (options: unknown) => Promise.resolve(options),
}))

const NOW = new Date('2026-10-17T12:00:00.000Z')

const beforeChange = (Users.hooks?.beforeChange ?? []) as readonly CollectionBeforeChangeHook[]

const afterChange = (Users.hooks?.afterChange ?? []) as readonly CollectionAfterChangeHook[]

const beforeLogin = (Users.hooks?.beforeLogin ?? []) as readonly CollectionBeforeLoginHook[]

const save = async (data: Record<string, unknown>, originalDoc: Record<string, unknown>) => {
  let current = data
  for (const hook of beforeChange) {
    current = (await hook({
      collection: Users,
      context: {},
      data: current,
      operation: 'update',
      originalDoc,
      req: { context: {}, user: { id: 1, role: 'owner', status: 'active' } },
    } as unknown as Parameters<CollectionBeforeChangeHook>[0])) as Record<string, unknown>
  }
  return current
}

// The accounts whose whole session list the hooks after a save ask the database to delete.
const endedBy = async (doc: Record<string, unknown>, previousDoc: Record<string, unknown>) => {
  const ended: unknown[] = []
  const client = {
    batch: () => Promise.resolve([]),
    prepare: (query: string) => ({
      bind: (userId: unknown, ...rest: unknown[]) => {
        if (query.startsWith('DELETE FROM users_sessions') && rest.length === 0) {
          ended.push(userId)
        }
      },
    }),
  }
  const req = { context: {}, payload: { db: { client } } }
  for (const hook of afterChange) {
    await hook({
      data: doc,
      doc: { id: doc['id'] },
      operation: 'update',
      previousDoc,
      req,
    } as unknown as Parameters<typeof hook>[0])
  }
  return ended
}

const signIn = async (user: Record<string, unknown>) =>
  beforeLogin[0]?.({ user } as unknown as Parameters<CollectionBeforeLoginHook>[0])

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('suspending an account', () => {
  const ana = { id: 4, role: 'member', status: 'active', sessions: [{ id: 's1' }] }

  it('stamps the time and ends every session', async () => {
    const saved = await save({ status: 'suspended' }, ana)

    expect(saved).toMatchObject({ suspendedAt: NOW.toISOString() })
    expect(await endedBy({ ...ana, status: 'suspended' }, ana)).toEqual([4])
  })

  it('ends no session on a save of an account that was suspended before, or never was', async () => {
    const suspended = { ...ana, status: 'suspended' }
    expect(await endedBy(suspended, suspended)).toEqual([])
    expect(await endedBy({ ...ana, name: 'Ana' }, ana)).toEqual([])
  })

  it('clears the stamp when the account is active again', async () => {
    const saved = await save({ status: 'active' }, { ...ana, status: 'suspended' })

    expect(saved['suspendedAt']).toBeNull()
  })

  it('leaves the stamp alone on a save that does not touch the status', async () => {
    const saved = await save({ name: 'Ana' }, { ...ana, status: 'suspended' })

    expect(saved).not.toHaveProperty('suspendedAt')
  })
})

describe('signing in', () => {
  it('refuses a suspended account with a code the web app recognises', async () => {
    await expect(signIn({ id: 4, status: 'suspended' })).rejects.toMatchObject({
      status: 403,
      data: { code: 'account-suspended' },
    })
  })

  it('lets an active account through', async () => {
    await expect(signIn({ id: 4, status: 'active' })).resolves.toMatchObject({ id: 4 })
  })
})

describe('the moment an account gets its ledger', () => {
  const confirmed = { _verified: true, role: 'member', status: 'active' } as const

  it('is when a member first confirms the address', () => {
    expect(becameUsable(confirmed, { ...confirmed, _verified: false })).toBe(true)
  })

  it('is when an owner creates an account already confirmed', () => {
    expect(becameUsable(confirmed, undefined)).toBe(true)
  })

  it('is not a later save of an account that already had one', () => {
    expect(becameUsable(confirmed, confirmed)).toBe(false)
  })

  it('is not for a suspended account, nor for the machine identity', () => {
    expect(becameUsable({ ...confirmed, status: 'suspended' }, undefined)).toBe(false)
    expect(becameUsable({ ...confirmed, role: 'agent' }, undefined)).toBe(false)
  })

  it('comes even when the save returned only the fields its caller selected', async () => {
    provisioned.length = 0
    const unconfirmed = {
      id: 9,
      email: 'ana@qa.portofoliu.app',
      ...confirmed,
      _verified: false,
      hash: 'h',
    }
    for (const hook of afterChange) {
      await hook({
        data: { _verified: true },
        doc: { id: 9 },
        operation: 'update',
        previousDoc: unconfirmed,
        req: { context: {}, payload: {} },
      } as unknown as Parameters<typeof hook>[0])
    }
    expect(provisioned).toEqual([
      9,
      {
        id: 9,
        email: 'ana@qa.portofoliu.app',
        ...confirmed,
        collection: 'users',
      },
    ])
  })
})

describe('the retention purge', () => {
  const longAgo = '2020-01-01T00:00:00.000Z'

  // What the accounts look like by the time each is erased; listed accounts are long suspended
  // unless a test changes one after the listing.
  const run = async (
    user: Record<string, unknown>,
    ids: readonly number[],
    total: number,
    unconfirmed = 0,
    meanwhile: Record<number, Record<string, unknown>> = {},
  ) => {
    const deleted: { id: unknown; context: unknown }[] = []
    const bulk: unknown[] = []
    const req = {
      context: {},
      payload: {
        count: () => Promise.resolve({ totalDocs: unconfirmed }),
        db: {
          deleteMany: (args: { where: unknown }) => {
            bulk.push(args.where)
            return Promise.resolve()
          },
          findOne: ({ where }: { where: Where }) => {
            const now = ids.map((id) => ({
              id,
              role: 'member',
              status: 'suspended',
              suspendedAt: longAgo,
              ...meanwhile[id],
            }))
            return Promise.resolve(now.find((row) => matches(row, where)) ?? null)
          },
        },
        delete: (args: { id: unknown; context: unknown }) => {
          deleted.push({ context: args.context, id: args.id })
          return Promise.resolve({})
        },
        find: () => Promise.resolve({ docs: ids.map((id) => ({ id })), totalDocs: total }),
      },
      user,
    } as unknown as PayloadRequest
    const response = await (purgeExpiredAccounts as Endpoint).handler(req)
    return { body: (await response.json()) as unknown, bulk, deleted, status: response.status }
  }

  const agent = { id: 2, role: 'agent', status: 'active' }

  it('erases each long-suspended account through the erasure chain and says how many remain', async () => {
    const { body, deleted } = await run(agent, [7, 8], 12)

    expect(deleted).toEqual([
      { context: { systemErasure: true }, id: 7 },
      { context: { systemErasure: true }, id: 8 },
    ])
    expect(body).toEqual({ unconfirmed: 0, erased: [7, 8], failed: [], remaining: 10 })
  })

  it('leaves an account reactivated after it was listed', async () => {
    const reactivated = { status: 'active', suspendedAt: null }
    const { body, deleted } = await run(agent, [7, 8], 2, 0, { 8: reactivated })

    expect(deleted).toEqual([{ context: { systemErasure: true }, id: 7 }])
    expect(body).toMatchObject({ erased: [7], failed: [] })
  })

  it('removes never-confirmed signups in one statement, however many there are', async () => {
    const { body, bulk, deleted } = await run(agent, [], 0, 4000)

    expect(bulk).toHaveLength(1)
    expect(deleted).toEqual([])
    expect(body).toMatchObject({ unconfirmed: 4000 })
  })

  it('issues no delete at all when nothing has expired', async () => {
    const { bulk, deleted } = await run(agent, [], 0, 0)

    expect(bulk).toEqual([])
    expect(deleted).toEqual([])
  })

  it('answers only the machine identity', async () => {
    const { deleted, status } = await run({ id: 1, role: 'owner', status: 'active' }, [7], 1)

    expect(status).toBe(403)
    expect(deleted).toEqual([])
  })
})
