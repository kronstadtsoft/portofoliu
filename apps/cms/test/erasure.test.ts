import { TENANT_COLLECTION_SLUGS } from '@portfolio/shared'
import type { Access, CollectionBeforeDeleteHook, CollectionBeforeOperationHook } from 'payload'
import { describe, expect, it } from 'vitest'
import { Users } from '../src/collections/Users'
import type { BucketReach } from '../src/env'
import { ERASURE_ORDER, erasureChain } from '../src/hooks/cascade'
import type { User } from '../src/payload-types'
import { createFakeBucket } from './fakes/bucket'
import { runChain } from './fakes/chain'
import { createFakePayload, type FakeOptions, type OwnedRow } from './fakes/payload'

const ADMIN = 1

const BOB = 2

const SECOND_OWNER = 3

type Actor = Pick<User, 'id' | 'role' | 'status'> | null

const admin = { id: ADMIN, role: 'owner', status: 'active' } as Actor

const member = { id: BOB, role: 'member', status: 'active' } as Actor

const suspended = { id: BOB, role: 'member', status: 'suspended' } as Actor

const machine = { id: SECOND_OWNER, role: 'agent', status: 'active' } as Actor

const userRow = (id: number, role: string, status = 'active'): OwnedRow => ({
  id,
  owner: id,
  collection: 'users',
  role,
  status,
})

const tenantRows = (owner: number): OwnedRow[] =>
  TENANT_COLLECTION_SLUGS.map((collection, index) => ({
    id: (owner + 1) * 100 + index,
    owner,
    collection,
  }))

const beforeDelete = (Users.hooks?.beforeDelete ?? []) as readonly CollectionBeforeDeleteHook[]

const beforeOperation = (Users.hooks?.beforeOperation ??
  []) as readonly CollectionBeforeOperationHook[]

const deleteUser = (
  id: number,
  rows: readonly OwnedRow[],
  options: FakeOptions = {},
  actor: Actor = admin,
) => {
  const fake = createFakePayload(rows, actor, options)

  const run = (): Promise<void> => runChain(beforeDelete, id, fake.req)

  return { fake, run }
}

const asks = (rule: Access | undefined, user: Actor, context: Record<string, unknown> = {}) =>
  rule?.({ req: { context, user } } as unknown as Parameters<Access>[0])

const CONFIRMED = { deletingMembership: true }

describe('the erasure order', () => {
  it('names every one of the fourteen tenant collections', () => {
    expect(new Set(ERASURE_ORDER)).toEqual(new Set(TENANT_COLLECTION_SLUGS))
    expect(ERASURE_ORDER).toHaveLength(TENANT_COLLECTION_SLUGS.length)
  })

  it('deletes children before parents, so no hook fires against a half-deleted graph', () => {
    const position = (collection: string): number => ERASURE_ORDER.indexOf(collection as never)

    expect(position('alert-events')).toBeLessThan(position('alerts'))
    expect(position('artifacts')).toBeLessThan(position('research'))
    expect(position('events')).toBeLessThan(position('holdings'))
    expect(position('events')).toBeLessThan(position('research'))
    expect(position('holdings')).toBeLessThan(position('accounts'))
    expect(position('api-key-usage')).toBeLessThan(position('api-keys'))
  })
})

describe('deleting an account', () => {
  it('empties every one of the fourteen tenant collections', async () => {
    const { fake, run } = deleteUser(BOB, [userRow(BOB, 'member'), ...tenantRows(BOB)])

    await run()

    expect(fake.deletes.map((call) => call.collection)).toEqual([...ERASURE_ORDER])
    expect(fake.surviving().map((row) => row.collection)).toEqual(['users'])
  })

  it('asks for the rows of one account only, never for anybody elses', async () => {
    const { fake, run } = deleteUser(BOB, [
      userRow(BOB, 'member'),
      ...tenantRows(BOB),
      ...tenantRows(SECOND_OWNER),
    ])

    await run()

    for (const call of fake.deletes) {
      expect(call.where, call.collection).toEqual({ owner: { equals: BOB } })
    }
    expect(fake.surviving()).toHaveLength(TENANT_COLLECTION_SLUGS.length + 1)
  })

  it('says nothing when the cascade emptied the account', async () => {
    const { fake, run } = deleteUser(BOB, [userRow(BOB, 'member'), ...tenantRows(BOB)])

    await run()

    expect(fake.logs).toEqual([])
  })
})

describe('the post-delete sweep', () => {
  it('names a collection the cascade did not empty', async () => {
    const { fake, run } = deleteUser(BOB, [userRow(BOB, 'member'), ...tenantRows(BOB)], {
      undeletable: ['tags'],
    })

    await run()

    expect(fake.logs).toHaveLength(1)
    expect(fake.logs[0]).toMatchObject({
      survivors: [{ collection: 'tags', rows: 1 }],
      userId: BOB,
    })
  })

  it('names the surviving ids, ON DELETE SET NULL leaving no other way to find them', async () => {
    const { fake, run } = deleteUser(BOB, [userRow(BOB, 'member'), ...tenantRows(BOB)], {
      undeletable: ['tags'],
    })

    await run()

    const orphans = tenantRows(BOB).filter((row) => row.collection === 'tags')
    expect(fake.logs[0]).toMatchObject({
      survivors: [{ collection: 'tags', ids: orphans.map((row) => row.id), rows: 1 }],
    })
  })

  it('reports rather than refusing, a half-deleted account being the worse outcome', async () => {
    const { run } = deleteUser(BOB, [userRow(BOB, 'member'), ...tenantRows(BOB)], {
      undeletable: ['tags'],
    })

    await expect(run()).resolves.toBeUndefined()
  })

  it('sweeps the shared list of tenant collections, not the erasure order', async () => {
    const { fake, run } = deleteUser(BOB, [userRow(BOB, 'member'), ...tenantRows(BOB)], {
      undeletable: [...TENANT_COLLECTION_SLUGS],
    })

    await run()

    expect(fake.logs[0]?.['survivors']).toHaveLength(TENANT_COLLECTION_SLUGS.length)
  })
})

describe('the last account that can administer the deployment', () => {
  it('cannot be deleted, whoever asks', async () => {
    const { run } = deleteUser(ADMIN, [userRow(ADMIN, 'owner'), userRow(BOB, 'member')])

    await expect(run()).rejects.toThrow(/cannot be deleted/)
  })

  it('erases nothing when it refuses', async () => {
    const { fake, run } = deleteUser(ADMIN, [userRow(ADMIN, 'owner'), ...tenantRows(ADMIN)])

    await expect(run()).rejects.toThrow()
    expect(fake.deletes).toEqual([])
  })

  it('is deletable once a second active owner exists', async () => {
    const { run } = deleteUser(ADMIN, [userRow(ADMIN, 'owner'), userRow(SECOND_OWNER, 'owner')])

    await expect(run()).resolves.toBeUndefined()
  })

  it('does not count a suspended owner as a replacement', async () => {
    const { run } = deleteUser(ADMIN, [
      userRow(ADMIN, 'owner'),
      userRow(SECOND_OWNER, 'owner', 'suspended'),
    ])

    await expect(run()).rejects.toThrow(/cannot be deleted/)
  })

  it('never stands in the way of a member erasing itself', async () => {
    const { run } = deleteUser(BOB, [userRow(ADMIN, 'owner'), userRow(BOB, 'member')])

    await expect(run()).resolves.toBeUndefined()
  })
})

describe('a delete aimed at somebody elses account', () => {
  const VICTIM = 5

  const populated = [
    userRow(ADMIN, 'owner'),
    userRow(BOB, 'member'),
    userRow(VICTIM, 'member'),
    ...tenantRows(VICTIM),
  ]

  it('erases nothing, the hook chain running before payload checks the access where', async () => {
    const { fake, run } = deleteUser(VICTIM, populated, {}, member)

    await expect(run()).rejects.toThrow()
    expect(fake.deletes).toEqual([])
    expect(fake.surviving()).toHaveLength(populated.length)
  })

  it('leaves a member able to erase itself', async () => {
    const { fake, run } = deleteUser(
      BOB,
      [userRow(ADMIN, 'owner'), userRow(BOB, 'member'), ...tenantRows(BOB)],
      {},
      member,
    )

    await expect(run()).resolves.toBeUndefined()
    expect(fake.deletes.map((call) => call.collection)).toEqual([...ERASURE_ORDER])
  })

  it('refuses an suspended requester and an anonymous one', async () => {
    await expect(deleteUser(BOB, populated, {}, suspended).run()).rejects.toThrow()
    await expect(deleteUser(BOB, populated, {}, null).run()).rejects.toThrow()
  })

  it('refuses the machine identity even against its own row', async () => {
    await expect(deleteUser(SECOND_OWNER, populated, {}, machine).run()).rejects.toThrow()
  })
})

describe('a delete that names a query rather than one account', () => {
  const runOperation = async (args: Record<string, unknown>, operation: string): Promise<void> => {
    for (const hook of beforeOperation) {
      await hook({
        args,
        context: {},
        operation,
        req: { context: {} },
      } as unknown as Parameters<CollectionBeforeOperationHook>[0])
    }
  }

  it('is refused, every per-doc refusal reading a database no delete has landed in yet', async () => {
    await expect(runOperation({ where: { role: { equals: 'owner' } } }, 'delete')).rejects.toThrow(
      /one at a time/,
    )
  })

  it('is refused even when the query would match nothing', async () => {
    await expect(runOperation({ where: { id: { not_equals: 0 } } }, 'delete')).rejects.toThrow()
  })

  it('leaves the single-id path alone, which is how every caller in this product deletes', async () => {
    await expect(runOperation({ id: BOB }, 'delete')).resolves.toBeUndefined()
  })

  it('leaves every other operation alone', async () => {
    await expect(runOperation({ where: {} }, 'read')).resolves.toBeUndefined()
  })
})

describe('who may delete a user', () => {
  it('lets an active member delete itself and nobody else, once the password was confirmed', () => {
    expect(asks(Users.access?.delete, member, CONFIRMED)).toEqual({ id: { equals: BOB } })
  })

  it('refuses a member a plain delete that did not pass through the password', () => {
    expect(asks(Users.access?.delete, member)).toBe(false)
  })

  it('leaves the operator able to remove any account', () => {
    expect(asks(Users.access?.delete, admin)).toBe(true)
  })

  it('shuts an suspended or anonymous requester out of the delete entirely', () => {
    expect(asks(Users.access?.delete, suspended, CONFIRMED)).toBe(false)
    expect(asks(Users.access?.delete, null, CONFIRMED)).toBe(false)
  })

  it('keeps the machine identity out of it, a leaked key not being a resignation', () => {
    expect(asks(Users.access?.delete, machine, CONFIRMED)).toBe(false)
  })
})

describe('the stores beyond the fourteen tables', () => {
  const BOB_CREATED = '2026-09-01T08:00:00.000Z'

  const bob: OwnedRow = { ...userRow(BOB, 'member'), createdAt: BOB_CREATED }

  const version = (id: number, collection: string, owner: number): OwnedRow => ({
    id,
    owner,
    collection: `versions:${collection}`,
  })

  const artifact = (id: number, owner: number, filename: string): OwnedRow => ({
    id,
    owner,
    collection: 'artifacts',
    filename,
  })

  interface Stores {
    readonly files?: () => BucketReach
    readonly ledger?: () => BucketReach
  }

  const erase = async (
    rows: readonly OwnedRow[],
    storesFor: (journal: string[]) => Stores = () => ({}),
    options: FakeOptions = {},
  ) => {
    const fake = createFakePayload(rows, admin, options)
    const stores = storesFor(fake.journal)
    const chain = erasureChain({
      database: () => fake.d1,
      files: stores.files ?? (() => 'off-worker'),
      grants: () => 'off-worker',
      ledger: stores.ledger ?? (() => 'off-worker'),
    })

    await runChain(chain, BOB, fake.req)

    return fake
  }

  it('erases the version history of holdings, research and the policy, and nobody elses', async () => {
    const fake = await erase([
      bob,
      version(1, 'holdings', BOB),
      version(2, 'research', BOB),
      version(3, 'policies', BOB),
      version(4, 'holdings', SECOND_OWNER),
    ])

    expect(fake.surviving().map((row) => row.id)).toEqual([BOB, 4])
  })

  it('still removes the rows of a collection whose version history could not go', async () => {
    const holding: OwnedRow = { id: 30, owner: BOB, collection: 'holdings' }

    const fake = await erase([bob, holding, version(1, 'holdings', BOB)], undefined, {
      throwing: ['d1'],
    })

    expect(fake.surviving().map((row) => row.id)).toEqual([BOB, 1])
    expect(fake.logs.at(-1)).toMatchObject({ versions: [{ collection: 'holdings', versions: 1 }] })
  })

  it('names the version history that survived', async () => {
    const fake = await erase([bob, version(2, 'research', BOB)], undefined, {
      undeletable: ['versions:research'],
    })

    expect(fake.logs).toHaveLength(1)
    expect(fake.logs[0]).toMatchObject({ versions: [{ collection: 'research', versions: 1 }] })
  })

  it('goes on to every later collection when one of them throws, and still sweeps', async () => {
    const fake = await erase([bob, ...tenantRows(BOB)], undefined, { throwing: ['holdings'] })

    const after = ERASURE_ORDER.slice(ERASURE_ORDER.indexOf('holdings') + 1)
    const left = fake.surviving().map((row) => row.collection)
    expect(left).toEqual(['users', 'holdings'])
    for (const collection of after) {
      expect(fake.journal).toContain(`deleteMany:${collection}`)
    }
    expect(fake.logs[0]).toMatchObject({ collection: 'holdings', err: 'holdings is locked' })
    expect(fake.logs[1]).toMatchObject({ survivors: [{ collection: 'holdings', rows: 1 }] })
  })

  it('removes the uploaded files from R2 and leaves another tenants files alone', async () => {
    const files = createFakeBucket(['bob-statement.pdf', 'bob-report.xlsx', 'carol.pdf'])

    const fake = await erase(
      [
        bob,
        artifact(10, BOB, 'bob-statement.pdf'),
        artifact(11, BOB, 'bob-report.xlsx'),
        artifact(12, SECOND_OWNER, 'carol.pdf'),
      ],
      () => ({ files: () => files.bucket }),
    )

    expect(files.keys()).toEqual(['carol.pdf'])
    expect(fake.logs).toEqual([])
  })

  it('names every file R2 kept when the delete failed', async () => {
    const files = createFakeBucket(['bob-statement.pdf'], [], { refusesDelete: true })

    const fake = await erase([bob, artifact(10, BOB, 'bob-statement.pdf')], () => ({
      files: () => files.bucket,
    }))

    expect(fake.logs[0]).toMatchObject({
      err: 'R2 is unavailable',
      filenames: ['bob-statement.pdf'],
    })
    expect(fake.logs[1]).toMatchObject({ files: ['bob-statement.pdf'], userId: BOB })
  })

  it('names the files it could not reach on a worker with no artifact bucket bound', async () => {
    const fake = await erase([bob, artifact(10, BOB, 'bob-statement.pdf')], () => ({
      files: () => 'unbound',
    }))

    expect(fake.logs[0]).toMatchObject({ filenames: ['bob-statement.pdf'], userId: BOB })
    expect(String(fake.logs[0]?.['msg'])).toMatch(/R2 is not bound/)
  })

  it('writes the ledger entry before the first row goes, keyed by id and creation time', async () => {
    let ledger = createFakeBucket()

    const fake = await erase([bob, ...tenantRows(BOB)], (journal) => {
      ledger = createFakeBucket([], journal)
      return { ledger: () => ledger.bucket }
    })

    const put = fake.journal.indexOf(`put:erasures/${BOB}/${BOB_CREATED}`)
    expect(ledger.keys()).toEqual([`erasures/${BOB}/${BOB_CREATED}`])
    expect(put).toBeGreaterThan(-1)
    expect(put).toBeLessThan(fake.journal.indexOf('deleteMany:api-key-usage'))
  })

  it('fails closed when the erasure ledger binding is missing on a worker', async () => {
    const rows = [bob, ...tenantRows(BOB)]
    const fake = createFakePayload(rows, admin)
    const chain = erasureChain({
      database: () => fake.d1,
      files: () => 'off-worker',
      grants: () => 'off-worker',
      ledger: () => 'unbound',
    })

    await expect(runChain(chain, BOB, fake.req)).rejects.toMatchObject({ status: 503 })
    expect(fake.surviving()).toHaveLength(rows.length)
    expect(fake.journal.some((entry) => entry.startsWith('deleteMany:'))).toBe(false)
    expect(String(fake.logs[0]?.['msg'])).toMatch(/ERASURE_LEDGER is not bound/)
  })

  it('fails closed when the ledger write fails: no row is erased without a durable record', async () => {
    const rows = [bob, ...tenantRows(BOB)]
    const ledger = createFakeBucket([], [], { refusesPut: true })
    const fake = createFakePayload(rows, admin)
    const chain = erasureChain({
      database: () => fake.d1,
      files: () => 'off-worker',
      grants: () => 'off-worker',
      ledger: () => ledger.bucket,
    })

    await expect(runChain(chain, BOB, fake.req)).rejects.toMatchObject({ status: 503 })
    expect(fake.surviving()).toHaveLength(rows.length)
    expect(fake.journal.some((entry) => entry.startsWith('deleteMany:'))).toBe(false)
    expect(ledger.keys()).toEqual([])
    expect(fake.logs[0]).toMatchObject({ err: 'R2 refused the write', userId: BOB })
  })

  it('stays quiet off the worker, where no ledger exists to write to', async () => {
    const fake = await erase([bob], () => ({ ledger: () => 'off-worker' }))

    expect(fake.logs).toEqual([])
  })
})
