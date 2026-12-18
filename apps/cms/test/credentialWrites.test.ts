import {
  executeAuthStrategies,
  JWTAuthentication,
  jwtSign,
  type Payload,
  type SanitizedCollectionConfig,
  updateByIDOperation,
} from 'payload'
import { beforeAll, describe, expect, it } from 'vitest'
// Payload does not export this strategy, and the patch changes it.
import { APIKeyAuthentication } from '../node_modules/payload/dist/auth/strategies/apiKey.js'
import { personalApiKey } from '../src/auth/personalApiKey'
import { config, HOUR, ID, ledger, NEW, request, SECRET } from './fakes/sessionLedger'

// Payload writes the whole user row back on every save and treats a failed read as "nobody is
// signed in". The patch changes both; an upgrade that drops it fails here.

const collection = (): SanitizedCollectionConfig => {
  const fields = [
    'name',
    'email',
    'status',
    'suspendedAt',
    'resetPasswordToken',
    'hash',
    'salt',
    'sessions',
  ].map((name) => ({
    name,
    type: name === 'sessions' ? 'json' : 'text',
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

const saveUser = (
  payload: ReturnType<typeof ledger>['payload'],
  data: Record<string, unknown>,
  sid = 'a',
  afterChange: (() => void)[] = [],
) => {
  const users = collection()
  users.hooks.afterChange = afterChange
  Object.assign(payload.collections, { users: { config: users } })
  Object.assign(payload.config, { auth: { passwordHashIterations: 1000 } })
  const req = Object.assign(request(payload, sid), { payloadDataLoader: undefined, query: {} })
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
