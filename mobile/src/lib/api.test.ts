import { describe, expect, test } from 'bun:test'
import { ApiError, createApiClient } from './api'
import type { AuthSession } from './types'

const USER = {
  id: 7,
  email: 'alex@example.invalid',
  name: 'Alex',
  role: 'member' as const,
  status: 'active' as const,
  verified: true,
  plan: 'free' as const,
}

describe('mobile API client', () => {
  test('signs in, attaches Bearer token, and refreshes transparently on 401', async () => {
    let session: AuthSession | null = null
    let endedReason: string | null = null
    let dashboardCalls = 0
    const authHeaders: string[] = []

    const fakeFetch = (input: string, init?: RequestInit) => {
      const url = new URL(input)
      const headers = new Headers(init?.headers)
      if (url.pathname === '/api/mobile/auth/login') {
        return Promise.resolve(
          Response.json({
            token: 'tok-1',
            exp: Math.floor(Date.now() / 1000) + 28_800,
            user: USER,
          }),
        )
      }
      if (url.pathname === '/api/mobile/auth/refresh') {
        return Promise.resolve(
          Response.json({
            token: 'tok-2',
            exp: Math.floor(Date.now() / 1000) + 28_800,
            user: USER,
          }),
        )
      }
      if (url.pathname === '/api/mobile/dashboard') {
        dashboardCalls += 1
        authHeaders.push(headers.get('Authorization') ?? '')
        if (dashboardCalls === 1) {
          return Promise.resolve(Response.json({ error: 'expired' }, { status: 401 }))
        }
        return Promise.resolve(Response.json({ netWorth: 146_220, baseCurrency: 'EUR' }))
      }
      return Promise.resolve(Response.json({ error: 'not found' }, { status: 404 }))
    }

    const client = createApiClient({
      getSession: () => session,
      onSessionUpdated: (updated) => {
        session = updated
      },
      onSessionEnded: (reason) => {
        endedReason = reason
        session = null
      },
      fetchImpl: fakeFetch,
      allowHttp: false,
    })

    session = await client.login('https://portofoliu.app', USER.email, 'pass')
    expect(session.token).toBe('tok-1')

    const dash = await client.getDashboard('30d')
    expect(dash.netWorth).toBe(146_220)
    expect(authHeaders).toEqual(['Bearer tok-1', 'Bearer tok-2'])
    expect(session.token).toBe('tok-2')
    expect(endedReason).toBeNull()
  })

  test('ends the session when refresh is refused with 401', async () => {
    let session: AuthSession | null = {
      origin: 'https://portofoliu.app',
      token: 'stale-tok',
      exp: Math.floor(Date.now() / 1000) + 28_800,
      user: USER,
    }
    const ended: string[] = []

    const fakeFetch = () =>
      Promise.resolve(Response.json({ error: 'Session ended' }, { status: 401 }))

    const client = createApiClient({
      getSession: () => session,
      onSessionUpdated: (updated) => {
        session = updated
      },
      onSessionEnded: (reason) => {
        ended.push(reason)
        session = null
      },
      fetchImpl: fakeFetch,
      allowHttp: false,
    })

    await expect(client.me()).rejects.toBeInstanceOf(ApiError)
    expect(ended).toEqual(['expired'])
    expect(session).toBeNull()
  })

  test('reads auth providers, signs in with native Apple token, and sends Apple reauth on deletion', async () => {
    const requests: { path: string; body: unknown }[] = []
    let session: AuthSession | null = null
    const client = createApiClient({
      getSession: () => session,
      onSessionUpdated: (next) => {
        session = next
      },
      onSessionEnded: () => {
        session = null
      },
      fetchImpl: (input, init) => {
        const path = new URL(input).pathname
        const parsed = typeof init?.body === 'string' ? JSON.parse(init.body) : null
        requests.push({ path, body: parsed })
        if (path === '/api/mobile/auth/providers') {
          return Promise.resolve(Response.json({ google: true, appleWeb: true, appleNative: true }))
        }
        if (path === '/api/mobile/auth/apple') {
          return Promise.resolve(
            Response.json({
              token: 'apple-tok',
              exp: Math.floor(Date.now() / 1000) + 28_800,
              user: { ...USER, hasPassword: false, providers: ['apple'] },
            }),
          )
        }
        if (path === '/api/mobile/delete-membership') {
          return Promise.resolve(Response.json({ ok: true }))
        }
        return Promise.resolve(Response.json({ error: 'unexpected' }, { status: 500 }))
      },
    })

    const providers = await client.getAuthProviders('https://portofoliu.app')
    expect(providers).toEqual({ google: true, appleWeb: true, appleNative: true })

    session = await client.loginWithAppleNative('https://portofoliu.app', {
      identityToken: 'eyJ.apple.sig',
      rawNonce: 'nonce-123',
      authorizationCode: 'code-abc',
      fullName: 'Alex A.',
    })
    expect(session.token).toBe('apple-tok')
    expect(session.user.hasPassword).toBe(false)
    expect(session.user.providers).toEqual(['apple'])

    await client.deleteMembership('alex@example.invalid', '', {
      identityToken: 'eyJ.fresh.sig',
      rawNonce: 'nonce-fresh',
    })
    expect(requests.at(-1)).toEqual({
      path: '/api/mobile/delete-membership',
      body: {
        confirmEmail: 'alex@example.invalid',
        currentPassword: '',
        appleIdentityToken: 'eyJ.fresh.sig',
        appleRawNonce: 'nonce-fresh',
      },
    })
  })
})
