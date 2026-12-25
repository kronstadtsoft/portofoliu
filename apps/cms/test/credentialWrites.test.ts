import { PASSWORD_SAVED_CODE } from '@portfolio/shared'
import {
  executeAuthStrategies,
  JWTAuthentication,
  jwtSign,
  type Payload,
  resetPasswordOperation,
  type SanitizedCollectionConfig,
  updateByIDOperation,
} from 'payload'
import { beforeAll, describe, expect, it } from 'vitest'
// Payload does not export this strategy, and the patch changes it.
import { APIKeyAuthentication } from '../node_modules/payload/dist/auth/strategies/apiKey.js'
import { CHECKED_HASH } from '../src/auth/passwordContext'
import { personalApiKey } from '../src/auth/personalApiKey'
import { config, HOUR, ID, ledger, NEW, request, SECRET } from './fakes/sessionLedger'

// Payload writes the whole user row back on every save and treats a failed read as "nobody is
// signed in". The patch changes both; an upgrade that drops it fails here.

const FIELD_TYPES: Record<string, string> = { hasPassword: 'checkbox', sessions: 'json' }

const collection = (withHasPassword = true): SanitizedCollectionConfig => {
  const fields = [
    'name',
    'email',
    'status',
    'suspendedAt',
    'resetPasswordToken',
    'resetPasswordExpiration',
    'hash',
    'salt',
    'sessions',
    ...(withHasPassword ? ['hasPassword'] : []),
  ].map((name) => ({
    name,
    type: FIELD_TYPES[name] ?? 'text',
    hooks: {},
    access: {},
  }))
  const none = { beforeOperation: [], beforeValidate: [], beforeChange: [], afterOperation: [] }
  return {
    ...config(),
    access: {},
    endpoints: [],
    fields,
    flattenedFields: fields,
    hooks: { ...none, afterChange: [], afterRead: [], beforeRead: [] },
    lockDocuments: false,
    upload: false,
    versions: undefined,
  } as unknown as SanitizedCollectionConfig
}

const preparedRequest = (
  payload: ReturnType<typeof ledger>['payload'],
  sid: string,
  withHasPassword = true,
) => {
  const users = collection(withHasPassword)
  Object.assign(payload.collections, { users: { config: users } })
  Object.assign(payload.config, { auth: { passwordHashIterations: 1000 } })
  const req = request(payload, sid)
  Object.assign(req, { payloadDataLoader: undefined, query: {} })
  return { req, users }
}

const saveUser = (
  payload: ReturnType<typeof ledger>['payload'],
  data: Record<string, unknown>,
  sid = 'a',
  afterChange: (() => void)[] = [],
  context: Record<string, unknown> = {},
) => {
  const { req, users } = preparedRequest(payload, sid)
  users.hooks.afterChange = afterChange
  Object.assign(req.context, context)
  return updateByIDOperation({
    collection: { config: users } as never,
    data: data as never,
    depth: 0,
    disableTransaction: true,
    id: ID,
    overrideAccess: true,
    req,
  })
}

const twoSessions = () => {
  const made = ledger()
  const now = Date.now()
  made.seed('a', new Date(now - HOUR), new Date(now + HOUR))
  made.seed('b', new Date(now - HOUR), new Date(now + HOUR))
  return made
}

describe('saving a user', () => {
  it('that overlaps a password change leaves the new password standing', async () => {
    const { payload, row, changePasswordMidway } = twoSessions()
    changePasswordMidway()
    await saveUser(payload, { name: 'Bob' })
    expect(row).toMatchObject({ ...NEW, name: 'Bob' })
  })

  it('that overlaps a suspension leaves the account suspended', async () => {
    const { payload, row, suspendMidway } = twoSessions()
    suspendMidway()
    await saveUser(payload, { name: 'Bob' })
    expect(row).toMatchObject({ name: 'Bob', status: 'suspended', suspendedAt: 'now' })
  })

  it('that overlaps a reset request leaves the new link working', async () => {
    const { payload, row, issueResetLinkMidway } = twoSessions()
    issueResetLinkMidway()
    await saveUser(payload, { name: 'Bob' })
    expect(row).toMatchObject({ name: 'Bob', resetPasswordToken: 'a-new-link' })
  })

  it.each([
    { password: 'a-long-enough-new-password' },
    { email: 'bob@new.portofoliu.app' },
    { status: 'suspended' },
  ])('that changes the way in ends a reset link issued meanwhile', async (change) => {
    const { payload, row, issueResetLinkMidway } = twoSessions()
    issueResetLinkMidway()
    await saveUser(payload, change)
    expect(row['resetPasswordToken']).toBeNull()
  })

  it('with a new password changes nothing when the sessions cannot be ended', async () => {
    const { payload, row, failSessionWrites } = twoSessions()
    const before = { ...row }
    failSessionWrites()
    await expect(saveUser(payload, { password: 'a-long-enough-new-password' })).rejects.toThrow()
    expect(row).toEqual(before)
  })

  it('with a new password runs the hooks after the save even when the second sign-out fails', async () => {
    const { payload, row, failSecondSessionWrite } = twoSessions()
    const before = row['hash']
    const ran: string[] = []
    failSecondSessionWrite()
    await expect(
      saveUser(payload, { password: 'a-long-enough-new-password' }, 'a', [() => ran.push('hook')]),
    ).rejects.toThrow('D1 is unavailable')
    expect(row['hash']).not.toBe(before)
    expect(ran).toEqual(['hook'])
  })

  it('with a password that is not text changes no password and ends nothing', async () => {
    const { payload, row, sessions, issueResetLinkMidway } = twoSessions()
    const before = row['hash']
    issueResetLinkMidway()
    await saveUser(payload, { password: 123_456_789_012_345 })
    expect(row).toMatchObject({ hash: before, resetPasswordToken: 'a-new-link' })
    expect(sessions().map((s) => s.id)).toEqual(['a', 'b'])
  })

  it('that overlaps a sign-out everywhere brings no session back', async () => {
    const { payload, sessions, endSessionsMidway } = twoSessions()
    endSessionsMidway()
    await saveUser(payload, { name: 'Bob' })
    expect(sessions()).toEqual([])
  })

  it('leaves every session alone when the password does not change', async () => {
    const { payload, sessions } = twoSessions()
    await saveUser(payload, { name: 'Bob' })
    expect(sessions().map((s) => s.id)).toEqual(['a', 'b'])
  })

  it('with a new password ends every session, the one that asked for it included', async () => {
    const { payload, row, sessions } = twoSessions()
    const before = row['hash']
    await saveUser(payload, { password: 'a-long-enough-new-password' }, 'a')
    expect(row['hash']).not.toBe(before)
    expect(sessions()).toEqual([])
  })
})

describe('changing a password after checking the current one', () => {
  const NEWER = 'a-long-enough-new-password'

  it('saves while the hash it checked is still the stored one', async () => {
    const { payload, row } = twoSessions()
    await saveUser(payload, { password: NEWER }, 'a', [], { [CHECKED_HASH]: 'old-hash' })
    expect(row['hash']).not.toBe('old-hash')
  })

  it('refuses, and keeps the newer password, when a reset finished after the check', async () => {
    const { payload, row, changePasswordMidway } = twoSessions()
    changePasswordMidway()
    await expect(
      saveUser(payload, { password: NEWER }, 'a', [], { [CHECKED_HASH]: 'old-hash' }),
    ).rejects.toMatchObject({ status: 409 })
    expect(row).toMatchObject(NEW)
  })
})

const LINK = 'the-link-in-the-mail'

const withResetLink = () => {
  const made = twoSessions()
  Object.assign(made.row, {
    name: 'Bob',
    resetPasswordToken: LINK,
    resetPasswordExpiration: new Date(Date.now() + HOUR).toISOString(),
  })
  return made
}

const resetFromLink = (
  payload: ReturnType<typeof ledger>['payload'],
  afterOperation: (() => void)[] = [],
  withHasPassword = true,
) => {
  const { req, users } = preparedRequest(payload, '', withHasPassword)
  users.hooks.afterOperation = afterOperation
  return resetPasswordOperation({
    collection: { config: users } as never,
    data: { password: 'a-long-enough-new-password', token: LINK },
    depth: 0,
    overrideAccess: true,
    req: Object.assign(req, { user: null }),
  })
}

describe('a password reset', () => {
  it('sets the password, spends the link and leaves only its own session', async () => {
    const { payload, row, sessions } = withResetLink()
    await resetFromLink(payload)
    expect(row['hash']).not.toBe('old-hash')
    expect(row).toMatchObject({ resetPasswordToken: null, resetPasswordExpiration: null })
    expect(sessions().map((s) => s.id)).toEqual([expect.not.stringMatching(/^[ab]$/)])
  })

  it('keeps a change to the account that finished while it ran', async () => {
    const { payload, row, changeMidway } = withResetLink()
    changeMidway({ name: 'Robert' })
    await resetFromLink(payload)
    expect(row['name']).toBe('Robert')
  })

  it('tries the sign-out after the write again once, so no older session outlives it', async () => {
    const { payload, seed, sessions, landMidway, failSecondSessionWrite } = withResetLink()
    landMidway(() => seed('signed-in-meanwhile', new Date(), new Date(Date.now() + HOUR)))
    failSecondSessionWrite()
    await resetFromLink(payload)
    expect(sessions().map((s) => s.id)).toEqual([
      expect.not.stringMatching(/^(a|b|signed-in-meanwhile)$/),
    ])
  })

  it('answers that the password was saved, and still tells the member, when it cannot sign in', async () => {
    const { payload, row, failSessionWritesNumbered } = withResetLink()
    const ran: string[] = []
    failSessionWritesNumbered(2, 3)
    await expect(resetFromLink(payload, [() => ran.push('notice')])).rejects.toMatchObject({
      status: 500,
      data: { code: PASSWORD_SAVED_CODE },
    })
    expect(row['hash']).not.toBe('old-hash')
    expect(ran).toEqual(['notice'])
  })

  it('submitted twice, leaves the session the first one started', async () => {
    const { payload, row, seed, sessions, landMidway } = withResetLink()
    landMidway(() => {
      Object.assign(row, { ...NEW, resetPasswordToken: null, resetPasswordExpiration: null })
      seed('first', new Date(), new Date(Date.now() + HOUR))
    })
    await expect(resetFromLink(payload)).rejects.toMatchObject({ status: 403 })
    expect(sessions().map((s) => s.id)).toContain('first')
  })

  it('is refused, and changes nothing, once a suspension has ended the link meanwhile', async () => {
    const { payload, row, sessions, changeMidway } = withResetLink()
    const suspension = {
      status: 'suspended',
      suspendedAt: 'now',
      resetPasswordToken: null,
      resetPasswordExpiration: null,
    }
    changeMidway(suspension)
    await expect(resetFromLink(payload)).rejects.toMatchObject({ status: 403 })
    expect(row).toMatchObject({ ...suspension, hash: 'old-hash' })
    expect(sessions()).toEqual([])
  })

  it('marks a passwordless account as having a password in the same write', async () => {
    const { payload, row } = withResetLink()
    row['hasPassword'] = false
    const writes: Record<string, unknown>[] = []
    const originalUpdateOne = payload.db.updateOne
    payload.db.updateOne = (args) => {
      writes.push(args.data)
      return originalUpdateOne(args)
    }

    const result = await resetFromLink(payload)

    expect(writes).toHaveLength(1)
    expect(writes[0]).toMatchObject({
      hash: expect.any(String),
      salt: expect.any(String),
      hasPassword: true,
      resetPasswordToken: null,
      resetPasswordExpiration: null,
    })
    expect(row['hasPassword']).toBe(true)
    expect((result.user as Record<string, unknown>)['hasPassword']).toBe(true)
  })

  it('keeps hasPassword true when the password is saved but session creation fails', async () => {
    const { payload, row, failSessionWritesNumbered } = withResetLink()
    row['hasPassword'] = false
    failSessionWritesNumbered(2, 3)
    await expect(resetFromLink(payload)).rejects.toMatchObject({
      status: 500,
      data: { code: PASSWORD_SAVED_CODE },
    })
    expect(row['hasPassword']).toBe(true)
  })

  it('leaves hasPassword untouched when the reset link was spent before the write', async () => {
    const { payload, row, changeMidway } = withResetLink()
    row['hasPassword'] = false
    changeMidway({ resetPasswordToken: null, resetPasswordExpiration: null })
    await expect(resetFromLink(payload)).rejects.toMatchObject({ status: 403 })
    expect(row['hasPassword']).toBe(false)
  })

  it('leaves out hasPassword on an auth collection that does not define that field', async () => {
    const { payload, row } = withResetLink()
    await resetFromLink(payload, [], false)
    expect('hasPassword' in row).toBe(false)
  })
})

describe('a session or key that cannot be looked up', () => {
  let token = ''
  beforeAll(async () => {
    const signed = await jwtSign({
      fieldsToSign: { id: ID, collection: 'users', sid: 'a' },
      secret: SECRET,
      tokenExpiration: 3600,
    })
    token = signed.token
  })

  const ask = (read: () => Promise<unknown>, credentials: string) =>
    executeAuthStrategies({
      headers: new Headers({ Authorization: credentials, DisableAutologin: 'true' }),
      payload: {
        authStrategies: [
          { name: 'personal-api-key', authenticate: personalApiKey.authenticate },
          { name: 'users-api-key', authenticate: APIKeyAuthentication(config()) },
          { name: 'local-jwt', authenticate: JWTAuthentication },
        ],
        collections: { users: { config: config() } },
        config: {
          admin: {},
          auth: { jwtOrder: ['JWT', 'Bearer', 'cookie'] },
          csrf: [],
          loggingLevels: {},
        },
        find: read,
        findByID: read,
        logger: { error: () => undefined },
        secret: SECRET,
      } as unknown as Payload,
    })

  const down = () => Promise.reject(new Error('D1_ERROR: no such table'))

  it('answers 503 rather than signed out', async () => {
    await expect(ask(down, `JWT ${token}`)).rejects.toMatchObject({ status: 503 })
    await expect(ask(down, 'users API-Key the-agent-key')).rejects.toMatchObject({ status: 503 })
    await expect(ask(down, `Bearer pat_${'a'.repeat(43)}`)).rejects.toMatchObject({ status: 503 })
  })

  it('is signed out when the read works and finds nobody, or the token is not ours', async () => {
    expect((await ask(() => Promise.resolve(null), `JWT ${token}`)).user).toBeNull()
    expect((await ask(down, `JWT ${token.slice(0, -4)}AAAA`)).user).toBeNull()
  })
})
