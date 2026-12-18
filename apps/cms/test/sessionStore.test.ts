import { JWTAuthentication, jwtSign, type Payload } from 'payload'
import { describe, expect, it } from 'vitest'
import { SESSION_CAP_DAYS, type SessionStore } from '../src/auth/sessionStore'
import { Users } from '../src/collections/Users'
import { DAY, HOUR, ID, ledger, SECRET } from './fakes/sessionLedger'

describe('the session store', () => {
  const store = (Users.custom as { sessionStore: SessionStore }).sessionStore

  it('caps a session at thirty days from sign-in, then refuses to extend it', async () => {
    const { payload, seed, sessions } = ledger()
    const now = Date.now()
    const asPayload = payload as unknown as Payload
    seed('old', new Date(now - SESSION_CAP_DAYS * DAY + HOUR), new Date(now + HOUR))
    seed('done', new Date(now - SESSION_CAP_DAYS * DAY - HOUR), new Date(now + HOUR))

    const later = new Date(now + 8 * HOUR)
    expect(
      await store.extend({ payload: asPayload, userId: ID, sid: 'old', expiresAt: later }),
    ).toBe(true)
    expect(
      await store.extend({ payload: asPayload, userId: ID, sid: 'done', expiresAt: later }),
    ).toBe(false)
    const old = sessions().find((s) => s.id === 'old')
    expect(Date.parse(old?.expiresAt ?? '')).toBeLessThan(now + 2 * HOUR)
  })

  it('never brings back an expired session, and prunes expired ones on the way', async () => {
    const { payload, seed, sessions } = ledger()
    const now = Date.now()
    const asPayload = payload as unknown as Payload
    seed('gone', new Date(now - 9 * HOUR), new Date(now - HOUR))
    seed('live', new Date(now - HOUR), new Date(now + HOUR))

    expect(
      await store.extend({
        payload: asPayload,
        userId: ID,
        sid: 'gone',
        expiresAt: new Date(now + HOUR),
      }),
    ).toBe(false)
    expect(sessions().map((s) => s.id)).toEqual(['live'])
  })

  it('revokes one session, or all of them', async () => {
    const { payload, seed, sessions } = ledger()
    const now = Date.now()
    const asPayload = payload as unknown as Payload
    for (const id of ['a', 'b', 'c']) {
      seed(id, new Date(now), new Date(now + HOUR))
    }
    await store.revoke({ payload: asPayload, userId: ID, sid: 'b' })
    expect(sessions().map((s) => s.id)).toEqual(['a', 'c'])
    await store.revoke({ payload: asPayload, userId: ID })
    expect(sessions()).toEqual([])
  })
})

describe('a token whose session has expired', () => {
  const signIn = async (expiresAt: number) => {
    const { token } = await jwtSign({
      fieldsToSign: { id: ID, collection: 'users', email: 'bob@qa.portofoliu.app', sid: 's' },
      secret: SECRET,
      tokenExpiration: 3600,
    })
    const payload = {
      secret: SECRET,
      config: { auth: { jwtOrder: ['JWT'] } },
      collections: { users: { config: { slug: 'users', auth: { useSessions: true } } } },
      findByID: () =>
        Promise.resolve({
          id: ID,
          sessions: [
            { id: 's', createdAt: new Date(Date.now() - HOUR), expiresAt: new Date(expiresAt) },
          ],
        }),
    }
    const { user } = await JWTAuthentication({
      headers: new Headers({ Authorization: `JWT ${token}`, DisableAutologin: 'true' }),
      payload: payload as never,
      strategyName: 'local-jwt',
    } as never)
    return user
  }

  it('signs the member in while the session lasts', async () => {
    expect(await signIn(Date.now() + HOUR)).toMatchObject({ id: ID })
  })

  it('signs nobody in once the session has expired, even before the token runs out', async () => {
    expect(await signIn(Date.now() - 1)).toBeNull()
  })
})
