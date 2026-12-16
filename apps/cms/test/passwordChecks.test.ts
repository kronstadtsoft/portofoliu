import type { PayloadRequest } from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const counted = new Map<string, number>()

const PER_MINUTE = 5

const env = {
  PASSWORD_CHECK_LIMITER: {
    limit: ({ key }: { key: string }) => {
      const seen = (counted.get(key) ?? 0) + 1
      counted.set(key, seen)
      return Promise.resolve({ success: seen <= PER_MINUTE })
    },
  },
}

vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: () => ({ env }) }))

const { changePassword } = await import('../src/auth/changePassword')
const { TOO_MANY_PASSWORD_CHECKS_MESSAGE } = await import('../src/auth/currentPassword')
const { deleteMembership } = await import('../src/auth/deleteMembership')
const { FRONT_DOOR, GRANT_PUBLIC_KEY, selfMint } = await import('./fakes/grantRequest')
const { HELD_PASSWORD, STORED_PASSWORD } = await import('./fakes/password')

const BOB = 2

const CAROL = 3

const STRONG = 'a quiet ledger by the harbour'

const memberOf = (id: number) => ({
  collection: 'users',
  email: `member${String(id)}@qa.portofoliu.app`,
  id,
  role: 'member',
  status: 'active',
})

const staged = (
  endpoint: { handler: (req: PayloadRequest) => unknown },
  body: unknown,
  id = BOB,
) => {
  const lookups: unknown[] = []
  const text = JSON.stringify(body)
  const req = {
    body: text,
    context: {},
    headers: new Headers({ 'Content-Type': 'application/json' }),
    method: 'POST',
    payload: {
      db: {
        deleteMany: () => Promise.resolve(),
        findOne: (args: unknown) => {
          lookups.push(args)
          return Promise.resolve({ ...memberOf(id), ...STORED_PASSWORD })
        },
      },
      delete: () => Promise.resolve({}),
      logger: { error: () => undefined },
      sendEmail: () => Promise.resolve(),
      update: (args: { data: unknown }) => Promise.resolve(args.data),
    },
    text: () => Promise.resolve(text),
    user: memberOf(id),
  } as unknown as PayloadRequest
  return { lookups, run: async () => (await endpoint.handler(req)) as Response }
}

const guess = (id = BOB) =>
  staged(changePassword, { currentPassword: 'not it at all', newPassword: STRONG }, id)

beforeEach(() => {
  counted.clear()
  vi.stubEnv('MCP_FRONT_DOOR_SECRET', FRONT_DOOR)
  vi.stubEnv('MCP_GRANT_PUBLIC_KEY', GRANT_PUBLIC_KEY)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('guessing the current password', () => {
  it('answers 429 past five checks a minute, without reading or hashing the password', async () => {
    const statuses: number[] = []
    const lookups: unknown[] = []
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const { lookups: read, run } = guess()
      statuses.push((await run()).status)
      lookups.push(...read)
    }

    expect(statuses).toEqual([400, 400, 400, 400, 400, 429, 429, 429, 429, 429, 429, 429])
    expect(lookups).toHaveLength(PER_MINUTE)
  })

  it('says why in words apps/web shows, and when to try again', async () => {
    for (let attempt = 0; attempt < PER_MINUTE; attempt += 1) {
      await guess().run()
    }

    const response = await guess().run()

    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('60')
    expect(await response.json()).toEqual({
      errors: [{ message: TOO_MANY_PASSWORD_CHECKS_MESSAGE }],
    })
  })

  it('counts per member, so one member guessing does not lock out another', async () => {
    for (let attempt = 0; attempt < PER_MINUTE + 1; attempt += 1) {
      await guess(BOB).run()
    }

    expect((await guess(CAROL).run()).status).toBe(400)
    expect([...counted.keys()]).toEqual([`password:${String(BOB)}`, `password:${String(CAROL)}`])
  })

  it('shares one count across a password change, a new key and deleting the membership', async () => {
    for (let attempt = 0; attempt < PER_MINUTE; attempt += 1) {
      await guess().run()
    }

    const deletion = staged(deleteMembership, { currentPassword: HELD_PASSWORD })
    const minted = selfMint({ body: { label: 'A script', scope: 'read' } })

    expect((await deletion.run()).status).toBe(429)
    expect(deletion.lookups).toHaveLength(0)
    expect((await minted.run()).status).toBe(429)
    expect(minted.creates).toHaveLength(0)
  })
})
