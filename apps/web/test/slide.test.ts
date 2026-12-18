import type { EntryContext, LoaderFunctionArgs } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isSessionless } from '../app/lib/indexing'
import worker from '../workers/app'

// The real Worker and authed layout, with one child page whose loader reads through the CMS in
// parallel with the layout's own session check.
vi.mock('virtual:react-router/server-build', async () => {
  const authed = await import('../app/routes/authed')
  const { cmsReader } = await import('../app/lib/cms-read.server')
  const { cloudflareContext } = await import('../app/lib/context')
  const page = {
    loader: ({ request, context }: LoaderFunctionArgs) => {
      const { env } = context.get(cloudflareContext)
      return cmsReader(env, request).read('/api/accounts')
    },
    default: () => null,
  }
  return {
    routes: {
      authed: {
        id: 'authed',
        path: '/',
        module: { loader: authed.loader, default: authed.default },
      },
      page: { id: 'page', path: 'page', parentId: 'authed', module: page },
    },
    entry: {
      module: {
        default: (_request: Request, status: number, headers: Headers, context: EntryContext) => {
          headers.set('Content-Type', 'text/html')
          return new Response(JSON.stringify(context.staticHandlerContext.loaderData), {
            status,
            headers,
          })
        },
      },
    },
    ssr: true,
    basename: '/',
    future: {},
    assets: {},
    allowedActionOrigins: [],
    routeDiscovery: { mode: 'initial' },
    unstable_apiOnly: false,
    unstable_apiServerOrigin: undefined,
    unstable_getCriticalCss: undefined,
  }
})

const HOUR = 60 * 60
const USER = { id: 7, email: 'member@example.invalid', role: 'member', status: 'active' }
const FRESH_EXP = Math.floor(Date.now() / 1000) + 8 * HOUR

const tokenLeaving = (seconds: number, mark = 'old'): string => {
  const claims = btoa(JSON.stringify({ id: 7, exp: Math.floor(Date.now() / 1000) + seconds, mark }))
  return `header.${claims.replaceAll('=', '').replaceAll('+', '-').replaceAll('/', '_')}.signature`
}

const NEW_TOKEN = tokenLeaving(8 * HOUR, 'new')

interface Call {
  readonly path: string
  readonly cookie: string | null
}

const calls: Call[] = []
let refresh: () => Promise<Response>

const cms = vi.fn((url: string, init?: RequestInit) => {
  const path = new URL(url).pathname
  calls.push({ path, cookie: new Headers(init?.headers).get('Cookie') })
  if (path === '/api/users/refresh-token') {
    return refresh()
  }
  if (path === '/api/users/me') {
    return Promise.resolve(Response.json({ user: USER }))
  }
  return Promise.resolve(Response.json({ docs: [] }))
})

beforeEach(() => {
  calls.length = 0
  refresh = () => Promise.resolve(Response.json({ refreshedToken: NEW_TOKEN, exp: FRESH_EXP }))
})

function serve(path: string, token: string) {
  const env = { CMS: { fetch: cms } } as unknown as Env
  const request = new Request(`https://portofoliu.app${path}`, {
    headers: { Cookie: `theme=dark; __Host-payload-token=${token}` },
  }) as Parameters<typeof worker.fetch>[0]
  return worker.fetch(request, env, {} as ExecutionContext)
}

const refreshes = () => calls.filter((call) => call.path === '/api/users/refresh-token')

describe('a session with less than half its time left', () => {
  it.each(['/page', '/page.data'])(
    'is refreshed once for %s, and every loader reads with the new token',
    async (path) => {
      const old = tokenLeaving(3 * HOUR)

      const response = await serve(path, old)

      expect(response.status).toBe(200)
      expect(refreshes()).toEqual([
        { path: '/api/users/refresh-token', cookie: `payload-token=${old}` },
      ])
      const reads = calls.filter((call) => call.path !== '/api/users/refresh-token')
      expect(reads.map((call) => call.path).sort((a, b) => a.localeCompare(b))).toEqual([
        '/api/accounts',
        '/api/users/me',
      ])
      for (const read of reads) {
        expect(read.cookie).toBe(`payload-token=${NEW_TOKEN}`)
      }
      const cookie = response.headers.get('Set-Cookie') ?? ''
      expect(cookie).toContain(`__Host-payload-token=${NEW_TOKEN};`)
      expect(cookie).toMatch(/Max-Age=28[0-9]{3}/)
    },
  )

  it('keeps the old token when the refresh fails, and the page still loads', async () => {
    refresh = () => Promise.resolve(new Response('', { status: 503 }))
    const old = tokenLeaving(3 * HOUR)

    const response = await serve('/page', old)

    expect(response.status).toBe(200)
    expect(response.headers.get('Set-Cookie')).toBeNull()
    expect(calls.find((call) => call.path === '/api/accounts')?.cookie).toBe(`payload-token=${old}`)
  })
})

describe('a session with more than half its time left', () => {
  it('is not refreshed', async () => {
    const response = await serve('/page', tokenLeaving(5 * HOUR))

    expect(refreshes()).toEqual([])
    expect(response.headers.get('Set-Cookie')).toBeNull()
  })
})

describe('a page that reads nothing of the ledger', () => {
  it.each([
    '/privacy',
    '/privacy.data',
    '/robots.txt',
    '/login',
    '/verify/complete',
    '/logout',
    '/version',
  ])('leaves the session alone at %s', async (path) => {
    const response = await serve(path, tokenLeaving(3 * HOUR))

    expect(refreshes()).toEqual([])
    expect(response.headers.get('Set-Cookie')).toBeNull()
  })

  it('is not mistaken for the member page whose name starts the same', () => {
    expect(isSessionless('/assistant')).toBe(false)
    expect(isSessionless('/')).toBe(false)
  })
})
