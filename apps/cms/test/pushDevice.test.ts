import type { Endpoint, PayloadRequest } from 'payload'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { DEVICES_KEPT, forgetDevice, registerDevice } from '../src/auth/pushDevice'
import type { User } from '../src/payload-types'
import { realPayload } from './fakes/payloadConfig'

const { payload, sqlite } = await realPayload()

const collection = 'push-devices'

type Actor = User & { collection: 'users' }

const seed = async (name: string, role: string): Promise<Actor> => {
  const now = new Date().toISOString()
  const { lastInsertRowid } = sqlite
    .prepare(
      `INSERT INTO users (name, email, role, status, plan, _verified, has_password, created_at, updated_at)
       VALUES (?, ?, ?, 'active', 'free', 1, 1, ?, ?)`,
    )
    .run(name, `${name}@qa.portofoliu.app`, role, now, now)
  const user = await payload.findByID({ collection: 'users', id: Number(lastInsertRowid) })
  return { ...user, collection: 'users' }
}

const ana = await seed('ana', 'member')
const dan = await seed('dan', 'member')
const worker = await seed('worker', 'agent')

const tokenOf = (n: number): string => n.toString(16).padStart(64, '0')

const post = async (endpoint: Endpoint, body: unknown, user: Actor | null): Promise<number> => {
  const text = JSON.stringify(body)
  const response = (await endpoint.handler({
    body: text,
    context: {},
    headers: new Headers({ 'Content-Type': 'application/json' }),
    method: 'POST',
    payload,
    text: () => Promise.resolve(text),
    user,
  } as unknown as PayloadRequest)) as Response
  return response.status
}

const register = (n: number, user: Actor | null, locale = 'en'): Promise<number> =>
  post(registerDevice, { platform: 'ios', token: tokenOf(n), locale }, user)

const stored = async () =>
  (await payload.find({ collection, depth: 0, pagination: false, sort: 'id' })).docs.map(
    ({ owner, token, locale }) => ({ owner, token, locale }),
  )

const seenBy = async (user: Actor) =>
  (await payload.find({ collection, depth: 0, overrideAccess: false, user })).docs

beforeEach(async () => {
  await payload.delete({ collection, where: {} })
})

afterAll(() => payload.destroy())

describe('a phone that receives price alerts', () => {
  it('is stored once, in the language it asked for last', async () => {
    expect(await register(1, ana)).toBe(200)
    expect(await register(1, ana, 'ro')).toBe(200)

    expect(await stored()).toEqual([{ owner: ana.id, token: tokenOf(1), locale: 'ro' }])
  })

  it('follows whoever signed in on it last', async () => {
    await register(1, ana)
    await register(1, dan)

    expect(await stored()).toEqual([{ owner: dan.id, token: tokenOf(1), locale: 'en' }])
  })

  it('makes room for a new one when the member has too many', async () => {
    await register(999, dan)
    for (let n = 1; n <= DEVICES_KEPT + 1; n += 1) {
      await register(n, ana)
      sqlite
        .prepare('UPDATE push_devices SET created_at = ? WHERE token = ?')
        .run(new Date(n * 1000).toISOString(), tokenOf(n))
    }

    const tokens = (await stored()).map(({ token }) => token)
    expect(tokens).toHaveLength(DEVICES_KEPT + 1)
    expect(tokens).not.toContain(tokenOf(1))
    expect(tokens).toContain(tokenOf(999))
  })

  it('is refused without a session, and when it is malformed', async () => {
    expect(await register(1, null)).toBe(401)
    expect(await register(1, worker)).toBe(403)
    expect(await register(1, ana, 'de')).toBe(400)
    expect(await post(registerDevice, { platform: 'ios', token: '../x', locale: 'en' }, ana)).toBe(
      400,
    )
    expect(await stored()).toEqual([])
  })

  it('is forgotten only by its own member', async () => {
    await register(1, ana)

    expect(await post(forgetDevice, { token: tokenOf(1) }, dan)).toBe(200)
    expect(await stored()).toHaveLength(1)
    expect(await post(forgetDevice, { token: tokenOf(1) }, ana)).toBe(200)
    expect(await stored()).toEqual([])
  })

  it('shows its address to the price worker alone', async () => {
    await register(1, ana)

    expect(await seenBy(dan)).toEqual([])
    const [own] = await seenBy(ana)
    expect(own?.platform).toBe('ios')
    expect(own?.token).toBeUndefined()
    const [sent] = await seenBy(worker)
    expect(sent?.token).toBe(tokenOf(1))
  })

  it('is removed by the price worker once it takes no more alerts', async () => {
    await register(1, ana)
    const [row] = await seenBy(worker)

    await payload.delete({ collection, id: row?.id ?? 0, overrideAccess: false, user: worker })
    expect(await stored()).toEqual([])
  })
})
