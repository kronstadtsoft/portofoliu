import { APP_SURFACE_HEADER, MEMBER_SURFACE } from '@portfolio/shared'
import type { Access, CollectionConfig, PayloadRequest } from 'payload'
import { describe, expect, it } from 'vitest'
import { Holdings } from '../src/collections/Holdings'
import { Policies } from '../src/collections/Policies'
import { Research } from '../src/collections/Research'
import type { User } from '../src/payload-types'

const BOB = 2

type Actor = Pick<User, 'id' | 'role' | 'status'>

const bob = { id: BOB, role: 'member', status: 'active' } as Actor

const suspended = { id: BOB, role: 'member', status: 'suspended' } as Actor

const OPERATOR = 1

const owner = { id: OPERATOR, role: 'owner', status: 'active' } as Actor

const machine = { id: 3, role: 'agent', status: 'active' } as Actor

const VERSIONED: readonly CollectionConfig[] = [Holdings, Research, Policies]

const guardOf = (collection: CollectionConfig): Access => {
  const guard = collection.access?.readVersions
  if (guard === undefined) {
    throw new Error(`${collection.slug} enables versions but defines no readVersions access`)
  }
  return guard
}

const ask = (collection: CollectionConfig, user: Actor | null) =>
  guardOf(collection)({ req: { headers: new Headers(), user } as unknown as PayloadRequest })

const askFromApp = (collection: CollectionConfig, user: Actor | null) =>
  guardOf(collection)({
    req: {
      headers: new Headers({ [APP_SURFACE_HEADER]: MEMBER_SURFACE }),
      user,
    } as unknown as PayloadRequest,
  })

describe('readVersions on every versioned tenant collection', () => {
  it('covers each collection that turns versions on', () => {
    for (const collection of VERSIONED) {
      expect(collection.versions, `${collection.slug} is not versioned`).toBeTruthy()
      expect(typeof guardOf(collection), collection.slug).toBe('function')
    }
  })

  it('pins an active member to the version-scoped owner path', async () => {
    for (const collection of VERSIONED) {
      expect(await ask(collection, bob), collection.slug).toEqual({
        'version.owner': { equals: BOB },
      })
    }
  })

  it('refuses an anonymous or suspended requester', async () => {
    for (const collection of VERSIONED) {
      expect(await ask(collection, null), collection.slug).toBe(false)
      expect(await ask(collection, suspended), collection.slug).toBe(false)
    }
  })

  it('lets the owner read every version from the payload admin', async () => {
    for (const collection of VERSIONED) {
      expect(await ask(collection, owner), collection.slug).toBe(true)
    }
  })

  it('lets the machine identity read every version', async () => {
    for (const collection of VERSIONED) {
      expect(await ask(collection, machine), collection.slug).toBe(true)
    }
  })

  it('pins the owner to their own versions when the web app is asking', async () => {
    for (const collection of VERSIONED) {
      expect(await askFromApp(collection, owner), collection.slug).toEqual({
        'version.owner': { equals: OPERATOR },
      })
    }
  })

  it('leaves a member scoped whichever surface the request claims', async () => {
    for (const collection of VERSIONED) {
      expect(await askFromApp(collection, bob), collection.slug).toEqual({
        'version.owner': { equals: BOB },
      })
      expect(await askFromApp(collection, suspended), collection.slug).toBe(false)
    }
  })
})
