import type {
  CollectionBeforeChangeHook,
  CollectionBeforeLoginHook,
  Endpoint,
  PayloadRequest,
} from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { becameUsable } from '../src/collections/standing'
import { Users } from '../src/collections/Users'
import { purgeExpiredAccounts } from '../src/hooks/accountRetention'

const NOW = new Date('2026-10-17T12:00:00.000Z')

const beforeChange = (Users.hooks?.beforeChange ?? []) as readonly CollectionBeforeChangeHook[]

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

    expect(saved).toMatchObject({ suspendedAt: NOW.toISOString(), sessions: [] })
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
})

describe('the retention purge', () => {
  const run = async (
    user: Record<string, unknown>,
    ids: readonly number[],
    total: number,
    unconfirmed = 0,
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
