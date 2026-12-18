import { STRICT_TRANSPORT } from '@portfolio/shared'
import { NextRequest } from 'next/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { config, middleware } from '../src/middleware'

const CMS = 'https://cms.portofoliu.app'

const at = (path: string, headers: Record<string, string> = {}) =>
  middleware(new NextRequest(`${CMS}${path}`, { headers }))

const HARDENED = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': STRICT_TRANSPORT,
  framed: true,
}

const hardening = (response: Response) => ({
  'X-Frame-Options': response.headers.get('X-Frame-Options'),
  'X-Content-Type-Options': response.headers.get('X-Content-Type-Options'),
  'Referrer-Policy': response.headers.get('Referrer-Policy'),
  'Permissions-Policy': response.headers.get('Permissions-Policy'),
  'Strict-Transport-Security': response.headers.get('Strict-Transport-Security'),
  framed: String(response.headers.get('Content-Security-Policy')).includes(
    "frame-ancestors 'none'",
  ),
})

describe('the headers the CMS middleware sets', () => {
  it('marks an API answer it passes through private and uncacheable', async () => {
    const response = await at('/api/prices')

    expect(response.headers.get('x-middleware-next')).toBe('1')
    expect(hardening(response)).toEqual(HARDENED)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(response.headers.get('Content-Security-Policy')).toContain('sandbox')
  })

  it('hardens the JSON refusals it answers itself', async () => {
    const response = await at('/api/users/forgot-password')

    expect(response.status).toBe(403)
    expect(hardening(response)).toEqual(HARDENED)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  })

  it('keeps the admin panel out of frames and caches', async () => {
    const response = await at('/admin/collections/users')

    expect(response.headers.get('x-middleware-next')).toBe('1')
    expect(hardening(response)).toEqual(HARDENED)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  })

  it('refuses an encoded /api path that the old /api matcher never saw', async () => {
    const response = await at('/%61pi/users/forgot-password')

    expect(response.status).toBe(403)
    expect(hardening(response)).toEqual(HARDENED)
  })

  it('refuses an encoded recovery action under /api', async () => {
    expect((await at('/api/users/forgot%2Dpassword')).status).toBe(403)
    expect((await at('/api/%75sers/verify/token')).status).toBe(403)
  })

  it('refuses Payload document locks to a public caller', async () => {
    expect((await at('/api/payload-locked-documents')).status).toBe(403)
  })

  it('enforces the [in] list limit on X-HTTP-Method-Override GET form bodies', async () => {
    const fiftyOne = Array.from({ length: 51 }, (_, i) => `S${i}`).join(',')
    const request = new Request('https://cms.portofoliu.app/api/holdings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-HTTP-Method-Override': 'GET',
      },
      body: `where[symbol][in]=${encodeURIComponent(fiftyOne)}`,
    })
    const response = await middleware(request as unknown as NextRequest)

    expect(response.status).toBe(400)
    expect(response.headers.get('X-Frame-Options')).toBe('DENY')
  })

  it('catches dual override headers, URL+body concatenation, split lists, and oversized bodies', async () => {
    const fiftyOne = Array.from({ length: 51 }, (_, i) => `S${i}`).join(',')
    const dualHeader = new Request('https://cms.portofoliu.app/api/holdings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-HTTP-Method-Override': 'POST',
        'X-Payload-HTTP-Method-Override': 'GET',
      },
      body: `where[symbol][in]=${encodeURIComponent(fiftyOne)}`,
    })
    expect((await middleware(dualHeader as unknown as NextRequest)).status).toBe(400)

    const concatenated = new Request(
      'https://cms.portofoliu.app/api/holdings?where[symbol][in]=S1,S2',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-HTTP-Method-Override': 'GET',
        },
        body: `x=${Array.from({ length: 55 }, (_, i) => i).join(',')}`,
      },
    )
    expect((await middleware(concatenated as unknown as NextRequest)).status).toBe(400)

    const thirty = Array.from({ length: 30 }, (_, i) => `A${i}`).join(',')
    const split = new Request(
      `https://cms.portofoliu.app/api/holdings?where[symbol][in]=${thirty}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-HTTP-Method-Override': 'GET',
        },
        body: `where[symbol][in]=${thirty}`,
      },
    )
    expect((await middleware(split as unknown as NextRequest)).status).toBe(400)

    const oversized = new Request('https://cms.portofoliu.app/api/holdings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Payload-HTTP-Method-Override': 'GET',
      },
      body: `x=${'a'.repeat(70_000)}`,
    })
    expect((await middleware(oversized as unknown as NextRequest)).status).toBe(400)
  })

  it('runs on every route except Next static output', () => {
    const [matcher] = config.matcher
    const pattern = new RegExp(`^${String(matcher)}$`)

    expect(pattern.test('/api/users')).toBe(true)
    expect(pattern.test('/admin')).toBe(true)
    expect(pattern.test('/%61pi/users/forgot-password')).toBe(true)
    expect(pattern.test('/_next/static/chunks/main.js')).toBe(false)
  })

  it('scopes MCP_FRONT_DOOR_SECRET strictly to /api/api-keys/grant', async () => {
    vi.stubEnv('MCP_FRONT_DOOR_SECRET', 'mcp-front-door-test-secret')
    vi.stubEnv('SIGNUP_SECRET', 'web-front-door-test-secret')
    try {
      const grant = await at('/api/api-keys/grant', {
        'x-mcp-front-door': 'mcp-front-door-test-secret',
      })
      const forgotWithMcp = await at('/api/users/forgot-password', {
        'x-mcp-front-door': 'mcp-front-door-test-secret',
      })

      expect(grant.headers.get('x-middleware-next')).toBe('1')
      expect(forgotWithMcp.status).toBe(403)
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

afterEach(() => {
  vi.unstubAllEnvs()
})
