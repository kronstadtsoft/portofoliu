import { sha256Hex } from '@portfolio/shared'
import { RouterContextProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { login } from '../app/lib/cms-auth.server'
import { cmsReader } from '../app/lib/cms-read.server'
import { cloudflareContext } from '../app/lib/context'
import { WRITE_FALLBACK } from '../app/lib/payload-errors'
import { changePassword } from '../app/lib/settings-write.server'
import { action } from '../app/routes/login'

const ORIGIN = 'https://portofoliu.app'
const EMAIL = 'member@example.invalid'
const CURRENT = ' current password '
const NEXT = ' a quiet ledger by the harbour '

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'

function harness(status: number, body: unknown, allowed = true, addressAllowed = true) {
  const fetch = vi.fn((url: string, _init: RequestInit) => {
    if (new URL(url).pathname === '/api/users/me') {
      return Promise.resolve(
        Response.json({
          user: { id: 7, email: EMAIL, role: 'member', status: 'active' },
        }),
      )
    }
    return Promise.resolve(Response.json(body, { status }))
  })
  const limit = vi.fn(() => Promise.resolve({ success: allowed }))
  const addressLimit = vi.fn(() => Promise.resolve({ success: addressAllowed }))
  const env = {
    CMS: { fetch },
    LOGIN_LIMITER: { limit },
    LOGIN_ACCOUNT_LIMITER: { limit: addressLimit },
    SIGNUP_SECRET: 'the-front-door-secret',
    TURNSTILE_SITE_KEY: 'site-key',
    TURNSTILE_SECRET: 'secret',
  } as unknown as Env
  const context = new RouterContextProvider()
  context.set(cloudflareContext, { env, ctx: {} as ExecutionContext })
  return { env, context, fetch, limit, addressLimit }
}

function signIn(
  context: RouterContextProvider,
  email = EMAIL,
  extra: Record<string, string> = {},
  client = '192.0.2.1',
) {
  const request = new Request(`${ORIGIN}/login`, {
    method: 'POST',
    headers: { Origin: ORIGIN, 'CF-Connecting-IP': client },
    body: new URLSearchParams({ email, password: CURRENT, ...extra }),
  })
  return action({ context, request, params: {} } as never)
}

describe('signing in', () => {
  it('answers wrong credentials without a human check while the address is quiet', async () => {
    const { env, context } = harness(401, { errors: [{ message: 'Wrong password' }] })
    expect(await login(env, EMAIL, CURRENT)).toEqual({
      ok: false,
      kind: 'credentials',
      message: 'Wrong email or password.',
    })
    const response = await signIn(context)
    expect(response.init?.status).toBe(401)
    expect(response.data).toEqual({
      error: 'Wrong email or password.',
      wrongCredentials: true,
      challenged: false,
    })
  })

  it('keys the address limit on a keyed hash of the address, however it was typed', async () => {
    const { context, addressLimit } = harness(401, { errors: [{ message: 'Wrong' }] })
    await signIn(context, `  ${EMAIL.toUpperCase()} `)
    await signIn(context, EMAIL)
    const [first, second] = addressLimit.mock.calls.map((call) => (call as unknown[])[0])
    expect(first).toEqual(second)
    expect(JSON.stringify(first)).not.toContain('member')
    expect(JSON.stringify(first)).not.toContain(await sha256Hex(EMAIL))
  })

  it('asks a busy address for the human check instead of refusing it', async () => {
    const { context, fetch } = harness(401, { errors: [{ message: 'Wrong' }] }, true, false)
    const response = await signIn(context)
    expect(response.init?.status).toBe(403)
    expect(response.data).toMatchObject({ challenged: true, wrongCredentials: false })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('signs a busy address in once the human check passes', async () => {
    const { context, fetch } = harness(
      200,
      { token: 'jwt', exp: 0, user: { id: 7, email: EMAIL, role: 'member', status: 'active' } },
      true,
      false,
    )
    const siteverify = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        Response.json({ success: true, action: 'login', hostname: 'portofoliu.app' }),
      )
    try {
      const thrown = await signIn(context, EMAIL, { 'cf-turnstile-response': 'token' }).catch(
        (error: unknown) => error,
      )
      expect(siteverify).toHaveBeenCalledWith(SITEVERIFY, expect.anything())
      expect(thrown).toBeInstanceOf(Response)
      expect((thrown as Response).headers.get('Location')).toBe('/')
      expect(fetch).toHaveBeenCalled()
    } finally {
      siteverify.mockRestore()
    }
  }, 10_000)

  it('keeps the IP-based 429 independent of the submitted email', async () => {
    const { context, fetch, limit } = harness(200, {}, false)
    const response = await signIn(context)
    expect(limit).toHaveBeenCalledWith({ key: 'login:192.0.2.1' })
    expect(fetch).not.toHaveBeenCalled()
    expect(response.init?.status).toBe(429)
    expect(response.data.wrongCredentials).toBe(false)
  })

  it('counts every address of one IPv6 /64 as one client', async () => {
    const { context, limit } = harness(401, { errors: [{ message: 'Wrong' }] })
    await signIn(context, EMAIL, {}, '2001:db8:7:9::1')
    await signIn(context, EMAIL, {}, '2001:db8:7:9:ffff:1:2:3')
    expect(limit.mock.calls).toEqual([
      [{ key: 'login:2001:db8:7:9::/64' }],
      [{ key: 'login:2001:db8:7:9::/64' }],
    ])
  })
})

function change(status: number, body: unknown, confirmation = NEXT) {
  const { env, fetch } = harness(status, body)
  const request = new Request(`${ORIGIN}/settings`, {
    headers: { Cookie: '__Host-payload-token=session' },
  })
  const form = new FormData()
  form.set('currentPassword', CURRENT)
  form.set('newPassword', NEXT)
  form.set('confirmation', confirmation)
  form.set('disconnect', 'true')
  return { fetch, result: changePassword(cmsReader(env, request), form, EMAIL) }
}

describe('changing the password', () => {
  it('posts both unmodified passwords once on the current session', async () => {
    const { fetch, result } = change(200, { ok: true })
    expect((await result).ok).toBe(true)
    expect(fetch).toHaveBeenCalledOnce()
    const [url, init] = fetch.mock.calls[0] ?? []
    expect(url).toMatch(/\/api\/users\/change-password$/)
    expect(init?.method).toBe('POST')
    const headers = new Headers(init?.headers)
    expect(headers.get('Cookie')).toBe('payload-token=session')
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(JSON.parse(String(init?.body))).toEqual({
      currentPassword: CURRENT,
      newPassword: NEXT,
      disconnect: true,
    })
  })

  it('maps the CMS code to the current password field', async () => {
    const { result } = change(400, {
      code: 'INVALID_CURRENT_PASSWORD',
      errors: [{ message: 'Invalid' }],
    })
    expect(await result).toEqual({
      ok: false,
      failure: {
        message: null,
        fields: { currentPassword: 'That is not the password you have now.' },
      },
    })
  })

  it.each([400, 403, 429, 500, 503])('surfaces other CMS errors with status %i', async (status) => {
    const { result } = change(status, { errors: [{ message: 'Please try again.' }] })
    expect(await result).toEqual({
      ok: false,
      failure: { message: 'Please try again.', fields: {} },
    })
  })

  it.each([
    ['ended', 'password-disconnected'],
    ['keys-only', 'password-partial'],
    ['kept', 'password'],
    [undefined, 'password-partial'],
  ])('confirms only what the CMS says it ended (%s)', async (access, saved) => {
    expect(await change(200, { ok: true, access }).result).toEqual({ ok: true, saved })
  })

  it('does not claim success without confirmation from the CMS', async () => {
    expect(await change(200, {}).result).toMatchObject({
      ok: false,
      failure: { message: WRITE_FALLBACK },
    })
  })

  it('checks confirmation locally before sending credentials', async () => {
    const { result, fetch } = change(200, { ok: true }, 'different')
    expect(await result).toMatchObject({
      ok: false,
      failure: { fields: { confirmation: expect.any(String) } },
    })
    expect(fetch).not.toHaveBeenCalled()
  })
})
