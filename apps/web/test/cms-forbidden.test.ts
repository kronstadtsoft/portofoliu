import { RouterContextProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import { READ_REFUSED } from '../app/lib/cms-read'
import { cmsReader } from '../app/lib/cms-read.server'
import { cloudflareContext } from '../app/lib/context'
import { writeDoc } from '../app/lib/ledger-write.server'
import { PAYLOAD_NOT_ALLOWED, REFUSAL_FALLBACK } from '../app/lib/payload-errors'
import { attachArtifact } from '../app/lib/research-write.server'
import { action as calendarAction } from '../app/routes/calendar'
import { loader as dashboardLoader } from '../app/routes/dashboard'

const PAYLOAD_FORBIDDEN_BODY = {
  errors: [{ message: PAYLOAD_NOT_ALLOWED }],
}

const OWNER_MESSAGE_BODY = { errors: [{ message: 'Only the owner may archive this.' }] }

const LIVE_SESSION = {
  user: {
    id: 7,
    email: 'member@app.invalid',
    name: 'A member',
    role: 'owner',
    status: 'active',
    _verified: true,
  },
}

const ME_PATH = '/api/users/me'

interface Harness {
  readonly env: Env
  readonly calls: string[]
}

function harness(status: number, body: unknown, session: 'live' | 'dead'): Harness {
  const calls: string[] = []
  const env = {
    SIGNUP_SECRET: 'front-door-secret',
    CMS: {
      fetch: (url: string) => {
        const path = new URL(url).pathname
        calls.push(path)
        if (path === ME_PATH) {
          return session === 'live'
            ? Promise.resolve(new Response(JSON.stringify(LIVE_SESSION), { status: 200 }))
            : Promise.resolve(new Response(JSON.stringify({ user: null }), { status: 200 }))
        }
        return Promise.resolve(new Response(JSON.stringify(body), { status }))
      },
    },
  } as unknown as Env
  return { env, calls }
}

function requestWithSession(path = '/holdings'): Request {
  return new Request(`https://app.invalid${path}`, {
    headers: { Cookie: '__Host-payload-token=session-token' },
  })
}

function responseOf(thrown: unknown): Response | null {
  return thrown instanceof Response ? thrown : null
}

function contextOf(env: Env): RouterContextProvider {
  const context = new RouterContextProvider()
  context.set(cloudflareContext, { env, ctx: {} as unknown as ExecutionContext })
  return context
}

describe('a 401 from the cms', () => {
  it('throws a redirect to the login page, keeping the current path as next', async () => {
    const { env } = harness(401, PAYLOAD_FORBIDDEN_BODY, 'live')
    const cms = cmsReader(env, requestWithSession())

    const thrown = await cms.read('/api/holdings').catch((error: unknown) => error)

    const response = responseOf(thrown)
    expect(response?.status).toBe(302)
    expect(response?.headers.get('Location')).toBe('/login?ended=expired&next=%2Fholdings')
    expect(response?.headers.get('Set-Cookie')).toContain('Max-Age=0')
  })

  it('does not ask the cms whether the session is alive', async () => {
    const { env, calls } = harness(401, PAYLOAD_FORBIDDEN_BODY, 'live')
    const cms = cmsReader(env, requestWithSession())

    await cms.read('/api/holdings').catch(() => null)

    expect(calls).not.toContain(ME_PATH)
  })
})

describe('a 403 from the cms with a session that is gone', () => {
  it('throws a redirect to the login page, because payload answers 403 for that too', async () => {
    const { env } = harness(403, PAYLOAD_FORBIDDEN_BODY, 'dead')
    const cms = cmsReader(env, requestWithSession())

    const thrown = await cms.read('/api/holdings').catch((error: unknown) => error)

    const response = responseOf(thrown)
    expect(response?.status).toBe(302)
    expect(response?.headers.get('Location')).toBe('/login?ended=expired&next=%2Fholdings')
    expect(response?.headers.get('Set-Cookie')).toContain('Max-Age=0')
  })

  it('redirects from readMaybe as well', async () => {
    const { env } = harness(403, PAYLOAD_FORBIDDEN_BODY, 'dead')
    const cms = cmsReader(env, requestWithSession())

    const thrown = await cms.readMaybe('/api/holdings/1').catch((error: unknown) => error)

    expect(responseOf(thrown)?.status).toBe(302)
  })

  it('probes the session once, not once per read', async () => {
    const { env, calls } = harness(403, PAYLOAD_FORBIDDEN_BODY, 'dead')
    const cms = cmsReader(env, requestWithSession())

    await Promise.all([
      cms.read('/api/holdings').catch(() => null),
      cms.read('/api/accounts').catch(() => null),
      cms.read('/api/prices').catch(() => null),
      cms.readMaybe('/api/user-settings/mine').catch(() => null),
    ])

    expect(calls.filter((path) => path === ME_PATH)).toHaveLength(1)
  })
})

describe('a 403 from the cms with a live session', () => {
  it('does not redirect, and says the account is not allowed', async () => {
    const { env } = harness(403, PAYLOAD_FORBIDDEN_BODY, 'live')
    const cms = cmsReader(env, requestWithSession())

    const thrown = await cms.read('/api/holdings').catch((error: unknown) => error)

    const response = responseOf(thrown)
    expect(response?.status).toBe(403)
    expect(response?.headers.get('Location')).toBeNull()
    expect(await response?.text()).toBe(READ_REFUSED)
  })

  it('readMaybe refuses too, rather than answering null', async () => {
    const { env } = harness(403, PAYLOAD_FORBIDDEN_BODY, 'live')
    const cms = cmsReader(env, requestWithSession())

    const thrown = await cms.readMaybe('/api/holdings/1').catch((error: unknown) => error)

    const response = responseOf(thrown)
    expect(response?.status).toBe(403)
    expect(await response?.text()).toBe(READ_REFUSED)
  })

  it('probes the session once across a fan-out of reads', async () => {
    const { env, calls } = harness(403, PAYLOAD_FORBIDDEN_BODY, 'live')
    const cms = cmsReader(env, requestWithSession())

    await Promise.all([
      cms.read('/api/holdings').catch(() => null),
      cms.read('/api/accounts').catch(() => null),
      cms.read('/api/prices').catch(() => null),
    ])

    expect(calls.filter((path) => path === ME_PATH)).toHaveLength(1)
  })
})

describe("the dashboard loader's fan-out on a dead session", () => {
  it('probes the session once, because the portfolio and the alert inbox share one reader', async () => {
    const { env, calls } = harness(403, PAYLOAD_FORBIDDEN_BODY, 'dead')
    const request = requestWithSession('/dashboard')

    await dashboardLoader({
      request,
      params: {},
      context: contextOf(env),
      url: new URL(request.url),
      pattern: '/dashboard',
    }).catch(() => null)

    expect(calls.filter((path) => path === ME_PATH)).toHaveLength(1)
  })
})

describe('writeDoc on a 403', () => {
  it('upgrades the default fallback to the refusal wording', async () => {
    const { env } = harness(403, PAYLOAD_FORBIDDEN_BODY, 'live')
    const cms = cmsReader(env, requestWithSession())

    const result = await writeDoc(cms, '/api/holdings/1', 'DELETE')

    expect(result.ok).toBe(false)
    expect(result.failure.message).toBe(REFUSAL_FALLBACK)
  })

  it("keeps the caller's own copy when one was passed", async () => {
    const { env } = harness(403, PAYLOAD_FORBIDDEN_BODY, 'live')
    const cms = cmsReader(env, requestWithSession())

    const result = await writeDoc(
      cms,
      '/api/users/7',
      'DELETE',
      undefined,
      'This account cannot be erased from here.',
    )

    expect(result.ok).toBe(false)
    expect(result.failure.message).toBe('This account cannot be erased from here.')
  })

  it('still prefers a message payload wrote itself over any fallback', async () => {
    const { env } = harness(403, OWNER_MESSAGE_BODY, 'live')
    const cms = cmsReader(env, requestWithSession())

    const result = await writeDoc(cms, '/api/holdings/1', 'DELETE')

    expect(result.ok).toBe(false)
    expect(result.failure.message).toBe('Only the owner may archive this.')
  })
})

describe("calendar's action on a refused write", () => {
  it('surfaces a specific CMS message instead of the generic refusal copy', async () => {
    const { env } = harness(403, OWNER_MESSAGE_BODY, 'live')
    const request = new Request('https://app.invalid/calendar', {
      method: 'POST',
      body: new URLSearchParams({ id: '1', done: 'true' }),
      headers: { Cookie: '__Host-payload-token=session-token' },
    })

    const result = await calendarAction({
      request,
      params: {},
      context: contextOf(env),
      url: new URL(request.url),
      pattern: '/calendar',
    })

    expect(result.init?.status).toBe(403)
    expect(result.data.error).toBe('Only the owner may archive this.')
  })

  it('falls back to the refusal copy when the cms gives no specific message', async () => {
    const { env } = harness(403, PAYLOAD_FORBIDDEN_BODY, 'live')
    const request = new Request('https://app.invalid/calendar', {
      method: 'POST',
      body: new URLSearchParams({ id: '1', done: 'true' }),
      headers: { Cookie: '__Host-payload-token=session-token' },
    })

    const result = await calendarAction({
      request,
      params: {},
      context: contextOf(env),
      url: new URL(request.url),
      pattern: '/calendar',
    })

    expect(result.init?.status).toBe(403)
    expect(result.data.error).toBe(REFUSAL_FALLBACK)
  })
})

describe('attachArtifact on a refused write', () => {
  function uploadForm(): FormData {
    const form = new FormData()
    form.set('file', new File(['content'], 'report.pdf', { type: 'application/pdf' }))
    form.set('type', 'annual-report')
    return form
  }

  it('surfaces a specific CMS message instead of the generic refusal copy', async () => {
    const { env } = harness(403, OWNER_MESSAGE_BODY, 'live')
    const cms = cmsReader(env, requestWithSession())

    const refusal = await attachArtifact(cms, '1', uploadForm())

    expect(refusal?.status).toBe(403)
    expect(refusal?.message).toBe('Only the owner may archive this.')
  })

  it('falls back to the refusal copy when the cms gives no specific message', async () => {
    const { env } = harness(403, PAYLOAD_FORBIDDEN_BODY, 'live')
    const cms = cmsReader(env, requestWithSession())

    const refusal = await attachArtifact(cms, '1', uploadForm())

    expect(refusal?.status).toBe(403)
    expect(refusal?.message).toBe(REFUSAL_FALLBACK)
  })

  it('keeps the status of a file the cms turned down, so it does not read as an outage', async () => {
    const body = { errors: [{ message: 'File type text/html is not allowed.' }] }
    const cms = cmsReader(harness(400, body, 'live').env, requestWithSession())

    const refusal = await attachArtifact(cms, '1', uploadForm())

    expect(refusal?.status).toBe(400)
    expect(refusal?.message).toContain('text/html is not allowed')
  })

  it('answers 502 when the cms itself failed', async () => {
    const cms = cmsReader(harness(500, {}, 'live').env, requestWithSession())

    expect((await attachArtifact(cms, '1', uploadForm()))?.status).toBe(502)
  })
})
