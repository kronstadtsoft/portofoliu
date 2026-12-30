import { EMAIL_UNCONFIRMED_CODE, FRONT_DOOR_HEADER } from '@portfolio/shared'
import {
  AuthenticationError,
  type CollectionBeforeChangeHook,
  type CollectionBeforeOperationHook,
  type CollectionBeforeValidateHook,
  LockedAuth,
  UnverifiedEmail,
} from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EMAIL_CHANGE_MESSAGE,
  OWNER_PASSWORD_PATCH_MESSAGE,
  PASSWORD_PATCH_MESSAGE,
  refuseMemberCredentialWrites,
  refusePublicMemberLogin,
  refuseUnverifiedReset,
  requireFrontDoorForRecovery,
  UNVERIFIED_RESET_MESSAGE,
} from '../src/auth/credentialGuards'
import { PASSWORD_HASH_ITERATIONS } from '../src/auth/passwordCheck'
import { CHANGING_PASSWORD, RESETTING_PASSWORD } from '../src/auth/passwordContext'
import { nameUnconfirmedLogin } from '../src/auth/unconfirmed'
import { Users } from '../src/collections/Users'
import { derived } from './fakes/pbkdf2'

vi.mock('node:crypto', async (original) =>
  (await import('./fakes/pbkdf2')).countingPbkdf2(original),
)

const FRONT_DOOR = 'the-front-door-secret-for-these-tests'

const STRONG = 'a-long-enough-new-password'

const member = { id: 2, email: 'bob@e2e.invalid', role: 'member', status: 'active' }

const ownerUser = { id: 1, email: 'owner@e2e.invalid', role: 'owner', status: 'active' }

beforeEach(() => {
  derived.mockClear()
  vi.stubEnv('SIGNUP_SECRET', FRONT_DOOR)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

type ChangeArgs = Parameters<CollectionBeforeChangeHook>[0]

const patch = (
  data: Record<string, unknown>,
  user: unknown = member,
  context: Record<string, unknown> = {},
  original: Record<string, unknown> = member,
) =>
  Promise.resolve().then(() =>
    refuseMemberCredentialWrites({
      data,
      operation: 'update',
      originalDoc: { ...original },
      req: { context, user },
    } as unknown as ChangeArgs),
  )

describe('what a member may change about their own login', () => {
  it('cannot move the email address recovery mail goes to', async () => {
    await expect(patch({ email: 'mallory@e2e.invalid' })).rejects.toMatchObject({
      message: EMAIL_CHANGE_MESSAGE,
      status: 403,
    })
  })

  it('may resend the same address in another case, which changes nothing', async () => {
    await expect(patch({ email: 'BOB@e2e.invalid', name: 'Bob' })).resolves.toMatchObject({
      name: 'Bob',
    })
  })

  it('cannot set a password with a plain PATCH that never asked for the current one', async () => {
    await expect(patch({ password: STRONG })).rejects.toMatchObject({
      message: PASSWORD_PATCH_MESSAGE,
      status: 403,
    })
  })

  it('may set it through the change-password endpoint or the reset link', async () => {
    await expect(
      patch({ password: STRONG }, member, { [CHANGING_PASSWORD]: true }),
    ).resolves.toBeDefined()
    await expect(
      patch({ password: STRONG }, member, { [RESETTING_PASSWORD]: true }),
    ).resolves.toBeDefined()
  })

  it('leaves the owner free to correct an address or set a password', async () => {
    await expect(
      patch({ email: 'new@e2e.invalid', password: STRONG }, ownerUser),
    ).resolves.toBeDefined()
  })

  it('sends the owner to Settings for their own password, as a session alone is not enough', async () => {
    await expect(patch({ password: STRONG }, ownerUser, {}, ownerUser)).rejects.toMatchObject({
      message: OWNER_PASSWORD_PATCH_MESSAGE,
      status: 403,
    })
    await expect(
      patch({ name: 'Owner', email: 'owner@e2e.invalid' }, ownerUser, {}, ownerUser),
    ).resolves.toBeDefined()
    await expect(
      patch({ password: STRONG }, ownerUser, { [CHANGING_PASSWORD]: true }, ownerUser),
    ).resolves.toBeDefined()
    await expect(
      patch({ password: STRONG }, ownerUser, { [RESETTING_PASSWORD]: true }, ownerUser),
    ).resolves.toBeDefined()
  })

  it('leaves the worker own Local API calls alone', async () => {
    await expect(patch({ email: 'new@e2e.invalid', password: STRONG }, null)).resolves.toBeDefined()
  })

  it('applies to a personal key too, an owner key not being the owner', async () => {
    const ownerKey = { ...ownerUser, _strategy: 'personal-api-key' }

    await expect(patch({ email: 'mallory@e2e.invalid' }, ownerKey)).rejects.toMatchObject({
      status: 403,
    })
  })

  it('runs first, before any hook that reads the password', () => {
    expect(Users.hooks?.beforeChange?.[0]).toBe(refuseMemberCredentialWrites)
  })
})

type ValidateArgs = Parameters<CollectionBeforeValidateHook>[0]

const resetting = (stored: Record<string, unknown>, context = { [RESETTING_PASSWORD]: true }) =>
  Promise.resolve().then(() =>
    refuseUnverifiedReset({
      data: stored,
      operation: 'update',
      req: { context },
    } as unknown as ValidateArgs),
  )

describe('a password reset on an account that never confirmed its address', () => {
  it('is refused, so the reset cannot stand in for the confirmation', async () => {
    await expect(resetting({ ...member, _verified: false })).rejects.toMatchObject({
      message: UNVERIFIED_RESET_MESSAGE,
      status: 403,
    })
  })

  it('goes through on a confirmed account', async () => {
    await expect(resetting({ ...member, _verified: true })).resolves.toBeDefined()
  })

  it('does not touch an ordinary update of an unconfirmed row', async () => {
    await expect(resetting({ ...member, _verified: false }, {} as never)).resolves.toBeDefined()
  })

  it('is wired ahead of the session eviction', () => {
    expect(Users.hooks?.beforeValidate).toContain(refuseUnverifiedReset)
  })
})

type OperationArgs = Parameters<CollectionBeforeOperationHook>[0]

const recovery = (operation: string, payloadAPI: string, headers: Headers) =>
  Promise.resolve().then(() =>
    requireFrontDoorForRecovery({
      args: { data: {} },
      collection: Users,
      context: {},
      operation,
      req: { headers, payloadAPI },
    } as unknown as OperationArgs),
  )

describe('account recovery over HTTP', () => {
  it('is refused to anyone but apps/web', async () => {
    await expect(recovery('forgotPassword', 'REST', new Headers())).rejects.toMatchObject({
      status: 403,
    })
    await expect(recovery('resetPassword', 'REST', new Headers())).rejects.toMatchObject({
      status: 403,
    })
  })

  it('serves a reset when the front-door secret comes with it', async () => {
    const headers = new Headers({ [FRONT_DOOR_HEADER]: FRONT_DOOR })

    await expect(recovery('resetPassword', 'REST', headers)).resolves.toBeDefined()
  })

  it('never serves Payload forgot-password over HTTP, which apps/web no longer uses', async () => {
    const headers = new Headers({ [FRONT_DOOR_HEADER]: FRONT_DOOR })

    await expect(recovery('forgotPassword', 'REST', headers)).rejects.toMatchObject({
      status: 403,
    })
  })

  it('leaves the Local API and every other operation alone', async () => {
    await expect(recovery('forgotPassword', 'local', new Headers())).resolves.toBeDefined()
    await expect(recovery('update', 'REST', new Headers())).resolves.toBeDefined()
    await expect(recovery('login', 'REST', new Headers())).resolves.toBeDefined()
  })
})

type LoginArgs = Parameters<CollectionBeforeOperationHook>[0]

// Answers that this owner has no second step.
const noTwoStep = {
  prepare: () => ({ bind: () => ({}) }),
  batch: () => Promise.resolve([{ meta: { changes: 0 }, results: [] }]),
}

const publicLogin = (
  data: Record<string, unknown>,
  stored: unknown,
  headers = new Headers(),
  payloadAPI = 'REST',
) => {
  const lookups: unknown[] = []
  const args = { data }
  const run = Promise.resolve().then(() =>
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
        payloadAPI,
        t: (key: string) => key,
      },
    } as unknown as LoginArgs),
  )
  return { args, lookups, run }
}

describe('signing in on the public CMS origin', () => {
  const asOwner = { ...ownerUser }

  it('is open to the owner, whose admin signs in there', async () => {
    const { args, run } = publicLogin({ email: ' OWNER@e2e.invalid ', password: 'pw' }, asOwner)

    await expect(run).resolves.toBe(args)
  })

  it('answers a member, an unknown address and a suspended owner as a wrong password', async () => {
    const suspended = { ...ownerUser, status: 'suspended' }
    for (const stored of [member, null, suspended]) {
      const { run } = publicLogin({ email: 'someone@e2e.invalid', password: 'pw' }, stored)
      await expect(run).rejects.toBeInstanceOf(AuthenticationError)
    }
  })

  it('spends one password hash before it answers, as a real wrong password does', async () => {
    await publicLogin({ email: 'bob@e2e.invalid', password: 'pw' }, member).run.catch(() => null)

    expect(derived.mock.calls).toEqual([[PASSWORD_HASH_ITERATIONS]])
  })

  it('looks the address up the way Payload does, trimmed and lower-cased', async () => {
    const { lookups, run } = publicLogin({ email: ' Bob@E2E.invalid ', password: 'pw' }, member)
    await run.catch(() => null)

    expect(lookups).toEqual([
      expect.objectContaining({ where: { email: { equals: 'bob@e2e.invalid' } } }),
    ])
  })

  it('spends the same hash on an unknown address through apps/web, and answers it the same', async () => {
    const frontDoor = new Headers({ [FRONT_DOOR_HEADER]: FRONT_DOOR })
    for (const email of ['nobody@e2e.invalid', '']) {
      derived.mockClear()
      const { run } = publicLogin({ email, password: 'pw' }, null, frontDoor)

      await expect(run).rejects.toBeInstanceOf(AuthenticationError)
      expect(derived.mock.calls).toEqual([[PASSWORD_HASH_ITERATIONS]])
    }
  })

  it('lets apps/web sign a known address in, and leaves the Local API and other operations alone', async () => {
    const frontDoor = new Headers({ [FRONT_DOOR_HEADER]: FRONT_DOOR })
    const web = publicLogin({ email: 'bob@e2e.invalid', password: 'pw' }, member, frontDoor)
    const local = publicLogin(
      { email: 'bob@e2e.invalid', password: 'pw' },
      member,
      undefined,
      'local',
    )

    await expect(web.run).resolves.toBe(web.args)
    await expect(local.run).resolves.toBe(local.args)
    expect(local.lookups).toHaveLength(0)
  })

  it('is wired ahead of the login, with no account lock left to trip', () => {
    expect(Users.hooks?.beforeOperation).toContain(refusePublicMemberLogin)
    expect(Users.auth).toMatchObject({ maxLoginAttempts: 0 })
    expect(Users.hooks?.afterError).toEqual([nameUnconfirmedLogin])
  })

  it('names an unconfirmed address, and leaves every other refusal as Payload wrote it', () => {
    const answerTo = (error: Error) =>
      nameUnconfirmedLogin({ error } as unknown as Parameters<typeof nameUnconfirmedLogin>[0])

    expect(answerTo(new UnverifiedEmail({}))).toMatchObject({
      response: { errors: [{ data: { code: EMAIL_UNCONFIRMED_CODE } }] },
    })
    expect(answerTo(new AuthenticationError())).toBeUndefined()
    expect(answerTo(new LockedAuth())).toBeUndefined()
  })
})
