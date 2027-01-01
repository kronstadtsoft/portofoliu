import { apiKeyPrefixOf, sha256Hex } from '@portfolio/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const HELD = `pat_${'a'.repeat(43)}`

const REMOVED = `pat_${'b'.repeat(43)}`

const held = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], holderStatus: 'active' }))

const spent = vi.hoisted(() => new Map<string, number>())

vi.mock('@payload-config', () => ({ default: {} }))

vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => ({
    env: {
      FREE_KEY_LIMITER: {
        limit: ({ key }: { key: string }) => {
          const count = (spent.get(key) ?? 0) + 1
          spent.set(key, count)
          return Promise.resolve({ success: count <= 2 })
        },
      },
    },
  }),
}))

vi.mock('../src/auth/meter', async (original) => ({
  ...(await original<typeof import('../src/auth/meter')>()),
  recordOperation: () => Promise.resolve(),
  usedToday: () => Promise.resolve(0),
}))

vi.mock('../src/auth/afterResponse', () => ({ afterResponse: () => undefined }))

vi.mock('payload', async (original) => ({
  ...(await original<typeof import('payload')>()),
  getPayload: () =>
    Promise.resolve({
      db: { updateOne: () => Promise.resolve() },
      find: ({ where }: { where: { keyPrefix: { equals: string } } }) =>
        Promise.resolve({
          docs: held.rows.filter((row) => row['keyPrefix'] === where.keyPrefix.equals),
        }),
      findByID: () =>
        Promise.resolve({ id: 7, role: 'member', status: held.holderStatus, plan: 'free' }),
      logger: { error: () => undefined },
    }),
}))

const { metered } = await import('../src/auth/metered')

const FORBIDDEN = 403

const UNAUTHORIZED = 401

const TOO_MANY_REQUESTS = 429

const refusing = metered(() =>
  Promise.resolve(Response.json({ errors: [{ message: 'not allowed' }] }, { status: FORBIDDEN })),
)

const asked = (token: string) =>
  refusing(
    new Request('https://cms.portofoliu.app/api/holdings', {
      headers: { authorization: `Bearer ${token}` },
    }),
    { params: Promise.resolve({ slug: ['holdings'] }) },
  )

beforeEach(async () => {
  spent.clear()
  held.holderStatus = 'active'
  held.rows = [
    {
      id: 3,
      keyHash: await sha256Hex(HELD),
      keyPrefix: apiKeyPrefixOf(HELD),
      lastUsedAt: new Date().toISOString(),
      owner: 7,
      scope: 'read',
    },
  ]
})

describe('a request that carries a personal API key', () => {
  it('is told the key is no longer valid when no key matches it', async () => {
    const answer = await asked(REMOVED)

    expect(answer.status).toBe(UNAUTHORIZED)
    expect(answer.headers.get('www-authenticate')).toContain('invalid_token')
  })

  it('keeps an ordinary refusal at 403 when the key is held', async () => {
    expect((await asked(HELD)).status).toBe(FORBIDDEN)
  })

  it('counts a new key from zero when it has the id of a deleted one', async () => {
    await asked(HELD)
    await asked(HELD)
    expect((await asked(HELD)).status).toBe(TOO_MANY_REQUESTS)

    held.rows = [
      { ...held.rows[0], keyHash: await sha256Hex(REMOVED), keyPrefix: apiKeyPrefixOf(REMOVED) },
    ]
    expect((await asked(REMOVED)).status).toBe(FORBIDDEN)
  })

  it('keeps a suspended holder at 403, because the key itself still exists', async () => {
    held.holderStatus = 'suspended'

    expect((await asked(HELD)).status).toBe(FORBIDDEN)
  })
})
