import {
  FRONT_DOOR_HEADER,
  TWO_STEP_EXPIRED_CODE,
  TWO_STEP_REQUIRED_CODE,
  TWO_STEP_TOO_MANY_CODE,
  TWO_STEP_WRONG_CODE,
} from '@portfolio/shared'
import type { Endpoint, PayloadRequest } from 'payload'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { oauthLogin, twoStepLogin } from '../src/auth/oauthLogin'
import { totpAt } from '../src/auth/totp'
import { confirm, renewRecoveryCodes, start, status, stop } from '../src/auth/twoStep'
import { ATTEMPTS, confirmTwoStep } from '../src/auth/twoStepStore'
import type { User } from '../src/payload-types'
import { HELD_PASSWORD, STORED_PASSWORD } from './fakes/password'
import { realPayload } from './fakes/payloadConfig'

const { payload, sqlite } = await realPayload()
const sendEmail = vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined)

const EMAIL = 'ana@qa.portofoliu.app'
const OWNER_EMAIL = 'owner@qa.portofoliu.app'
const SUBJECT = 'apple-sub-1'
const FRONT_DOOR = 'test-front-door-secret'
const STEP_MS = 30_000

type Holder = User & { collection: 'users'; _sid: string }

const seed = (email: string, role: string, hasPassword = 1): number => {
  const now = new Date().toISOString()
  const { lastInsertRowid } = sqlite
    .prepare(
      `INSERT INTO users (name, email, role, status, plan, _verified, has_password, hash, salt, created_at, updated_at)
       VALUES ('Ana', ?, ?, 'active', 'free', 1, ?, ?, ?, ?, ?)`,
    )
    .run(email, role, hasPassword, STORED_PASSWORD.hash, STORED_PASSWORD.salt, now, now)
  return Number(lastInsertRowid)
}

interface Answer {
  readonly status: number
  readonly body: Record<string, unknown>
  readonly code: unknown
}

// Payload turns an error an endpoint throws into a response; the same is done here.
const post = async (
  endpoint: Endpoint,
  body: Record<string, unknown>,
  user: Holder | null = null,
  headers: Record<string, string> = {},
): Promise<Answer> => {
  const text = JSON.stringify(body)
  const req = {
    body: text,
    context: {},
    headers: new Headers({ 'Content-Type': 'application/json', ...headers }),
    method: 'POST',
    payload,
    text: () => Promise.resolve(text),
    user,
  } as unknown as PayloadRequest
  try {
    const response = (await endpoint.handler(req)) as Response
    const answered = (await response.json()) as Record<string, unknown>
    return { status: response.status, body: answered, code: answered['code'] }
  } catch (error) {
    const { status: refused, data } = error as { status: number; data: Record<string, unknown> }
    return { status: refused, body: data, code: data['code'] }
  }
}

const fromWeb = { [FRONT_DOOR_HEADER]: FRONT_DOOR }

const finish = (challenge: unknown, code: string, headers = fromWeb): Promise<Answer> =>
  post(twoStepLogin, { challenge, code }, null, headers)

const login = async (password = HELD_PASSWORD, email = EMAIL): Promise<Answer> => {
  try {
    const done = await payload.login({ collection: 'users', data: { email, password } })
    return { status: 200, body: { token: done.token }, code: undefined }
  } catch (error) {
    const { status: refused, data } = error as {
      status: number
      data?: Record<string, unknown> | null
    }
    return { status: refused, body: data ?? {}, code: data?.['code'] }
  }
}

const sessionsOf = (id: number): string[] =>
  (
    sqlite.prepare('SELECT id FROM users_sessions WHERE _parent_id = ?').all(id) as {
      id: string
    }[]
  ).map((row) => row.id)

const holderOf = async (id: number): Promise<Holder> => {
  const row = await payload.findByID({ collection: 'users', id, overrideAccess: true })
  return { ...row, collection: 'users', _sid: sessionsOf(id)[0] ?? '' } as Holder
}

const subjects = (): string[] =>
  sendEmail.mock.calls.map(([message]) => String((message as { subject: string }).subject))

// The setup of a test, which stops the test when it goes wrong.
const must = (answer: Answer, wanted: { status?: number; code?: string }): Answer => {
  if (
    (wanted.status !== undefined && answer.status !== wanted.status) ||
    (wanted.code !== undefined && answer.code !== wanted.code)
  ) {
    throw new Error(`Expected ${JSON.stringify(wanted)}, got ${JSON.stringify(answer)}`)
  }
  return answer
}

interface TurnedOn {
  readonly id: number
  readonly holder: Holder
  readonly secret: string
  readonly recoveryCodes: string[]
  /** A code no sign-in has used yet: each call moves the clock on by one step. */
  readonly nextCode: () => Promise<string>
}

const turnOn = async (id = seed(EMAIL, 'member'), email = EMAIL): Promise<TurnedOn> => {
  must(await login(HELD_PASSWORD, email), { status: 200 })
  const holder = await holderOf(id)
  const started = must(await post(start, { currentPassword: HELD_PASSWORD }, holder), {
    status: 200,
  })
  const secret = String(started.body['secret'])
  const nextCode = () => {
    vi.setSystemTime(Date.now() + STEP_MS)
    return totpAt(secret, new Date())
  }
  const confirmed = must(await post(confirm, { code: await nextCode() }, holder), { status: 200 })
  return {
    id,
    holder,
    secret,
    recoveryCodes: confirmed.body['recoveryCodes'] as string[],
    nextCode,
  }
}

const challengeFrom = async (): Promise<unknown> => {
  const first = must(await login(), { code: TWO_STEP_REQUIRED_CODE })
  return first.body['challenge']
}

afterAll(async () => {
  vi.useRealTimers()
  await payload.destroy()
  vi.unstubAllEnvs()
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.stubEnv('SIGNUP_SECRET', FRONT_DOOR)
  for (const table of ['two_step', 'users_identities', 'users_sessions', 'users']) {
    sqlite.exec(`DELETE FROM ${table}`)
  }
  sendEmail.mockClear()
})

describe('turning on two-step sign-in', () => {
  it('needs the password, then a code from the app, and answers ten recovery codes', async () => {
    const id = seed(EMAIL, 'member')
    await login()
    const holder = await holderOf(id)

    expect((await post(start, { currentPassword: 'not it' }, holder)).status).toBe(400)
    const started = await post(start, { currentPassword: HELD_PASSWORD }, holder)
    const secret = String(started.body['secret'])
    expect(started.body['uri']).toContain(`secret=${secret}`)

    // Not on until a code proves that the app has the secret.
    expect((await login()).status).toBe(200)
    expect(await post(confirm, { code: '000000' }, holder)).toMatchObject({
      status: 400,
      code: TWO_STEP_WRONG_CODE,
    })
    expect((await login()).status).toBe(200)

    const done = await post(confirm, { code: await totpAt(secret, new Date()) }, holder)
    expect(new Set(done.body['recoveryCodes'] as string[]).size).toBe(10)
    expect((await login()).code).toBe(TWO_STEP_REQUIRED_CODE)
    expect(subjects()).toEqual(['Two-step sign-in was turned on for your Portofoliu membership'])
  })

  it('signs out every other device, and leaves this one', async () => {
    const id = seed(EMAIL, 'member')
    await login()
    await login()
    await login()
    expect(sessionsOf(id)).toHaveLength(3)
    const { _sid: mine } = await holderOf(id)

    const holder = await holderOf(id)
    const { body } = await post(start, { currentPassword: HELD_PASSWORD }, holder)
    await post(confirm, { code: await totpAt(String(body['secret']), new Date()) }, holder)

    expect(sessionsOf(id)).toEqual([mine])
  })

  it('is not on, and ends no session, when the other sessions could not be ended', async () => {
    const id = seed(EMAIL, 'member')
    await login()
    await login()
    const holder = await holderOf(id)
    const { body } = await post(start, { currentPassword: HELD_PASSWORD }, holder)
    const code = await totpAt(String(body['secret']), new Date())
    sqlite.exec(`CREATE TRIGGER no_revoke BEFORE DELETE ON users_sessions
      BEGIN SELECT RAISE(ABORT, 'D1 is unavailable'); END`)
    try {
      await expect(post(confirm, { code }, holder)).rejects.toThrow()
    } finally {
      sqlite.exec('DROP TRIGGER no_revoke')
    }

    expect((await post(status, {}, holder)).body).toMatchObject({ on: false })
    expect(sessionsOf(id)).toHaveLength(2)
  })

  it('ends no session when the setup was replaced before the code arrived', async () => {
    const id = seed(EMAIL, 'member')
    await login()
    await login()
    const holder = await holderOf(id)
    must(await post(start, { currentPassword: HELD_PASSWORD }, holder), { status: 200 })

    const codes = await confirmTwoStep(payload, id, { sealed: 'another setup', sid: holder._sid })
    expect(codes).toBeNull()
    expect(sessionsOf(id)).toHaveLength(2)
  })

  it('says to start again when the setup it belongs to is gone', async () => {
    const id = seed(EMAIL, 'member')
    await login()

    const late = await post(confirm, { code: '000000' }, await holderOf(id))
    expect(late.status).toBe(409)
    expect(JSON.stringify(late.body)).toContain('Start again')
  })

  it('stores neither the secret nor a recovery code as it is', async () => {
    const { id, secret, recoveryCodes } = await turnOn()
    const row = JSON.stringify(sqlite.prepare('SELECT * FROM two_step WHERE owner_id = ?').get(id))

    expect(row).not.toContain(secret)
    for (const code of recoveryCodes) {
      expect(row).not.toContain(code)
    }
  })

  it('cannot be started over while it is on', async () => {
    const { holder } = await turnOn()

    expect((await post(start, { currentPassword: HELD_PASSWORD }, holder)).status).toBe(409)
    expect((await post(confirm, { code: '000000' }, holder)).status).toBe(409)
  })

  it('is refused to an API key', async () => {
    const id = seed(EMAIL, 'member')
    await login()
    const byKey = { ...(await holderOf(id)), _apiKey: { id: 1, scope: 'read-write' } } as Holder

    for (const endpoint of [status, start, confirm, stop, renewRecoveryCodes]) {
      expect((await post(endpoint, { currentPassword: HELD_PASSWORD }, byKey)).status).toBe(403)
    }
  })
})

describe('signing in with two steps', () => {
  it('gives no session for the password alone, and one for the password and a code', async () => {
    const { id, nextCode } = await turnOn()
    const before = sessionsOf(id)

    const challenge = await challengeFrom()
    expect(sessionsOf(id)).toEqual(before)

    const done = await finish(challenge, await nextCode())
    expect(done.status).toBe(200)
    expect(done.body['token']).toBeTruthy()
    expect(done.body['user']).toMatchObject({ id, email: EMAIL })
    expect(sessionsOf(id)).toHaveLength(before.length + 1)
  })

  it('still answers a wrong password as a wrong password', async () => {
    await turnOn()

    const wrong = await login('not the password at all')
    expect(wrong.status).toBe(401)
    expect(wrong.code).toBeUndefined()
  })

  it('accepts each code once, even for two sign-ins at the same moment', async () => {
    const { nextCode } = await turnOn()
    const challenge = await challengeFrom()
    const code = await nextCode()

    const both = await Promise.all([finish(challenge, code), finish(challenge, code)])

    expect(both.map((done) => done.status).sort()).toEqual([200, 401])
    expect((await finish(challenge, code)).code).toBe(TWO_STEP_WRONG_CODE)
  })

  it('does not accept a code older than the last one used', async () => {
    const { nextCode } = await turnOn()
    const challenge = await challengeFrom()
    const older = await nextCode()
    const newer = await nextCode()

    expect((await finish(challenge, newer)).status).toBe(200)
    expect((await finish(challenge, older)).code).toBe(TWO_STEP_WRONG_CODE)
  })

  it('accepts a recovery code once, says how many are left, and tells the member', async () => {
    const { holder, recoveryCodes } = await turnOn()
    const challenge = await challengeFrom()
    const [code = ''] = recoveryCodes

    expect((await finish(challenge, code.toLowerCase())).status).toBe(200)
    expect((await finish(challenge, code)).code).toBe(TWO_STEP_WRONG_CODE)
    expect((await post(status, {}, holder)).body).toMatchObject({ on: true, recoveryLeft: 9 })
    expect(subjects()).toContain('A recovery code was used to sign in to Portofoliu')
  })

  it('stops guessing after ten wrong codes, warns the member, and opens again later', async () => {
    const { nextCode } = await turnOn()
    const challenge = await challengeFrom()

    const guesses = await Promise.all(
      Array.from({ length: ATTEMPTS }, () => finish(challenge, '000000')),
    )
    expect(guesses.every((guess) => guess.code === TWO_STEP_WRONG_CODE)).toBe(true)
    expect(subjects().filter((subject) => subject.startsWith('Someone could not'))).toHaveLength(1)

    const right = await finish(challenge, await nextCode())
    expect(right).toMatchObject({ status: 429, code: TWO_STEP_TOO_MANY_CODE })

    vi.setSystemTime(Date.now() + 16 * 60_000)
    expect((await finish(await challengeFrom(), await nextCode())).status).toBe(200)
  })

  it('refuses a first step that is old, changed, or from before a new password', async () => {
    const { id, nextCode } = await turnOn()
    const challenge = String(await challengeFrom())

    expect((await finish(`${challenge.slice(0, -4)}AAAA`, await nextCode())).code).toBe(
      TWO_STEP_EXPIRED_CODE,
    )
    sqlite.prepare('UPDATE users SET hash = ? WHERE id = ?').run('another-hash', id)
    expect((await finish(challenge, await nextCode())).code).toBe(TWO_STEP_EXPIRED_CODE)
    sqlite.prepare('UPDATE users SET hash = ? WHERE id = ?').run(STORED_PASSWORD.hash, id)
    vi.setSystemTime(Date.now() + 11 * 60_000)
    expect((await finish(challenge, await nextCode())).code).toBe(TWO_STEP_EXPIRED_CODE)
  })

  it('gives no session when it was off only while the code was checked', async () => {
    const { id, nextCode } = await turnOn()
    const challenge = await challengeFrom()
    const before = sessionsOf(id)
    const code = await nextCode()
    const { client } = payload.db as unknown as {
      client: { batch: (statements: { query?: string }[]) => Promise<unknown[]> }
    }
    const batch = client.batch.bind(client)
    let checks = 0
    // The two reads of the check find no row, and the row is back before the session is written.
    const spy = vi.spyOn(client, 'batch').mockImplementation(async (statements) => {
      checks += 1
      if (checks > 2) {
        return batch(statements)
      }
      sqlite.prepare('UPDATE two_step SET owner_id = NULL').run()
      try {
        return await batch(statements)
      } finally {
        sqlite.prepare('UPDATE two_step SET owner_id = ?').run(id)
      }
    })
    const late = await finish(challenge, code)
    spy.mockRestore()

    expect(checks).toBeGreaterThan(2)
    expect(late.code).toBe(TWO_STEP_REQUIRED_CODE)
    expect(sessionsOf(id)).toEqual(before)
  })

  it('refuses a member suspended between the steps', async () => {
    const { id, nextCode } = await turnOn()
    const challenge = await challengeFrom()
    const before = sessionsOf(id)
    sqlite.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(id)

    expect((await finish(challenge, await nextCode())).status).toBe(403)
    expect(sessionsOf(id)).toEqual(before)
  })

  it('is finished only through the web app, never on the public CMS address', async () => {
    const { nextCode } = await turnOn()

    const direct = await finish(await challengeFrom(), await nextCode(), {} as typeof fromWeb)
    expect(direct.status).toBe(403)
  })
})

describe('the other ways in, once it is on', () => {
  it('asks for the code after Apple or Google too', async () => {
    const { id, nextCode } = await turnOn()
    const before = sessionsOf(id)

    const first = await post(
      oauthLogin,
      { provider: 'apple', subject: SUBJECT, email: EMAIL, emailVerified: true },
      null,
      fromWeb,
    )

    expect(first.code).toBe(TWO_STEP_REQUIRED_CODE)
    expect(sessionsOf(id)).toEqual(before)
    expect((await finish(first.body['challenge'], await nextCode())).status).toBe(200)
  })

  it('changes the password from a reset link, but does not sign in with it', async () => {
    const { id } = await turnOn()
    sqlite
      .prepare(
        'UPDATE users SET reset_password_token = ?, reset_password_expiration = ? WHERE id = ?',
      )
      .run('a-reset-link', new Date(Date.now() + 3_600_000).toISOString(), id)

    await expect(
      payload.resetPassword({
        collection: 'users',
        data: { password: 'a quiet ledger by the harbour', token: 'a-reset-link' },
        overrideAccess: false,
      }),
    ).rejects.toMatchObject({ data: { code: 'password-saved' } })

    expect(sessionsOf(id)).toEqual([])
    expect((await login('a quiet ledger by the harbour')).code).toBe(TWO_STEP_REQUIRED_CODE)
  })

  it('takes the owner’s code right after the password on the public sign-in', async () => {
    const { nextCode } = await turnOn(seed(OWNER_EMAIL, 'owner'), OWNER_EMAIL)
    const onAdmin = (password: string) =>
      payload.login({
        collection: 'users',
        data: { email: OWNER_EMAIL, password },
        req: { headers: new Headers(), payloadAPI: 'REST' } as unknown as PayloadRequest,
      })

    await expect(onAdmin(HELD_PASSWORD)).rejects.toMatchObject({
      data: { code: TWO_STEP_REQUIRED_CODE },
    })
    await expect(onAdmin(`${HELD_PASSWORD}000000`)).rejects.toMatchObject({
      data: { code: TWO_STEP_WRONG_CODE },
    })
    const wrongPassword = await onAdmin(`not the password${await nextCode()}`).catch(
      (error: unknown) => error as { status: number; data?: { code?: unknown } | null },
    )
    expect(wrongPassword).toMatchObject({ status: 401 })
    expect((wrongPassword as { data?: { code?: unknown } | null }).data?.code).toBeUndefined()
    expect((await onAdmin(`${HELD_PASSWORD}${await nextCode()}`)).token).toBeTruthy()
  })
})

describe('a member who lost the phone and every recovery code', () => {
  it('is let in again once the owner deletes the row, and is told', async () => {
    const { id } = await turnOn()
    const [row] = (await payload.find({ collection: 'two-step', overrideAccess: true })).docs
    const asOwner = { id: id + 1, role: 'owner', status: 'active', collection: 'users' }

    await payload.delete({
      collection: 'two-step',
      id: row?.id ?? 0,
      overrideAccess: false,
      user: asOwner as unknown as Holder,
    })

    expect((await login()).status).toBe(200)
    expect(subjects()).toContain('Two-step sign-in was turned off for your Portofoliu membership')
  })
})

describe('a member who signed in with the last recovery code', () => {
  const signedInByRecovery = async (first: () => Promise<unknown>) => {
    const { id, recoveryCodes, holder } = await turnOn()
    const [code = ''] = recoveryCodes
    must(await finish(await first(), code), { status: 200 })
    const sid = sessionsOf(id).find((session) => session !== holder._sid) ?? ''
    return { id, other: holder, holder: { ...(await holderOf(id)), _sid: sid } as Holder }
  }

  it('makes new codes in that session without another code, but not without the password', async () => {
    const { holder, other } = await signedInByRecovery(challengeFrom)

    expect((await post(status, {}, holder)).body).toMatchObject({ codeNeeded: false })
    expect((await post(renewRecoveryCodes, { currentPassword: 'not it' }, holder)).status).toBe(400)
    const renewed = await post(renewRecoveryCodes, { currentPassword: HELD_PASSWORD }, holder)
    expect(renewed.body['recoveryCodes']).toHaveLength(10)

    // Another session of the same member still needs one.
    expect((await post(status, {}, other)).body).toMatchObject({ codeNeeded: true })
    expect((await post(stop, { currentPassword: HELD_PASSWORD }, other)).status).toBe(400)
  })

  it('is a right of that session only, not of one that used the app', async () => {
    const { id, holder, nextCode } = await turnOn()
    must(await finish(await challengeFrom(), await nextCode()), { status: 200 })
    const sid = sessionsOf(id).find((session) => session !== holder._sid) ?? ''
    const byApp = { ...holder, _sid: sid } as Holder

    expect((await post(status, {}, byApp)).body).toMatchObject({ codeNeeded: true })
    expect((await post(stop, { currentPassword: HELD_PASSWORD }, byApp)).status).toBe(400)
    expect((await post(status, {}, byApp)).body).toMatchObject({ on: true })
  })

  it('does not count a form sent without a code as a guess', async () => {
    const { holder, nextCode } = await turnOn()
    for (let sent = 0; sent <= ATTEMPTS; sent += 1) {
      const refused = await post(stop, { currentPassword: HELD_PASSWORD, code: ' ' }, holder)
      expect(refused).toMatchObject({ status: 400, code: undefined })
    }

    expect((await finish(await challengeFrom(), await nextCode())).status).toBe(200)
  })

  it('needs a code again after 15 minutes', async () => {
    const { holder } = await signedInByRecovery(challengeFrom)
    vi.setSystemTime(Date.now() + 16 * 60_000)

    expect((await post(status, {}, holder)).body).toMatchObject({ codeNeeded: true })
    expect((await post(stop, { currentPassword: HELD_PASSWORD }, holder)).status).toBe(400)
  })

  it('can turn it off without a password after Apple or Google', async () => {
    const { id, holder } = await signedInByRecovery(async () => {
      const first = await post(
        oauthLogin,
        { provider: 'apple', subject: SUBJECT, email: EMAIL, emailVerified: true },
        null,
        fromWeb,
      )
      return first.body['challenge']
    })
    sqlite.prepare('UPDATE users SET has_password = 0 WHERE id = ?').run(id)

    // Later than the five minutes a social sign-in counts as fresh elsewhere.
    vi.setSystemTime(Date.now() + 14 * 60_000)

    expect((await post(stop, {}, { ...holder, hasPassword: false })).status).toBe(200)
    expect((await login()).status).toBe(200)
  })
})

describe('an unfinished setup', () => {
  it('is deleted by the owner without a notice that anything was turned off', async () => {
    const id = seed(EMAIL, 'member')
    await login()
    await post(start, { currentPassword: HELD_PASSWORD }, await holderOf(id))

    await payload.delete({ collection: 'two-step', where: {}, overrideAccess: true })

    expect(subjects()).toEqual([])
  })
})

describe('turning it off, and new recovery codes', () => {
  it('tells the member when ten wrong codes were typed in Settings', async () => {
    const { holder } = await turnOn()
    for (let guess = 0; guess < ATTEMPTS; guess += 1) {
      await post(stop, { currentPassword: HELD_PASSWORD, code: '000000' }, holder)
    }

    expect(subjects().filter((subject) => subject.startsWith('Wrong codes'))).toHaveLength(1)
  })

  it('needs the password and a code, then asks for neither code nor app again', async () => {
    const { holder, nextCode } = await turnOn()

    expect(
      (await post(stop, { currentPassword: 'not it', code: await nextCode() }, holder)).status,
    ).toBe(400)
    expect(
      (await post(stop, { currentPassword: HELD_PASSWORD, code: '000000' }, holder)).code,
    ).toBe(TWO_STEP_WRONG_CODE)
    expect((await login()).code).toBe(TWO_STEP_REQUIRED_CODE)

    const off = await post(stop, { currentPassword: HELD_PASSWORD, code: await nextCode() }, holder)
    expect(off.status).toBe(200)
    expect((await login()).status).toBe(200)
    expect(subjects()).toContain('Two-step sign-in was turned off for your Portofoliu membership')
    expect((await post(stop, { currentPassword: HELD_PASSWORD, code: '1' }, holder)).status).toBe(
      409,
    )
  })

  it('ends the old recovery codes when new ones are made', async () => {
    const { holder, nextCode, recoveryCodes } = await turnOn()

    const renewed = await post(
      renewRecoveryCodes,
      { currentPassword: HELD_PASSWORD, code: await nextCode() },
      holder,
    )
    const fresh = renewed.body['recoveryCodes'] as string[]

    const challenge = await challengeFrom()
    expect((await finish(challenge, recoveryCodes[0] ?? '')).code).toBe(TWO_STEP_WRONG_CODE)
    expect((await finish(challenge, fresh[0] ?? '')).status).toBe(200)
  })

  it('lets a recovery code in after the server’s signing secret changed', async () => {
    const { nextCode, recoveryCodes } = await turnOn()
    const { secret } = payload
    payload.secret = 'another-secret-after-a-rotation-0000'
    try {
      const challenge = await challengeFrom()
      expect((await finish(challenge, await nextCode())).code).toBe(TWO_STEP_WRONG_CODE)
      expect((await finish(challenge, recoveryCodes[0] ?? '')).status).toBe(200)
    } finally {
      payload.secret = secret
    }
  })
})
