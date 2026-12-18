import { createElement } from 'react'
import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  vi.stubEnv('PROD', true)
  vi.stubEnv('DEV', false)
})

// The real Worker and the real entry.server, rendering a small document through React Router's
// own <Scripts>, so the nonce in the header is checked against the scripts actually emitted.
vi.mock('virtual:react-router/server-build', async () => {
  const entry = await import('../app/entry.server')
  const { Outlet, Scripts, ScrollRestoration } = await import('react-router')
  const root = {
    default: () =>
      createElement(
        'html',
        null,
        createElement(
          'body',
          null,
          createElement(Outlet),
          createElement(ScrollRestoration),
          createElement(Scripts),
        ),
      ),
  }
  const page = { default: () => createElement('p', null, 'page') }
  return {
    routes: {
      root: { id: 'root', path: '', module: root },
      home: { id: 'home', path: '/', index: true, parentId: 'root', module: page },
      connect: { id: 'connect', path: 'connect', parentId: 'root', module: page },
      login: { id: 'login', path: 'login', parentId: 'root', module: page },
    },
    entry: { module: entry },
    ssr: true,
    basename: '/',
    future: {},
    assets: {
      entry: { module: '/assets/entry.client.js', imports: ['/assets/chunk.js'] },
      routes: {
        root: { id: 'root', module: '/assets/root.js', imports: [], hasLoader: false },
        home: { id: 'home', parentId: 'root', module: '/assets/home.js', imports: [], index: true },
        connect: { id: 'connect', parentId: 'root', module: '/assets/connect.js', imports: [] },
        login: { id: 'login', parentId: 'root', module: '/assets/login.js', imports: [] },
      },
      url: '/assets/manifest.js',
      version: 'test',
    },
    allowedActionOrigins: [],
    routeDiscovery: { mode: 'initial' },
    unstable_apiOnly: false,
    unstable_apiServerOrigin: undefined,
    unstable_getCriticalCss: undefined,
  }
})

const { default: worker } = await import('../workers/app')

const serve = (path: string) =>
  worker.fetch(
    new Request(`https://portofoliu.app${path}`) as Parameters<typeof worker.fetch>[0],
    {} as Env,
    {} as ExecutionContext,
  )

const nonceOf = (policy: string): string => /'nonce-([^']+)'/.exec(policy)?.[1] ?? ''

describe('the content security policy of a production page', () => {
  it('runs only scripts carrying this response’s nonce', async () => {
    const response = await serve('/')
    const policy = response.headers.get('Content-Security-Policy') ?? ''
    const html = await response.text()
    const nonce = nonceOf(policy)

    expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/)
    expect(policy).toContain(`script-src 'nonce-${nonce}' 'strict-dynamic'`)
    expect(policy).toContain("default-src 'none'")
    expect(policy).toContain("form-action 'self';")
    expect(policy).toContain("frame-ancestors 'none'")
    const scripts = html.match(/<script\b[^>]*>/gi) ?? []
    expect(scripts.length).toBeGreaterThan(0)
    for (const tag of scripts) {
      expect(tag).toContain(`nonce="${nonce}"`)
    }
  })

  it('draws a new nonce for every response', async () => {
    const first = nonceOf((await serve('/')).headers.get('Content-Security-Policy') ?? '')
    const second = nonceOf((await serve('/')).headers.get('Content-Security-Policy') ?? '')
    expect(first).not.toBe(second)
  })

  it('lets the consent form hand over to the assistant’s own callback', async () => {
    const policy = (await serve('/connect')).headers.get('Content-Security-Policy') ?? ''
    expect(policy).toContain("form-action 'self' https: http://127.0.0.1:* http://localhost:*")
  })

  it('sends HSTS, and an opener policy except on the pages an assistant’s sign-in passes', async () => {
    const home = await serve('/')
    expect(home.headers.get('Strict-Transport-Security')).toBe(
      'max-age=63072000; includeSubDomains; preload',
    )
    expect(home.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin')
    for (const path of ['/connect', '/login']) {
      expect((await serve(path)).headers.get('Cross-Origin-Opener-Policy')).toBeNull()
    }
  })
})
