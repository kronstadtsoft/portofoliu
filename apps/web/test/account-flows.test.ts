import { PASSWORD_SAVED_CODE, sealConsentRequest } from '@portfolio/shared'
import { RouterContextProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { cmsReader } from '../app/lib/cms-read.server'
import { cloudflareContext } from '../app/lib/context'
import { deleteAccount, mintApiKey } from '../app/lib/settings-write.server'
import { TURNSTILE_PENDING_MESSAGE } from '../app/lib/turnstile.server'
import { loader as resetPage, action as resetPassword } from '../app/routes/reset-password'
import { action as signup } from '../app/routes/signup'
import { action as completeSignup } from '../app/routes/verify.complete'

const ORIGIN = 'https://portofoliu.app'

const EMAIL = 'member@example.invalid'

const REQUEST_SECRET = 'a-consent-request-secret-of-some-length'

const WRONG_CURRENT = { code: 'INVALID_CURRENT_PASSWORD', errors: [{ message: 'Invalid' }] }

type Answer = (path: string, init: RequestInit) => Response

function harness(answer: Answer) {
  const fetch = vi.fn((url: string, init: RequestInit) =>
    Promise.resolve(answer(new URL(url).pathname, init)),
  )
  const limit = vi.fn(() => Promise.resolve({ success: true }))
  const env = {
    CMS: { fetch },
    MCP_CONSENT_REQUEST_SECRET: REQUEST_SECRET,
    RECOVERY_LIMITER: { limit },
    SIGNUP_ALL_LIMITER: { limit },
    SIGNUP_LIMITER: { limit },
    TURNSTILE_SECRET: 'secret',
    TURNSTILE_SITE_KEY: 'site-key',
  } as unknown as Env
  const context = new RouterContextProvider()
  context.set(cloudflareContext, { env, ctx: {} as ExecutionContext })
  return { context, env, fetch, limit }
}

const posted = (path: string, fields: Record<string, string>): Request =>
  new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { Origin: ORIGIN, 'CF-Connecting-IP': '192.0.2.1', Cookie: '__Host-signup-token=t' },
    body: new URLSearchParams(fields),
  })

const sentBody = (fetch: ReturnType<typeof harness>['fetch'], path: string): unknown => {
  const call = fetch.mock.calls.find(([url]) => new URL(url).pathname === path)
  return call === undefined ? undefined : JSON.parse(String(call[1].body))
}

const passedTurnstile = () =>
  vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(
      Response.json({ success: true, action: 'signup', hostname: 'portofoliu.app' }),
    )

describe('signing up', () => {
  it('answers a press made before the human check finished without spending an attempt', async () => {
    const { context, fetch, limit } = harness(() => Response.json({}))
    const response = await signup({
      context,
      params: {},
      request: posted('/signup', { email: EMAIL }),
    } as never)
    expect(response).toMatchObject({ data: { error: TURNSTILE_PENDING_MESSAGE } })
    expect(limit).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('shows the address it sent to, and carries an assistant waiting to connect', async () => {
    const verify = passedTurnstile()
    const { context, fetch } = harness(() => Response.json({ ok: true }))
    const next = '/connect?ask=abc.def-123'
    const result = await signup({
      context,
      params: {},
      request: posted('/signup', {
        email: EMAIL,
        next,
        'cf-turnstile-response': 'token',
      }),
    } as never)
    verify.mockRestore()
    expect(result).toEqual({ outcome: 'sent', email: EMAIL, again: false })
    expect(sentBody(fetch, '/api/users/register')).toEqual({ email: EMAIL, next })
  })

  it('drops any destination but an assistant connection', async () => {
    const verify = passedTurnstile()
    const { context, fetch } = harness(() => Response.json({ ok: true }))
    await signup({
      context,
      params: {},
      request: posted('/signup', {
        email: EMAIL,
        next: 'https://elsewhere.example/connect?ask=abc',
        'cf-turnstile-response': 'token',
      }),
    } as never)
    verify.mockRestore()
    expect(sentBody(fetch, '/api/users/register')).toEqual({ email: EMAIL })
  })
})

describe('finishing sign-up', () => {
  const complete = async (next: string | null): Promise<string | null> => {
    const { context } = harness((path) =>
      path === '/api/users/login'
        ? Response.json({
            token: 'jwt',
            exp: 0,
            user: { id: 7, email: EMAIL, role: 'member', status: 'active' },
          })
        : Response.json({ email: EMAIL }),
    )
    const query = next === null ? '' : `?next=${encodeURIComponent(next)}`
    const password = 'a quiet ledger by the harbour'
    try {
      await completeSignup({
        context,
        params: {},
        request: posted(`/verify/complete${query}`, { password, confirmation: password }),
      } as never)
    } catch (thrown) {
      return (thrown as Response).headers.get('Location')
    }
    return null
  }

  it('lands a new member on the dashboard', async () => {
    expect(await complete(null)).toBe('/')
  })

  it('returns to the assistant that is still waiting to connect', async () => {
    const ask = await sealConsentRequest(
      {
        clientId: 'client-1',
        clientName: 'Claude',
        redirectHost: 'https://client.example',
        scope: 'read',
        txn: 'txn-abc',
      },
      REQUEST_SECRET,
      new Date(),
    )
    const next = `/connect?ask=${ask}`
    expect(await complete(next)).toBe(next)
  })

  it('explains how to start again once the request has expired', async () => {
    expect(await complete('/connect?ask=long.gone')).toBe('/assistant?ask=expired')
  })
})

describe('acts that take the current password', () => {
  const reader = (answer: Answer) => {
    const { env, fetch } = harness(answer)
    const request = new Request(`${ORIGIN}/settings`, {
      headers: { Cookie: '__Host-payload-token=session' },
    })
    return { cms: cmsReader(env, request), fetch }
  }

  const form = (fields: Record<string, string>): FormData => {
    const data = new FormData()
    for (const [key, value] of Object.entries(fields)) {
      data.set(key, value)
    }
    return data
  }

  it('refuses to create a key without the password, before asking the CMS', async () => {
    const { cms, fetch } = reader(() => Response.json({}))
    const minted = await mintApiKey(cms, form({ label: 'Laptop', scope: 'read' }))
    expect(minted).toMatchObject({
      ok: false,
      failure: { fields: { currentPassword: expect.any(String) } },
    })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('asks a member without a password for a new sign-in instead', async () => {
    const said = 'Sign in again with Apple or Google before creating a key.'
    const { cms, fetch } = reader(() =>
      Response.json({ errors: [{ message: said }], code: 'reauth-required' }, { status: 400 }),
    )
    const minted = await mintApiKey(cms, form({ label: 'Laptop', scope: 'read' }), false)

    expect(fetch).toHaveBeenCalledOnce()
    expect(minted).toMatchObject({ ok: false, failure: { message: said } })
  })

  it('puts a wrong password for a new key on the password field', async () => {
    const { cms } = reader(() => Response.json(WRONG_CURRENT, { status: 400 }))
    const minted = await mintApiKey(
      cms,
      form({ label: 'Laptop', scope: 'read', currentPassword: 'not it' }),
    )
    expect(minted).toEqual({
      ok: false,
      failure: {
        message: null,
        fields: { currentPassword: 'That is not the password you have now.' },
      },
    })
  })

  it('deletes the membership through the endpoint that checks the password', async () => {
    const { cms, fetch } = reader(() => Response.json({ ok: true }))
    const user = { id: 7, email: EMAIL, role: 'member', status: 'active' } as never
    const removed = await deleteAccount(
      cms,
      user,
      form({ confirmEmail: EMAIL, currentPassword: 'the one in use' }),
    )
    expect(removed.ok).toBe(true)
    expect(sentBody(fetch, '/api/users/delete-membership')).toEqual({
      currentPassword: 'the one in use',
    })
  })

  it('keeps the membership when the password is wrong', async () => {
    const { cms } = reader(() => Response.json(WRONG_CURRENT, { status: 400 }))
    const user = { id: 7, email: EMAIL, role: 'member', status: 'active' } as never
    const removed = await deleteAccount(
      cms,
      user,
      form({ confirmEmail: EMAIL, currentPassword: 'not it' }),
    )
    expect(removed.failure.fields).toEqual({
      currentPassword: 'That is not the password you have now.',
    })
  })
})

describe('finishing a reset', () => {
  const reset = async (access: unknown, answer?: () => Response) => {
    const { context } = harness(
      answer ??
        (() =>
          Response.json({
            access,
            exp: 0,
            token: 'jwt',
            user: { id: 7, email: EMAIL, role: 'member', status: 'active' },
          })),
    )
    const request = new Request(`${ORIGIN}/reset-password`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'CF-Connecting-IP': '192.0.2.1', Cookie: '__Host-reset-token=t' },
      body: new URLSearchParams({
        username: EMAIL,
        password: 'a quiet ledger by the harbour',
        confirmation: 'a quiet ledger by the harbour',
      }),
    })
    const thrown = await resetPassword({ context, params: {}, request } as never).catch(
      (error: unknown) => error,
    )
    return (thrown as Response).headers.get('Location')
  }

  it('says every connection ended only when the CMS ended them', async () => {
    expect(await reset('ended')).toBe('/settings?saved=password-disconnected')
    expect(await reset('keys-only')).toBe('/settings?saved=password-partial')
  })

  it('says the password changed when the CMS saved it but could not sign the member in', async () => {
    const savedOnly = () =>
      Response.json(
        { errors: [{ message: 'saved', data: { code: PASSWORD_SAVED_CODE } }] },
        { status: 500 },
      )
    expect(await reset(undefined, savedOnly)).toBe('/reset-password?saved=password')
  })

  it('then shows the page that says to sign in with the new password', async () => {
    const { context } = harness(() => Response.json({}))
    const request = new Request(`${ORIGIN}/reset-password?saved=password`)
    expect(await resetPage({ context, params: {}, request } as never)).toMatchObject({
      savedOnly: true,
    })
  })
})
