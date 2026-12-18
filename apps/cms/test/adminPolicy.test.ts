import { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/env', async (original) => ({
  ...(await original<typeof import('../src/env')>()),
  productionBuild: true,
}))

const { middleware } = await import('../src/middleware')

const at = (path: string, headers: Record<string, string> = {}) =>
  middleware(new NextRequest(`https://cms.portofoliu.app${path}`, { headers }))

const nonceOf = (policy: string | null): string | undefined =>
  /script-src 'nonce-([A-Za-z0-9+/=]+)' 'strict-dynamic'/.exec(policy ?? '')?.[1]

describe('the admin script policy in a production build', () => {
  it('names a nonce on the response and hands the same policy to Next on the request', async () => {
    const response = await at('/admin/collections/snapshots/1')
    const sent = response.headers.get('Content-Security-Policy')

    expect(nonceOf(sent)).toBeDefined()
    expect(sent).toContain("frame-ancestors 'none'")
    expect(sent).toContain("object-src 'none'")
    expect(response.headers.get('x-middleware-request-content-security-policy')).toBe(sent)
    expect(response.headers.get('x-middleware-override-headers')).toContain(
      'content-security-policy',
    )
  })

  it('admits the script that picks the theme, which Payload renders without the nonce', async () => {
    const { ResolveThemeOnClient } = (await import(
      new URL(
        '../layouts/Root/ResolveThemeOnClient.js',
        import.meta.resolve('@payloadcms/next/withPayload'),
      ).href
    )) as {
      ResolveThemeOnClient: (props: { serverTheme: string }) => {
        props: { dangerouslySetInnerHTML: { __html: string } }
      }
    }
    const script = ResolveThemeOnClient({ serverTheme: 'light' }).props.dangerouslySetInnerHTML
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script.__html))
    const hash = btoa(String.fromCharCode(...new Uint8Array(digest)))

    expect((await at('/admin/login')).headers.get('Content-Security-Policy')).toContain(
      `'sha256-${hash}'`,
    )
  })

  it('draws a fresh nonce for every page', async () => {
    const first = nonceOf((await at('/admin')).headers.get('Content-Security-Policy'))
    const second = nonceOf((await at('/admin')).headers.get('Content-Security-Policy'))

    expect(first).not.toBe(second)
  })

  it('keeps the request headers the page came with', async () => {
    const response = await at('/admin', { 'accept-language': 'ro' })

    expect(response.headers.get('x-middleware-request-accept-language')).toBe('ro')
  })

  it('leaves the API under its sandbox policy', async () => {
    const response = await at('/api/prices')

    expect(response.headers.get('Content-Security-Policy')).toContain('sandbox')
    expect(nonceOf(response.headers.get('Content-Security-Policy'))).toBeUndefined()
  })
})
