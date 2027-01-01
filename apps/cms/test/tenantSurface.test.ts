import { APP_SURFACE_HEADER, MEMBER_SURFACE, TENANT_COLLECTION_SLUGS } from '@portfolio/shared'
import type { Access, CollectionConfig, PayloadRequest } from 'payload'
import { describe, expect, it } from 'vitest'
import { Accounts } from '../src/collections/Accounts'
import { AlertEvents } from '../src/collections/AlertEvents'
import { Alerts } from '../src/collections/Alerts'
import { ApiKeys } from '../src/collections/ApiKeys'
import { ApiKeyUsage } from '../src/collections/ApiKeyUsage'
import { Artifacts } from '../src/collections/Artifacts'
import { CalendarLinks } from '../src/collections/CalendarLinks'
import { ChecklistTemplates } from '../src/collections/ChecklistTemplates'
import { Events } from '../src/collections/Events'
import { Holdings } from '../src/collections/Holdings'
import { Policies } from '../src/collections/Policies'
import { PriceFetchLog } from '../src/collections/PriceFetchLog'
import { PushDevices } from '../src/collections/PushDevices'
import { Research } from '../src/collections/Research'
import { Snapshots } from '../src/collections/Snapshots'
import { Tags } from '../src/collections/Tags'
import { Transactions } from '../src/collections/Transactions'
import { TwoStep } from '../src/collections/TwoStep'
import { UserSettings } from '../src/collections/UserSettings'
import type { User } from '../src/payload-types'

const ADMIN = 1

const BOB = 2

const AGENT = 3

type Actor = Pick<User, 'id' | 'role' | 'status'> | null

const admin = { id: ADMIN, role: 'owner', status: 'active' } as Actor

const member = { id: BOB, role: 'member', status: 'active' } as Actor

const machine = { id: AGENT, role: 'agent', status: 'active' } as Actor

const TENANT_COLLECTIONS: readonly CollectionConfig[] = [
  Accounts,
  AlertEvents,
  Alerts,
  ApiKeys,
  ApiKeyUsage,
  Artifacts,
  CalendarLinks,
  ChecklistTemplates,
  Events,
  Holdings,
  Policies,
  PushDevices,
  Research,
  Snapshots,
  Tags,
  Transactions,
  TwoStep,
  UserSettings,
]

const READ_ONLY_TO_EVERYONE: readonly CollectionConfig[] = [
  ApiKeys,
  ApiKeyUsage,
  CalendarLinks,
  PushDevices,
  TwoStep,
]

// Snapshots are the net-worth history the prices worker writes. Nobody on the member surface
// writes them at all, so they are left out of the own-row write checks and tested below.
const WORKER_ONLY_WRITES: readonly CollectionConfig[] = [Snapshots]

const TENANT_DELETES: readonly CollectionConfig[] = TENANT_COLLECTIONS.filter(
  (collection) =>
    collection !== UserSettings &&
    collection !== ApiKeyUsage &&
    collection !== TwoStep &&
    !WORKER_ONLY_WRITES.includes(collection),
)

const TENANT_UPDATES: readonly CollectionConfig[] = TENANT_COLLECTIONS.filter(
  (collection) =>
    !READ_ONLY_TO_EVERYONE.includes(collection) && !WORKER_ONLY_WRITES.includes(collection),
)

const MACHINE_WRITTEN: readonly CollectionConfig[] = [AlertEvents, Alerts, Snapshots]

const fromApp = (user: Actor): PayloadRequest =>
  ({
    headers: new Headers({ [APP_SURFACE_HEADER]: MEMBER_SURFACE }),
    user,
  }) as unknown as PayloadRequest

const direct = (user: Actor): PayloadRequest =>
  ({ headers: new Headers(), user }) as unknown as PayloadRequest

type Operation = 'create' | 'read' | 'update' | 'delete'

const guardOf = (collection: CollectionConfig, operation: Operation): Access => {
  const guard = collection.access?.[operation]
  if (guard === undefined) {
    throw new Error(`${collection.slug} defines no ${operation} access`)
  }
  return guard
}

const ask = (collection: CollectionConfig, operation: Operation, req: PayloadRequest) =>
  guardOf(collection, operation)({ req })

describe('the tenant collections', () => {
  it('are all covered by this file', () => {
    expect(new Set(TENANT_COLLECTIONS.map((collection) => collection.slug))).toEqual(
      new Set(TENANT_COLLECTION_SLUGS),
    )
  })
})

describe('a read the web app makes on the owners behalf', () => {
  it('is pinned to the owners own rows on every tenant collection', async () => {
    for (const collection of TENANT_COLLECTIONS) {
      expect(await ask(collection, 'read', fromApp(admin)), collection.slug).toEqual({
        owner: { equals: ADMIN },
      })
    }
  })

  it('is pinned to their own rows for an ordinary member too', async () => {
    for (const collection of TENANT_COLLECTIONS) {
      expect(await ask(collection, 'read', fromApp(member)), collection.slug).toEqual({
        owner: { equals: BOB },
      })
    }
  })

  it('cannot update another tenants row', async () => {
    for (const collection of TENANT_UPDATES) {
      expect(await ask(collection, 'update', fromApp(admin)), collection.slug).toEqual({
        owner: { equals: ADMIN },
      })
    }
  })

  it('cannot delete another tenants row', async () => {
    for (const collection of TENANT_DELETES) {
      expect(await ask(collection, 'delete', fromApp(admin)), collection.slug).toEqual({
        owner: { equals: ADMIN },
      })
    }
  })

  it('cannot drop a settings row, which only the operator provisions and removes', async () => {
    expect(await ask(UserSettings, 'create', fromApp(admin))).toBe(false)
    expect(await ask(UserSettings, 'delete', fromApp(admin))).toBe(false)
    expect(await ask(UserSettings, 'create', direct(admin))).toBe(true)
    expect(await ask(UserSettings, 'delete', direct(admin))).toBe(true)
  })

  it('cannot mint or edit a key from anywhere, the mint endpoint being the only door', async () => {
    expect(await ask(ApiKeys, 'create', fromApp(admin))).toBe(false)
    expect(await ask(ApiKeys, 'create', direct(admin))).toBe(false)
    expect(await ask(ApiKeys, 'update', fromApp(admin))).toBe(false)
    expect(await ask(ApiKeys, 'update', direct(admin))).toBe(false)
  })

  it('cannot write a usage row from anywhere, the meter being the only thing that counts', async () => {
    for (const operation of ['create', 'update', 'delete'] as const) {
      expect(await ask(ApiKeyUsage, operation, fromApp(admin)), operation).toBe(false)
      expect(await ask(ApiKeyUsage, operation, direct(admin)), operation).toBe(false)
      expect(await ask(ApiKeyUsage, operation, direct(machine)), operation).toBe(false)
    }
  })
})

describe('a two-step sign-in', () => {
  it('is written only by its own endpoints, whoever asks', async () => {
    for (const actor of [admin, member, machine]) {
      expect(await ask(TwoStep, 'create', direct(actor))).toBe(false)
      expect(await ask(TwoStep, 'update', direct(actor))).toBe(false)
    }
  })

  it('is taken off by the owner for a locked-out member, and by nobody for themselves', async () => {
    expect(await ask(TwoStep, 'delete', direct(admin))).toEqual({ owner: { not_equals: ADMIN } })
    expect(await ask(TwoStep, 'delete', direct(member))).toBe(false)
    expect(await ask(TwoStep, 'delete', direct(machine))).toBe(false)
  })

  it('shows its secret, its recovery codes and its counters to nobody', async () => {
    const hidden = ['secret', 'recoveryCodes', 'lastStep', 'attempts', 'windowStartedAt']
    for (const field of TwoStep.fields) {
      if ('name' in field && hidden.includes(field.name)) {
        const access = (field as { access?: { read?: (args: unknown) => unknown } }).access
        expect(await access?.read?.({ req: direct(admin) }), field.name).toBe(false)
        hidden.splice(hidden.indexOf(field.name), 1)
      }
    }
    expect(hidden).toEqual([])
  })
})

describe('a request that did not arrive through the web app', () => {
  it('lets the owner read every tenant, which is what the payload admin is for', async () => {
    for (const collection of TENANT_COLLECTIONS) {
      expect(await ask(collection, 'read', direct(admin)), collection.slug).toBe(true)
    }
  })

  it('lets an owner-authenticated api client administer other tenants, as the e2e teardown does', async () => {
    for (const collection of TENANT_UPDATES) {
      expect(await ask(collection, 'update', direct(admin)), collection.slug).toBe(true)
      expect(await ask(collection, 'delete', direct(admin)), collection.slug).toBe(true)
    }
  })

  it('still pins a member to their own rows', async () => {
    for (const collection of TENANT_COLLECTIONS) {
      expect(await ask(collection, 'read', direct(member)), collection.slug).toEqual({
        owner: { equals: BOB },
      })
    }
  })
})

describe('the machine identity the prices worker signs in as', () => {
  it('reads every tenant, which the per-tenant refresh loop walks', async () => {
    for (const collection of TENANT_COLLECTIONS) {
      expect(await ask(collection, 'read', direct(machine)), collection.slug).toBe(true)
    }
  })

  it('writes across tenants on the collections the cron owns', async () => {
    for (const collection of MACHINE_WRITTEN) {
      expect(await ask(collection, 'update', direct(machine)), collection.slug).toBe(true)
      expect(await ask(collection, 'delete', direct(machine)), collection.slug).toBe(true)
    }
  })

  it('keeps its reach whatever surface header a request carries', async () => {
    for (const collection of TENANT_COLLECTIONS) {
      expect(await ask(collection, 'read', fromApp(machine)), collection.slug).toBe(true)
    }
    expect(await ask(PriceFetchLog, 'read', fromApp(machine))).toBe(true)
  })
})

describe('the net-worth snapshots', () => {
  it('are written only by the prices worker and the operator, never by a member', async () => {
    for (const operation of ['create', 'update', 'delete'] as const) {
      expect(await ask(Snapshots, operation, direct(member)), operation).toBe(false)
      expect(await ask(Snapshots, operation, fromApp(member)), operation).toBe(false)
      expect(await ask(Snapshots, operation, fromApp(admin)), operation).toBe(false)
      expect(await ask(Snapshots, operation, direct(machine)), operation).toBe(true)
      expect(await ask(Snapshots, operation, direct(admin)), operation).toBe(true)
    }
  })

  it('are still read by their own tenant', async () => {
    expect(await ask(Snapshots, 'read', direct(member))).toEqual({ owner: { equals: BOB } })
  })
})

describe('the price fetch log, which belongs to no tenant', () => {
  it('reads whole only to a request that reaches across tenants', async () => {
    expect(await ask(PriceFetchLog, 'read', direct(admin))).toBe(true)
    expect(await ask(PriceFetchLog, 'read', direct(machine))).toBe(true)
  })

  it('reads to nobody who is not active', async () => {
    const suspended = { id: BOB, role: 'member', status: 'suspended' } as Actor

    expect(await ask(PriceFetchLog, 'read', direct(null))).toBe(false)
    expect(await ask(PriceFetchLog, 'read', fromApp(suspended))).toBe(false)
  })

  it('is still written only by a request that reaches across tenants', async () => {
    for (const operation of ['create', 'update', 'delete'] as const) {
      expect(await ask(PriceFetchLog, operation, fromApp(member)), operation).toBe(false)
      expect(await ask(PriceFetchLog, operation, direct(member)), operation).toBe(false)
      expect(await ask(PriceFetchLog, operation, fromApp(admin)), operation).toBe(false)
      expect(await ask(PriceFetchLog, operation, direct(machine)), operation).toBe(true)
    }
  })
})

describe('an anonymous or suspended requester', () => {
  it('reads nothing, whichever surface it claims', async () => {
    const suspended = { id: BOB, role: 'member', status: 'suspended' } as Actor
    for (const collection of TENANT_COLLECTIONS) {
      expect(await ask(collection, 'read', fromApp(null)), collection.slug).toBe(false)
      expect(await ask(collection, 'read', direct(null)), collection.slug).toBe(false)
      expect(await ask(collection, 'read', fromApp(suspended)), collection.slug).toBe(false)
    }
  })
})

describe('a signup that never confirmed its address', () => {
  const unconfirmed = { id: BOB, role: 'member', status: 'active', _verified: false } as Actor

  it('holds no tenant: it reads and writes nothing', async () => {
    for (const collection of TENANT_COLLECTIONS) {
      expect(await ask(collection, 'read', direct(unconfirmed)), collection.slug).toBe(false)
    }
    expect(await ask(Holdings, 'create', direct(unconfirmed))).toBe(false)
    expect(await ask(Holdings, 'update', fromApp(unconfirmed))).toBe(false)
  })

  it('leaves a confirmed member, and a row from before confirmation existed, alone', async () => {
    const confirmed = { ...member, _verified: true } as Actor

    expect(await ask(Holdings, 'read', direct(confirmed))).toEqual({ owner: { equals: BOB } })
    expect(await ask(Holdings, 'read', direct(member))).toEqual({ owner: { equals: BOB } })
  })
})
