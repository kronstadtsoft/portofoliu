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
const NEXT = ' new test password '

function harness(status: number, body: unknown, allowed = true) {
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
  const env = { CMS: { fetch }, LOGIN_LIMITER: { limit } } as unknown as Env
  const context = new RouterContextProvider()
  context.set(cloudflareContext, { env, ctx: {} as ExecutionContext })
  return { env, context, fetch, limit }
}

function signIn(context: RouterContextProvider) {
  const request = new Request(`${ORIGIN}/login`, {
    method: 'POST',
    headers: { Origin: ORIGIN, 'CF-Connecting-IP': '192.0.2.1' },
    body: new URLSearchParams({ email: EMAIL, password: CURRENT }),
  })
  return action({ context, request, params: {} } as never)
}

describe('signing in', () => {
  it.each([
    { status: 401, message: 'Wrong password' },
    { status: 429, message: 'Try again later' },
    { status: 403, message: 'Account locked' },
    { status: 400, message: 'Try again later', name: 'LockedAuth' },
  ])('returns the same response for $status $message', async ({ status, ...error }) => {
    const { env, context } = harness(status, { errors: [error] })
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
      unverified: false,
    })
  })

  it('keeps the IP-based 429 independent of the submitted email', async () => {
    const { context, fetch, limit } = harness(200, {}, false)
    const response = await signIn(context)
    expect(limit).toHaveBeenCalledWith({ key: 'login:192.0.2.1' })
    expect(fetch).not.toHaveBeenCalled()
    expect(response.init?.status).toBe(429)
    expect(response.data.wrongCredentials).toBe(false)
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
  return { fetch, result: changePassword(cmsReader(env, request), form) }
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
    expect(JSON.parse(String(init?.body))).toEqual({ currentPassword: CURRENT, newPassword: NEXT })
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

  it.each([400, 403, 503])('surfaces other CMS errors with status %i', async (status) => {
    const { result } = change(status, { errors: [{ message: 'Please try again.' }] })
    expect(await result).toEqual({
      ok: false,
      failure: { message: 'Please try again.', fields: {} },
    })
  })

  it('does not claim success without confirmation from the CMS', async () => {
    expect(await change(200, {}).result).toMatchObject({
      ok: false,
      failure: { message: WRITE_FALLBACK },
    })
  })

  it('checks confirmation locally before sending credentials', async () => {
    const { result, fetch } = change(200, { ok: true }, 'different')
    expect((await result).failure.fields['confirmation']).toBeTruthy()
    expect(fetch).not.toHaveBeenCalled()
  })
})
