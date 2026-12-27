import {
  APP_SURFACE_HEADER,
  type ApiKeyScope,
  MEMBER_SURFACE,
  TENANT_COLLECTION_SLUGS,
} from '@portfolio/shared'
import type {
  CollectionConfig,
  Field,
  FieldAccess,
  FilterOptionsProps,
  PayloadRequest,
  RelationshipField,
} from 'payload'
import { describe, expect, it } from 'vitest'
import { PERSONAL_KEY_STRATEGY } from '../src/access/apiKey'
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
import { PushDevices } from '../src/collections/PushDevices'
import { Research } from '../src/collections/Research'
import { Snapshots } from '../src/collections/Snapshots'
import { Tags } from '../src/collections/Tags'
import { Transactions } from '../src/collections/Transactions'
import { TwoStep } from '../src/collections/TwoStep'
import { UserSettings } from '../src/collections/UserSettings'
import { Users } from '../src/collections/Users'
import { normaliseOwner } from '../src/fields/owner'
import { capDocuments, MEMBER_DOCUMENT_QUOTAS, OWNER_CEILING_FACTOR } from '../src/hooks/quota'
import type { User } from '../src/payload-types'
import { createFakePayload, type OwnedRow } from './fakes/payload'

const ADMIN = 1

const BOB = 2

const AGENT = 3

const KEY_ROW = 77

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

const SESSION_ONLY: readonly CollectionConfig[] = [
  ApiKeys,
  ApiKeyUsage,
  CalendarLinks,
  PushDevices,
  TwoStep,
]

const REACHED_BY_KEY: readonly CollectionConfig[] = TENANT_COLLECTIONS.filter(
  (collection) => !SESSION_ONLY.includes(collection),
)

const asRequest = (user: unknown, headers: Headers = new Headers()): PayloadRequest =>
  ({ headers, user }) as unknown as PayloadRequest

const withKey = (user: Actor, scope: ApiKeyScope): PayloadRequest =>
  asRequest({ ...user, _apiKey: { id: KEY_ROW, scope }, _strategy: PERSONAL_KEY_STRATEGY })

const namedOnly = (user: Actor): PayloadRequest =>
  asRequest({ ...user, _strategy: PERSONAL_KEY_STRATEGY })

const scopeless = (user: Actor): PayloadRequest => asRequest({ ...user, _apiKey: { id: KEY_ROW } })

const direct = (user: Actor): PayloadRequest => asRequest(user)

const fromApp = (user: Actor): PayloadRequest =>
  asRequest(user, new Headers({ [APP_SURFACE_HEADER]: MEMBER_SURFACE }))

type Operation = 'create' | 'delete' | 'read' | 'unlock' | 'update'

const WRITES: readonly Operation[] = ['create', 'update', 'delete']

const ask = (collection: CollectionConfig, operation: Operation, req: PayloadRequest) => {
  const guard = collection.access?.[operation]
  if (guard === undefined) {
    throw new Error(`${collection.slug} defines no ${operation} access`)
  }
  return guard({ req })
}

const fieldOf = (collection: CollectionConfig, name: string): Field => {
  const field = collection.fields.find(
    (candidate) => 'name' in candidate && candidate.name === name,
  )
  if (field === undefined) {
    throw new Error(`${collection.slug} has no ${name} field`)
  }
  return field
}

const askField = (
  collection: CollectionConfig,
  name: string,
  operation: 'read' | 'update',
  req: PayloadRequest,
) => {
  const { access } = fieldOf(collection, name) as {
    access?: Record<string, FieldAccess | undefined>
  }
  const guard = access?.[operation]
  if (guard === undefined) {
    throw new Error(`${collection.slug}.${name} defines no ${operation} access`)
  }
  return guard({ req } as unknown as Parameters<FieldAccess>[0])
}

const OWN_ADMIN = { owner: { equals: ADMIN } }

const OWN_BOB = { owner: { equals: BOB } }

const answersFor = (req: PayloadRequest) =>
  Promise.all(
    REACHED_BY_KEY.map(async (collection) => ({
      read: await ask(collection, 'read', req),
      slug: collection.slug,
      writes: await Promise.all(WRITES.map((operation) => ask(collection, operation, req))),
    })),
  )

const capping = (req: PayloadRequest, rows: readonly OwnedRow[]) => {
  const fake = createFakePayload(rows, req.user as Actor)
  const args = { data: {}, operation: 'create', req: { ...fake.req, user: req.user } }
  return Promise.resolve(
    capDocuments('accounts')(args as unknown as Parameters<ReturnType<typeof capDocuments>>[0]),
  )
}

describe('a request carrying a read-only personal key', () => {
  it('reads its own rows on every one of the fifteen tenant collections', async () => {
    for (const answer of await answersFor(withKey(admin, 'read'))) {
      expect(answer.read, answer.slug).toEqual(OWN_ADMIN)
    }
    for (const answer of await answersFor(withKey(member, 'read'))) {
      expect(answer.read, answer.slug).toEqual(OWN_BOB)
    }
    for (const collection of SESSION_ONLY) {
      expect(await ask(collection, 'read', withKey(member, 'read')), collection.slug).toBe(false)
    }
  })

  it('is refused create, update and delete on all of them', async () => {
    expect(TENANT_COLLECTIONS).toHaveLength(TENANT_COLLECTION_SLUGS.length)
    for (const collection of TENANT_COLLECTIONS) {
      for (const operation of WRITES) {
        const asked = `${collection.slug}.${operation}`
        expect(await ask(collection, operation, withKey(admin, 'read')), asked).toBe(false)
        expect(await ask(collection, operation, withKey(member, 'read')), asked).toBe(false)
      }
    }
  })

  it('is refused every write on users, its own row included', async () => {
    for (const holder of [admin, member]) {
      for (const operation of [...WRITES, 'unlock'] as const) {
        expect(await ask(Users, operation, withKey(holder, 'read')), operation).toBe(false)
      }
    }
  })

  it('cannot list or revoke the keys of the account it belongs to', async () => {
    for (const scope of ['read', 'read-write'] as const) {
      for (const holder of [admin, member]) {
        for (const operation of ['read', ...WRITES] as const) {
          expect(await ask(ApiKeys, operation, withKey(holder, scope)), operation).toBe(false)
        }
      }
    }
    expect(await ask(ApiKeys, 'delete', fromApp(admin))).toEqual(OWN_ADMIN)
  })
})

describe('a read-write personal key the owner minted', () => {
  it('never reaches another tenant, though a session on the same account would', async () => {
    for (const collection of REACHED_BY_KEY) {
      const seen = collection.slug
      expect(await ask(collection, 'read', withKey(admin, 'read-write')), seen).toEqual(OWN_ADMIN)
      expect(await ask(collection, 'read', direct(admin)), seen).toBe(true)
    }
  })

  it('writes its own rows and is pinned to them', async () => {
    for (const collection of REACHED_BY_KEY) {
      for (const operation of ['create', 'read', 'update', 'delete'] as const) {
        expect(
          await ask(collection, operation, withKey(admin, 'read-write')),
          `${collection.slug}.${operation}`,
        ).toEqual(await ask(collection, operation, fromApp(admin)))
      }
    }
    expect(await ask(Accounts, 'create', withKey(member, 'read-write'))).toBe(true)
    expect(await ask(Accounts, 'update', withKey(member, 'read-write'))).toEqual(OWN_BOB)
  })

  it('cannot repoint a row at another tenant, because the owner field stays owner-only', () => {
    const { filterOptions } = fieldOf(Accounts, 'owner') as RelationshipField
    const scoped = filterOptions as (props: FilterOptionsProps) => unknown
    const keyed = withKey(admin, 'read-write')

    expect(askField(Accounts, 'owner', 'update', keyed)).toBe(false)
    expect(askField(Accounts, 'owner', 'update', direct(admin))).toBe(true)
    expect(scoped({ req: keyed } as unknown as FilterOptionsProps)).toEqual({
      id: { equals: ADMIN },
    })
    const invented = {
      data: { name: 'Borrowed', owner: BOB },
      operation: 'create',
      req: keyed,
    } as unknown as Parameters<typeof normaliseOwner>[0]

    expect(normaliseOwner(invented)).toEqual({ name: 'Borrowed' })
  })

  it('lets no one unlock an account, the owner included, as no account is ever locked', async () => {
    expect(await ask(Users, 'unlock', direct(admin))).toBe(false)
    expect(await ask(Users, 'unlock', fromApp(admin))).toBe(false)
  })

  it('cannot promote an account, unlock one, or change a password', async () => {
    const keyed = withKey(admin, 'read-write')

    expect(askField(Users, 'role', 'update', keyed)).toBe(false)
    expect(askField(Users, 'status', 'update', keyed)).toBe(false)
    expect(askField(Users, '_verified', 'update', keyed)).toBe(false)
    expect(askField(Users, 'apiKey', 'read', keyed)).toBe(false)
    expect(await ask(Users, 'unlock', keyed)).toBe(false)
    expect(await ask(Users, 'update', keyed)).toBe(false)
    expect(await ask(Users, 'update', direct(admin))).toBe(true)
  })

  it('is bound by the ceiling of the account it acts for, not by the surface it arrives on', async () => {
    const ceiling = MEMBER_DOCUMENT_QUOTAS.accounts * OWNER_CEILING_FACTOR
    const held = Array.from({ length: ceiling }, (_, index) => ({
      collection: 'accounts',
      id: index + 1,
      owner: ADMIN,
    }))
    const met = new RegExp(`limit of ${ceiling} accounts`)

    await expect(capping(withKey(admin, 'read-write'), held)).rejects.toThrow(met)
    await expect(capping(direct(admin), held)).rejects.toThrow(met)
    await expect(capping(direct(admin), held.slice(1))).resolves.toBeDefined()
  })
})

describe('the marker the strategy stamps', () => {
  it('names nothing the users collection can carry', () => {
    const named = Users.fields.flatMap((field) => ('name' in field ? [field.name] : []))

    expect(named).not.toContain('_apiKey')
    expect(named).not.toContain('_strategy')
    expect(PERSONAL_KEY_STRATEGY).not.toBe('api-key')
  })

  it('still denies cross-tenant reach when only the strategy name survives', async () => {
    for (const answer of await answersFor(namedOnly(admin))) {
      expect(answer.read, answer.slug).toEqual(OWN_ADMIN)
      expect(answer.writes, answer.slug).toEqual([false, false, false])
    }
  })

  it('treats a stamp that lost its scope as read-only', async () => {
    for (const answer of await answersFor(scopeless(admin))) {
      expect(answer.read, answer.slug).toEqual(OWN_ADMIN)
      expect(answer.writes, answer.slug).toEqual([false, false, false])
    }
  })
})

describe('the identities that existed before personal keys', () => {
  it('leaves the agent, the admin session and the web app exactly as they were', async () => {
    for (const collection of TENANT_COLLECTIONS) {
      expect(await ask(collection, 'read', direct(admin)), collection.slug).toBe(true)
      expect(await ask(collection, 'read', direct(machine)), collection.slug).toBe(true)
      expect(await ask(collection, 'read', fromApp(admin)), collection.slug).toEqual(OWN_ADMIN)
      expect(await ask(collection, 'read', direct(member)), collection.slug).toEqual(OWN_BOB)
    }
    expect(await ask(Accounts, 'update', direct(admin))).toBe(true)
    expect(await ask(Alerts, 'update', direct(machine))).toBe(true)
  })
})
