import { describe, expect, it } from 'vitest'
import {
  denyFraming,
  FRAME_OPTIONS,
  FRAME_OPTIONS_HEADER,
  FRAME_POLICY,
  FRAME_POLICY_HEADER,
  secureResponse,
} from '../app/lib/frame.server'

const HTML = '<!DOCTYPE html><html lang="en"><body>Approve this connection?</body></html>'

const ssrResponse = (): Response =>
  new Response(HTML, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  })

describe('frame control on an SSR response', () => {
  it('refuses to be framed, by name and by policy', () => {
    const response = denyFraming(ssrResponse())

    expect(response.headers.get(FRAME_POLICY_HEADER)).toBe(
      "base-uri 'self'; object-src 'none'; frame-ancestors 'none'",
    )
    expect(response.headers.get(FRAME_OPTIONS_HEADER)).toBe('DENY')
  })

  it('leaves the body, the status and the route headers alone', async () => {
    const response = denyFraming(ssrResponse())

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    await expect(response.text()).resolves.toBe(HTML)
  })

  it('overrides a weaker policy a route may already have set', () => {
    const permissive = new Response(HTML, {
      headers: {
        'Content-Security-Policy': 'frame-ancestors https://attacker.example',
        'X-Frame-Options': 'SAMEORIGIN',
      },
    })

    const response = denyFraming(permissive)

    expect(response.headers.get(FRAME_POLICY_HEADER)).toBe(FRAME_POLICY)
    expect(response.headers.get(FRAME_OPTIONS_HEADER)).toBe(FRAME_OPTIONS)
  })

  it('keeps stricter route directives and adds no duplicate frame policy', () => {
    const response = ssrResponse()
    response.headers.set(FRAME_POLICY_HEADER, "default-src 'none'; FRAME-ANCESTORS 'self'; sandbox")
    response.headers.set('Referrer-Policy', 'no-referrer')
    const request = new Request('https://portofoliu.app/settings')
    const secured = secureResponse(request, denyFraming(response))
    expect(secured.headers.get(FRAME_POLICY_HEADER)).toBe(
      "default-src 'none'; frame-ancestors 'none'; sandbox",
    )
    expect(secured.headers.get('Referrer-Policy')).toBe('no-referrer')
    expect(secured.headers.get('Cache-Control')).toBe('no-store')
  })

  it('applies to a redirect just as much as to a page', () => {
    const redirect = denyFraming(
      new Response(null, { status: 302, headers: { Location: '/login' } }),
    )

    expect(redirect.headers.get(FRAME_POLICY_HEADER)).toContain(FRAME_POLICY)
    expect(redirect.headers.get('Location')).toBe('/login')
  })
})
