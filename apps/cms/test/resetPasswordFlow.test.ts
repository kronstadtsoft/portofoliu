import { FRONT_DOOR_HEADER } from '@portfolio/shared'
import type { PayloadRequest } from 'payload'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { changePassword } from '../src/auth/changePassword'
import { INVALID_CURRENT_PASSWORD_CODE, unprovenRefusal } from '../src/auth/currentPassword'
import { deleteMembership } from '../src/auth/deleteMembership'
import { carriesFrontDoorSecret } from '../src/auth/frontDoor'
import type { User } from '../src/payload-types'
import { STORED_PASSWORD } from './fakes/password'
import { realPayload } from './fakes/payloadConfig'

const { payload, sqlite } = await realPayload()
vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined)

const EMAIL = 'social.member@qa.portofoliu.app'
const APPLE_SUBJECT = 'apple-sub-1'
const FRONT_DOOR = 'test-front-door-secret'
const RESET_TOKEN = 'reset-token-for-social-member'
const FIRST_PASSWORD = 'a quiet ledger by the harbour'
const SECOND_PASSWORD = 'a second ledger by the river'

const seedSocialMember = (
  expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString(),
): number => {
  const now = new Date().toISOString()
  const inserted = sqlite
    .prepare(
      `INSERT INTO users
         (name, email, role, status, plan, _verified, has_password, hash, salt,
          reset_password_token, reset_password_expiration, created_at, updated_at)
       VALUES (?, ?, 'member', 'active', 'free', 1, 0, ?, ?, ?, ?, ?, ?)`,
    )
    .run('Ada', EMAIL, STORED_PASSWORD.hash, STORED_PASSWORD.salt, RESET_TOKEN, expiresAt, now, now)
  const id = Number(inserted.lastInsertRowid)
  sqlite
    .prepare(
      `INSERT INTO users_identities (_order, _parent_id, id, provider, subject, email)
       VALUES (1, ?, 'ident-1', 'apple', ?, ?)`,
    )
    .run(id, APPLE_SUBJECT, EMAIL)
  return id
}

const sessionUser = async (id: number): Promise<User & { collection: 'users'; _sid: string }> => {
  const row = await payload.findByID({ collection: 'users', id, overrideAccess: true })
  const sid = row.sessions?.[0]?.id
  if (typeof sid !== 'string' || sid === '') {
    throw new Error(`Expected active session for user ${String(id)}`)
  }
  return { ...row, collection: 'users', _sid: sid }
}

const postEndpoint = (
  endpoint: { handler: (req: PayloadRequest) => unknown },
  user: User & { collection: 'users'; _sid: string },
  body: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
): Promise<Response> => {
  const text = JSON.stringify(body)
  const req = {
    body: text,
    context: {},
    headers: new Headers({ 'Content-Type': 'application/json', ...extraHeaders }),
    method: 'POST',
    payload,
    text: () => Promise.resolve(text),
    user,
  } as unknown as PayloadRequest
  return endpoint.handler(req) as Promise<Response>
}

afterAll(async () => {
  await payload.destroy()
  vi.unstubAllEnvs()
})

beforeEach(() => {
  vi.stubEnv('SIGNUP_SECRET', FRONT_DOOR)
  sqlite.exec('DELETE FROM users_identities')
  sqlite.exec('DELETE FROM users_sessions')
  sqlite.exec('DELETE FROM users')
})

describe('resetting a password on a passwordless social account', () => {
  it('sets hasPassword atomically and enforces password checks on subsequent credential flows', async () => {
    const id = seedSocialMember()

    const reset = await payload.resetPassword({
      collection: 'users',
      data: { password: FIRST_PASSWORD, token: RESET_TOKEN },
      overrideAccess: false,
    })

    expect(reset.token).toBeTruthy()
    expect(reset.user['hasPassword']).toBe(true)

    const raw = sqlite
      .prepare(
        'SELECT has_password, reset_password_token, reset_password_expiration FROM users WHERE id = ?',
      )
      .get(id) as Record<string, unknown>
    expect(raw['has_password']).toBe(1)
    expect(raw['reset_password_token']).toBeNull()
    expect(raw['reset_password_expiration']).toBeNull()

    const holder = await sessionUser(id)
    expect(holder.hasPassword).toBe(true)

    const req = { context: {}, payload, user: holder } as unknown as PayloadRequest

    // Even while the session created by resetPassword is brand new (inside the social re-auth
    // window), credential-gated operations must now verify the password rather than bypassing it.
    const wrongKeyCheck = await unprovenRefusal(req, holder, {
      password: 'wrong password',
      before: 'creating an API key',
    })
    expect(wrongKeyCheck).toBeInstanceOf(Response)
    expect(wrongKeyCheck?.status).toBe(400)
    expect(await wrongKeyCheck?.json()).toMatchObject({ code: INVALID_CURRENT_PASSWORD_CODE })

    const rightKeyCheck = await unprovenRefusal(req, holder, {
      password: FIRST_PASSWORD,
      before: 'creating an API key',
    })
    expect(rightKeyCheck).toBeNull()

    const deleteHeaders = { [FRONT_DOOR_HEADER]: FRONT_DOOR }
    expect(await carriesFrontDoorSecret(new Headers(deleteHeaders))).toBe(true)
    const wrongDelete = await postEndpoint(
      deleteMembership,
      holder,
      {
        currentPassword: '',
        socialReauth: { provider: 'apple', subject: APPLE_SUBJECT },
      },
      deleteHeaders,
    )
    expect(wrongDelete.status).toBe(400)
    expect(await wrongDelete.json()).toMatchObject({ code: INVALID_CURRENT_PASSWORD_CODE })
    expect(sqlite.prepare('SELECT id FROM users WHERE id = ?').get(id)).toBeDefined()

    const wrongChange = await postEndpoint(changePassword, holder, {
      currentPassword: '',
      newPassword: SECOND_PASSWORD,
      disconnect: false,
    })
    expect(wrongChange.status).toBe(400)
    expect(await wrongChange.json()).toMatchObject({ code: INVALID_CURRENT_PASSWORD_CODE })

    const rightChange = await postEndpoint(changePassword, holder, {
      currentPassword: FIRST_PASSWORD,
      newPassword: SECOND_PASSWORD,
      disconnect: false,
    })
    expect(rightChange.status).toBe(200)

    const signedIn = await payload.login({
      collection: 'users',
      data: { email: EMAIL, password: SECOND_PASSWORD },
      overrideAccess: false,
    })
    expect(signedIn.token).toBeTruthy()
    expect((signedIn.user as User).hasPassword).toBe(true)
  })

  it('leaves hasPassword false when the reset link is expired', async () => {
    const id = seedSocialMember(new Date(Date.now() - 60_000).toISOString())

    await expect(
      payload.resetPassword({
        collection: 'users',
        data: { password: FIRST_PASSWORD, token: RESET_TOKEN },
        overrideAccess: false,
      }),
    ).rejects.toMatchObject({ status: 403 })

    const raw = sqlite.prepare('SELECT has_password FROM users WHERE id = ?').get(id) as Record<
      string,
      unknown
    >
    expect(raw['has_password']).toBe(0)
  })
})
