import type { EntryContext } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { refreshPrices } from '../app/lib/portfolio.server'
import worker from '../workers/app'

vi.mock('../app/lib/portfolio.server', () => ({
  refreshPrices: vi.fn(() => ({ state: 'ok', message: 'Prices refreshed.' })),
}))

// Use the real Worker, React Router request handler and route functions. Vitest has no
// generated server build, so supply just the routes under test and a small HTML renderer.
vi.mock('virtual:react-router/server-build', async () => {
  const dashboard = await import('../app/routes/dashboard')
  const authed = await import('../app/routes/authed')
  const settings = await import('../app/routes/settings')
  const file = await import('../app/routes/artifacts.$id.file')
  const archive = await import('../app/routes/settings.export')
  const robots = await import('../app/routes/robots')
  return {
    routes: {
      dashboard: {
        id: 'dashboard',
        path: '/',
        module: { action: dashboard.action, default: dashboard.default },
      },
      authed: { id: 'authed', module: authed },
      settings: { id: 'settings', path: 'settings', parentId: 'authed', module: settings },
      file: { id: 'file', path: 'artifacts/:id/file', parentId: 'authed', module: file },
      archive: { id: 'archive', path: 'settings/export', parentId: 'authed', module: archive },
      robots: { id: 'robots', path: 'robots.txt', module: robots },
    },
    entry: {
      module: {
        default: (_request: Request, status: number, headers: Headers, context: EntryContext) => {
          const { actionData, loaderData } = context.staticHandlerContext
          headers.set('Content-Type', 'text/html')
          return new Response(`<html>${JSON.stringify({ actionData, loaderData })}</html>`, {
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

const ORIGIN = 'https://portofoliu.app'
const SESSION = { Cookie: '__Host-payload-token=session' }
const USER = { id: 7, email: 'member@example.invalid', role: 'member', status: 'active' }
const POST = { method: 'POST', headers: { ...SESSION, Origin: ORIGIN } }
const FILE = '/artifacts/5/file'
const EXPORT = '/settings/export'

const cms = vi.fn<(url: string) => Promise<Response>>()
const limit = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  limit.mockReset().mockResolvedValue({ success: true })
  cms.mockReset().mockImplementation((url) => {
    switch (new URL(url).pathname) {
      case '/api/users/me':
        return Promise.resolve(Response.json({ user: USER }))
      case '/api/users/export':
        return Promise.resolve(new Response('PK archive'))
      default:
        return Promise.resolve(Response.json({ docs: [] }))
    }
  })
})

function serve(path: string, init: RequestInit = { headers: SESSION }) {
  const env = { CMS: { fetch: cms }, EXPORT_LIMITER: { limit } } as unknown as Env
  const request = new Request(ORIGIN + path, init) as Parameters<typeof worker.fetch>[0]
  return worker.fetch(request, env, {} as ExecutionContext)
}

const PRIVATE_HEADERS = {
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'content-security-policy': expect.stringContaining("frame-ancestors 'none'"),
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'referrer-policy': 'strict-origin-when-cross-origin',
}

const SENSITIVE_FORM_HEADERS = { ...PRIVATE_HEADERS, 'referrer-policy': 'same-origin' }

const ARTIFACT_HEADERS = { ...PRIVATE_HEADERS, 'referrer-policy': 'no-referrer' }

describe('final Worker responses', () => {
  it.each(['/settings', '/settings.data'])(
    'protects authenticated responses at %s',
    async (path) => {
      const response = await serve(path)
      expect(response.status).toBe(200)
      expect(await response.text()).toContain(USER.email)
      expect(Object.fromEntries(response.headers)).toMatchObject(PRIVATE_HEADERS)
      expect(response.headers.get('Content-Security-Policy')).toBe(
        "base-uri 'self'; object-src 'none'; frame-ancestors 'none'",
      )
    },
  )

  it('prevents caching the action response containing a newly minted key', async () => {
    cms.mockResolvedValueOnce(Response.json({ user: null }))
    cms.mockResolvedValueOnce(
      Response.json({
        key: 'one-time-test-key',
        doc: { label: 'Calendar', scope: 'read' },
      }),
    )
    const response = await serve('/settings.data', {
      ...POST,
      body: new URLSearchParams({
        intent: 'api-key-create',
        label: 'Calendar',
        scope: 'read',
        currentPassword: 'the one in use',
      }),
    })
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('one-time-test-key')
    expect(Object.fromEntries(response.headers)).toMatchObject(PRIVATE_HEADERS)
  })

  it('remembers the language that a link asks for, and drops it from the address', async () => {
    const response = await serve('/settings?lang=ro')
    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toMatch(/\/settings$/u)
    expect(response.headers.getSetCookie().join()).toContain('__Host-lang=ro;')
  })

  it('remembers the colours that a link asks for, and forgets them for those of the device', async () => {
    const dark = await serve('/welcome?lang=ro&appearance=dark')
    expect(dark.status).toBe(302)
    expect(dark.headers.get('Location')).toMatch(/\/welcome\?lang=ro$/u)
    expect(dark.headers.getSetCookie().join()).toContain('__Host-theme=dark; HttpOnly')
    const headers = { Cookie: '__Host-theme=dark' }
    const again = await serve('/settings?appearance=dark', { headers })
    expect(again.headers.getSetCookie().join()).not.toContain('__Host-theme')
    const device = await serve('/settings?appearance=system', { headers })
    expect(device.headers.getSetCookie().join()).toContain(
      '__Host-theme=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0',
    )
  })

  it('ends the look around in the sample with the first request that carries a session', async () => {
    const cookies = async (Cookie: string) =>
      (await serve('/settings', { headers: { Cookie } })).headers.getSetCookie().join()
    expect(await cookies(`${SESSION.Cookie}; __Host-sample=1`)).toContain('__Host-sample=;')
    expect(await cookies(SESSION.Cookie)).not.toContain('__Host-sample')
  })

  it('keeps an explicit public caching policy', async () => {
    const response = await serve('/robots.txt')
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600')
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
  })

  it.each(['/connect', '/connect.data', '/verify/complete', '/reset-password'])(
    'also protects refused auth/consent requests at %s with same-origin referrer policy',
    async (path) => {
      const response = await serve(path, { method: 'POST' })
      expect(response.status).toBe(403)
      expect(Object.fromEntries(response.headers)).toMatchObject(SENSITIVE_FORM_HEADERS)
    },
  )

  it('protects refused artifact requests with no-referrer policy', async () => {
    const response = await serve(FILE, { method: 'POST' })
    expect(response.status).toBe(403)
    expect(Object.fromEntries(response.headers)).toMatchObject(ARTIFACT_HEADERS)
  })
})

describe('artifact responses', () => {
  function artifact(mimeType: string | null, query = '') {
    cms.mockResolvedValueOnce(
      Response.json({ mimeType, filename: 'report', originalFilename: 'report' }),
    )
    cms.mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3])))
    return serve(FILE + query)
  }

  it.each([
    'text/html',
    'text/html; charset=utf-8',
    'image/svg+xml',
    'application/xml',
    'unknown',
    null,
  ])('forces a sandboxed attachment for %s', async (mime) => {
    const response = await artifact(mime)
    expect(response.status).toBe(200)
    expect(Object.fromEntries(response.headers)).toMatchObject(ARTIFACT_HEADERS)
    expect(response.headers.get('Content-Security-Policy')).toBe(
      "default-src 'none'; sandbox; frame-ancestors 'none'",
    )
    expect(response.headers.get('Content-Type')).toBe('application/octet-stream')
    expect(response.headers.get('Content-Disposition')).toContain('attachment; filename="report"')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
  })

  it.each(['application/pdf', 'image/png', 'image/jpeg', 'text/plain', 'text/csv'])(
    'allows %s inline unless download is requested',
    async (mime) => {
      const inline = await artifact(mime)
      expect(inline.headers.get('Content-Type')).toBe(mime)
      expect(inline.headers.get('Content-Disposition')).toContain('inline;')
      expect(Object.fromEntries(inline.headers)).toMatchObject(ARTIFACT_HEADERS)
      const download = await artifact(mime, '?download=1')
      expect(download.headers.get('Content-Type')).toBe('application/octet-stream')
      expect(download.headers.get('Content-Disposition')).toContain('attachment;')
    },
  )
})

describe('Worker request guard and account exports', () => {
  it.each([
    {},
    { Origin: 'null' },
    { Origin: 'https://cms.portofoliu.app' },
    { 'Sec-Fetch-Site': 'same-site', Origin: ORIGIN },
    { 'Sec-Fetch-Site': 'cross-site' },
    { 'Sec-Fetch-Site': 'same-origin', Origin: 'https://other.invalid' },
  ])('blocks POST before reaching the CMS with %o', async (headers) => {
    const response = await serve(EXPORT, { method: 'POST', headers: { ...SESSION, ...headers } })
    expect(response.status).toBe(403)
    expect(Object.fromEntries(response.headers)).toMatchObject(PRIVATE_HEADERS)
    expect(cms).not.toHaveBeenCalled()
  })

  it.each(['PUT', 'PATCH', 'DELETE', 'PROPFIND'])('guards %s too', async (method) => {
    expect((await serve(EXPORT, { method, headers: SESSION })).status).toBe(403)
  })

  it('does not require origin metadata on safe methods', async () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      const response = await serve('/robots.txt', { method })
      expect(response.status).not.toBe(403)
    }
  })

  it.each(['GET', 'HEAD', 'DELETE'])('refuses %s without building an export', async (method) => {
    const response = await serve(EXPORT, { ...POST, method })
    expect(response.status).toBe(405)
    expect(response.headers.get('Allow')).toBe('POST')
    expect(cms).not.toHaveBeenCalled()
  })

  it.each([{ Origin: ORIGIN }, { 'Sec-Fetch-Site': 'same-origin' }, { 'Sec-Fetch-Site': 'none' }])(
    'streams a ZIP for a signed-in POST with %o',
    async (headers) => {
      const response = await serve(EXPORT, { method: 'POST', headers: { ...SESSION, ...headers } })
      expect(response.status).toBe(200)
      expect(limit).toHaveBeenCalledWith({ key: 'export:7' })
      expect(response.headers.get('Content-Type')).toBe('application/zip')
      expect(response.headers.get('Content-Disposition')).toContain('attachment;')
      expect(await response.text()).toBe('PK archive')
    },
  )
})

describe('manual refresh', () => {
  it.each([{}, SESSION])(
    'requires a live session before parsing the form with %o',
    async (headers) => {
      cms.mockResolvedValueOnce(Response.json({ user: null }))
      const response = await serve('/', { method: 'POST', headers: { Origin: ORIGIN, ...headers } })
      expect(response.status).toBe(302)
      expect(Object.fromEntries(response.headers)).toMatchObject(PRIVATE_HEADERS)
      expect(refreshPrices).not.toHaveBeenCalled()
    },
  )

  it('refuses a suspended member before considering a refresh', async () => {
    cms.mockResolvedValueOnce(Response.json({ user: { ...USER, status: 'suspended' } }))
    const response = await serve('/', { ...POST, body: new URLSearchParams() })
    expect(response.headers.get('Location')).toBe('/account-suspended')
    expect(refreshPrices).not.toHaveBeenCalled()
  })

  it('refreshes for an active member', async () => {
    const response = await serve('/', { ...POST, body: new URLSearchParams() })
    expect(response.status).toBe(200)
    expect(refreshPrices).toHaveBeenCalledExactlyOnceWith(expect.anything(), 7)
  })
})
