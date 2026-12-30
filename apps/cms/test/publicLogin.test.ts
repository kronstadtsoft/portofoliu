import { FRONT_DOOR_HEADER } from '@portfolio/shared'
import type { CollectionBeforeOperationHook } from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const counted = new Map<string, number>()

// Small on purpose: every refused guess spends a real password hash. The live number is in wrangler.jsonc.
const PER_MINUTE = 4

const env = {
  PUBLIC_LOGIN_ADDRESS_LIMITER: {
    limit: ({ key }: { key: string }) => {
      const seen = (counted.get(key) ?? 0) + 1
      counted.set(key, seen)
      return Promise.resolve({ success: seen <= PER_MINUTE })
    },
  },
}

vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: () => ({ env }) }))

const { PUBLIC_LOGIN_LIMIT_MESSAGE, refusePublicMemberLogin } = await import(
  '../src/auth/credentialGuards'
)
const { Users } = await import('../src/collections/Users')

const FRONT_DOOR = 'the-front-door-secret-for-these-tests'

const OWNER = { id: 1, email: 'owner@e2e.invalid', role: 'owner', status: 'active' }

type LoginArgs = Parameters<CollectionBeforeOperationHook>[0]

// Answers that this owner has no second step.
const noTwoStep = {
  prepare: () => ({ bind: () => ({}) }),
  batch: () => Promise.resolve([{ meta: { changes: 0 }, results: [] }]),
}

const signIn = async (email: string, stored: unknown, headers = new Headers()) => {
  const lookups: unknown[] = []
  const args = { data: { email, password: 'a guess at the password' } }
  const outcome = await Promise.resolve()
    .then(() =>
      refusePublicMemberLogin({
        args,
        collection: Users,
        context: {},
        operation: 'login',
        req: {
          headers,
          payload: {
            db: {
              client: noTwoStep,
              findOne: (query: unknown) => {
                lookups.push(query)
                return Promise.resolve(stored)
              },
            },
          },
          payloadAPI: 'REST',
          t: (key: string) => key,
        },
      } as unknown as LoginArgs),
    )
    .then(
      () => 'passed',
      (error: { status?: number; message?: string }) =>
        error.status === 429 ? `429 ${error.message ?? ''}` : 'wrong',
    )
  return { lookups, outcome }
}

beforeEach(() => {
  counted.clear()
  vi.stubEnv('SIGNUP_SECRET', FRONT_DOOR)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('the owner sign-in on the public CMS origin', () => {
  it('answers 429 past the limit at one address, before looking it up', async () => {
    const outcomes: string[] = []
    for (let attempt = 0; attempt < PER_MINUTE; attempt += 1) {
      outcomes.push(
        (await signIn(attempt % 2 === 0 ? 'owner@e2e.invalid' : ' OWNER@E2E.invalid', OWNER))
          .outcome,
      )
    }
    const past = await signIn('owner@e2e.invalid', OWNER)

    expect(outcomes.every((outcome) => outcome === 'passed')).toBe(true)
    expect(past.outcome).toBe(`429 ${PUBLIC_LOGIN_LIMIT_MESSAGE}`)
    expect(past.lookups).toEqual([])
  })

  it('counts an unknown address the same way and answers it the same', async () => {
    for (let attempt = 0; attempt < PER_MINUTE; attempt += 1) {
      await signIn('nobody@e2e.invalid', null)
    }

    expect((await signIn('nobody@e2e.invalid', null)).outcome).toBe(
      `429 ${PUBLIC_LOGIN_LIMIT_MESSAGE}`,
    )
    expect((await signIn('owner@e2e.invalid', OWNER)).outcome).toBe('passed')
  })

  it('never counts sign-in through apps/web, and keeps the address out of the key', async () => {
    const frontDoor = new Headers({ [FRONT_DOOR_HEADER]: FRONT_DOOR })
    for (let attempt = 0; attempt < PER_MINUTE + 5; attempt += 1) {
      await signIn('bob@e2e.invalid', { ...OWNER, role: 'member' }, frontDoor)
    }
    await signIn('owner@e2e.invalid', OWNER)

    expect(counted.size).toBe(1)
    expect([...counted.keys()][0]).toMatch(/^cms-login:[0-9a-f]{64}$/)
  })
})
