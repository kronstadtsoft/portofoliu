import { FRONT_DOOR_HEADER, MIN_PASSWORD_LENGTH, SHORT_PASSWORD_MESSAGE } from '@portfolio/shared'
import {
  AuthenticationError,
  type CollectionBeforeChangeHook,
  type CollectionBeforeOperationHook,
  type CollectionBeforeValidateHook,
  LockedAuth,
  type PayloadRequest,
} from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  changePassword,
  INVALID_CURRENT_PASSWORD_CODE,
  INVALID_CURRENT_PASSWORD_MESSAGE,
} from '../src/auth/changePassword'
import {
  EMAIL_CHANGE_MESSAGE,
  GENERIC_LOGIN_ERROR,
  maskLockedLoginError,
  PASSWORD_PATCH_MESSAGE,
  refuseMemberCredentialWrites,
  refuseUnverifiedReset,
  requireFrontDoorForRecovery,
  UNVERIFIED_RESET_MESSAGE,
} from '../src/auth/credentialGuards'
import { CHANGING_PASSWORD, RESETTING_PASSWORD } from '../src/auth/passwordContext'
import { Users } from '../src/collections/Users'

const FRONT_DOOR = 'the-front-door-secret-for-these-tests'

const STRONG = 'a-long-enough-new-password'

const member = { id: 2, email: 'bob@e2e.invalid', role: 'member', status: 'active' }

const ownerUser = { id: 1, email: 'owner@e2e.invalid', role: 'owner', status: 'active' }

beforeEach(() => {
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
) =>
  Promise.resolve().then(() =>
    refuseMemberCredentialWrites({
      data,
      operation: 'update',
      originalDoc: { ...member },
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

  it('is served when the front-door secret comes with it', async () => {
    const headers = new Headers({ [FRONT_DOOR_HEADER]: FRONT_DOOR })

    await expect(recovery('forgotPassword', 'REST', headers)).resolves.toBeDefined()
  })

  it('leaves the Local API and every other operation alone', async () => {
    await expect(recovery('forgotPassword', 'local', new Headers())).resolves.toBeDefined()
    await expect(recovery('update', 'REST', new Headers())).resolves.toBeDefined()
    await expect(recovery('login', 'REST', new Headers())).resolves.toBeDefined()
  })
})

interface Staged {
  readonly logins: unknown[]
  readonly updates: Record<string, unknown>[]
  readonly run: () => Promise<Response>
}

const staged = (
  body: unknown,
  user: unknown = { ...member, collection: 'users' },
  loginFails?: Error,
): Staged => {
  const logins: unknown[] = []
  const updates: Record<string, unknown>[] = []
  const text = JSON.stringify(body)
  const req = {
    body: text,
    context: {},
    headers: new Headers({ 'Content-Type': 'application/json' }),
    method: 'POST',
    payload: {
      login: (args: unknown) => {
        logins.push(args)
        return loginFails === undefined
          ? Promise.resolve({ token: 't' })
          : Promise.reject(loginFails)
      },
      update: (args: Record<string, unknown>) => {
        updates.push(args)
        return Promise.resolve(args['data'])
      },
    },
    text: () => Promise.resolve(text),
    user,
  } as unknown as PayloadRequest

  return { logins, run: () => changePassword.handler(req) as Promise<Response>, updates }
}

const asked = { currentPassword: 'the-current-password', newPassword: STRONG }

describe('POST /api/users/change-password', () => {
  it('is registered on the users collection', () => {
    expect(Users.endpoints).toContain(changePassword)
    expect(changePassword.path).toBe('/change-password')
    expect(changePassword.method).toBe('post')
  })

  it('refuses a caller with no session', async () => {
    const { run, updates } = staged(asked, null)

    expect((await run()).status).toBe(401)
    expect(updates).toHaveLength(0)
  })

  it('refuses a personal API key, a suspended account and the agent', async () => {
    const keyed = { ...member, collection: 'users', _strategy: 'personal-api-key' }
    const suspended = { ...member, collection: 'users', status: 'suspended' }
    const agent = { ...member, collection: 'users', role: 'agent' }

    for (const user of [keyed, suspended, agent]) {
      const { run, updates } = staged(asked, user)
      expect((await run()).status).toBe(403)
      expect(updates).toHaveLength(0)
    }
  })

  it('refuses a new password shorter than the minimum, before it checks the current one', async () => {
    const { logins, run } = staged({ ...asked, newPassword: 'x'.repeat(MIN_PASSWORD_LENGTH - 1) })

    const response = await run()

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ errors: [{ message: SHORT_PASSWORD_MESSAGE }] })
    expect(logins).toHaveLength(0)
  })

  it('refuses a body without both passwords', async () => {
    expect((await staged({ newPassword: STRONG }).run()).status).toBe(400)
  })

  it('answers a wrong current password with the code apps/web reads', async () => {
    const { run, updates } = staged(asked, undefined, new AuthenticationError((key: string) => key))

    const response = await run()

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      errors: [{ message: INVALID_CURRENT_PASSWORD_MESSAGE }],
      code: INVALID_CURRENT_PASSWORD_CODE,
    })
    expect(updates).toHaveLength(0)
  })

  it('refuses while the account is locked out by wrong passwords', async () => {
    const { run, updates } = staged(asked, undefined, new LockedAuth((key: string) => key))

    expect((await run()).status).toBe(403)
    expect(updates).toHaveLength(0)
  })

  it('checks the current password against the signed-in account, not one the body names', async () => {
    const { logins, run } = staged({ ...asked, email: 'carol@e2e.invalid' })

    await run()

    expect(logins).toEqual([
      expect.objectContaining({
        collection: 'users',
        data: { email: member.email, password: asked.currentPassword },
      }),
    ])
  })

  it('sets the new password through the flow the PATCH guard recognises', async () => {
    const { run, updates } = staged(asked)

    const response = await run()

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(updates).toEqual([
      expect.objectContaining({
        collection: 'users',
        context: { [CHANGING_PASSWORD]: true },
        data: { password: STRONG },
        id: member.id,
        overrideAccess: true,
      }),
    ])
  })
})

describe('masking locked login errors on the CMS origin', () => {
  const afterErrorArgs = (error: Error, url: string) =>
    ({
      collection: Users,
      context: {},
      error,
      req: { url } as PayloadRequest,
    }) as Parameters<typeof maskLockedLoginError>[0]

  it('is wired onto Users.hooks.afterError', () => {
    expect(Users.hooks?.afterError).toContain(maskLockedLoginError)
  })

  it('turns LockedAuth on /api/users/login into the same generic 401 as wrong credentials', () => {
    const result = maskLockedLoginError(
      afterErrorArgs(
        new LockedAuth((key: string) => key),
        'https://cms.portofoliu.app/api/users/login',
      ),
    )

    expect(result).toEqual({
      response: { errors: [{ message: GENERIC_LOGIN_ERROR }] },
      status: 401,
    })
  })

  it('leaves non-login paths and non-lock errors alone', () => {
    expect(
      maskLockedLoginError(
        afterErrorArgs(
          new LockedAuth((key: string) => key),
          'https://cms.portofoliu.app/api/users/unlock',
        ),
      ),
    ).toBeUndefined()
    expect(
      maskLockedLoginError(
        afterErrorArgs(new Error('boom'), 'https://cms.portofoliu.app/api/users/login'),
      ),
    ).toBeUndefined()
  })
})
