import { MCP_ORIGIN } from '@portfolio/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../src/index'
import { CLIENT_REGISTRATION_TTL_SECONDS } from '../src/provider'
import { brokenLimiter, executionContext, fakeLimiter } from './fakes/bindings'
import { fakeCms, page } from './fakes/cms'
import { consentEnv } from './fakes/consent'

const CLIENT_IP = '203.0.113.9'

const REGISTRATION = JSON.stringify({
  redirect_uris: ['https://client.example/callback'],
  client_name: 'Claude Desktop',
  token_endpoint_auth_method: 'none',
})

const staged = () => consentEnv({ cms: fakeCms(() => page([])) })

const ask = (env: Env, path: string, init: RequestInit = {}): Promise<Response> =>
  worker.fetch(
    new Request(`${MCP_ORIGIN}${path}`, {
      ...init,
      headers: { 'CF-Connecting-IP': CLIENT_IP, ...(init.headers ?? {}) },
    }),
    env,
    executionContext(),
  )

const register = (env: Env): Promise<Response> =>
  ask(env, '/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: REGISTRATION,
  })

const withLimiters = (onRegister?: RateLimit, onAuthorize?: RateLimit, onToken?: RateLimit) => {
  const { env, kv } = staged()

  return {
    kv,
    env: {
      ...env,
      PUBLIC_REGISTER_LIMITER: onRegister,
      PUBLIC_AUTHORIZE_LIMITER: onAuthorize,
      PUBLIC_TOKEN_LIMITER: onToken,
    } as unknown as Env,
  }
}

describe('the per-address limiter in front of the unauthenticated endpoints', () => {
  it('refuses a registration over the limit with 429 and a Retry-After the client can obey', async () => {
    const spent = fakeLimiter(false)
    const { env } = withLimiters(spent.limiter)
    const response = await register(env)

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('60')
    expect(spent.keys).toEqual([`register:${CLIENT_IP}`])
  })

  it('keeps preflight free and exposes registration retry timing to browser clients', async () => {
    const spent = fakeLimiter(false)
    const { env } = withLimiters(spent.limiter)
    const origin = 'https://claude.ai'
    const options = await ask(env, '/register', { method: 'OPTIONS', headers: { origin } })
    expect(options.status).toBe(204)
    expect(spent.keys).toEqual([])
    const refused = await ask(env, '/register', { method: 'POST', headers: { origin } })
    expect(refused.status).toBe(429)
    expect(refused.headers.get('Access-Control-Allow-Origin')).toBe(origin)
    expect(refused.headers.get('Access-Control-Expose-Headers')).toContain('Retry-After')
  })

  it('answers a refused registration in the JSON shape a DCR client parses', async () => {
    const { env } = withLimiters(fakeLimiter(false).limiter)
    const response = await register(env)
    const body = (await response.json()) as Record<string, unknown>

    expect(response.headers.get('content-type')).toContain('application/json')
    expect(body['error']).toBe('temporarily_unavailable')
  })

  it('writes nothing to KV when a registration is refused', async () => {
    const { env, kv } = withLimiters(fakeLimiter(false).limiter)

    await register(env)

    expect(kv.puts).toEqual([])
  })

  it('refuses an authorize over the limit with 429 in prose, since a browser reads it', async () => {
    const spent = fakeLimiter(false)
    const { env, kv } = withLimiters(undefined, spent.limiter)
    const response = await ask(env, '/authorize?client_id=client-1')

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('60')
    expect(response.headers.get('content-type')).toContain('text/plain')
    expect(spent.keys).toEqual([`authorize:${CLIENT_IP}`])
    expect(kv.puts).toEqual([])
  })

  it('counts registrations and authorizations in separate buckets', async () => {
    const registrations = fakeLimiter(true)
    const authorizations = fakeLimiter(true)
    const { env } = withLimiters(registrations.limiter, authorizations.limiter)

    await register(env)
    await ask(env, '/authorize?client_id=client-1')

    expect(registrations.keys).toEqual([`register:${CLIENT_IP}`])
    expect(authorizations.keys).toEqual([`authorize:${CLIENT_IP}`])
  })

  it('counts every address of one IPv6 /64 as one client', async () => {
    const registrations = fakeLimiter(true)
    const { env } = withLimiters(registrations.limiter)
    const from = (client: string) =>
      ask(env, '/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'CF-Connecting-IP': client },
        body: REGISTRATION,
      })

    await from('2001:db8:3:4::1')
    await from('2001:db8:3:4:9:8:7:6')

    expect(registrations.keys).toEqual(['register:2001:db8:3:4::/64', 'register:2001:db8:3:4::/64'])
  })

  it('lets a first connection through rather than metering it away', async () => {
    const allowed = fakeLimiter(true)
    const { env } = withLimiters(allowed.limiter)
    const response = await register(env)

    expect(response.status).toBe(201)
  })

  it('rate-limits /token with JSON 429 and CORS headers using its dedicated token limiter', async () => {
    const spent = fakeLimiter(false)
    const { env } = withLimiters(undefined, undefined, spent.limiter)
    const origin = 'https://claude.ai'
    const options = await ask(env, '/token', { method: 'OPTIONS', headers: { origin } })
    expect(options.status).toBe(204)
    expect(spent.keys).toEqual([])

    const refused = await ask(env, '/token', { method: 'POST', headers: { origin } })
    const body = (await refused.json()) as Record<string, unknown>

    expect(refused.status).toBe(429)
    expect(refused.headers.get('Retry-After')).toBe('60')
    expect(refused.headers.get('content-type')).toContain('application/json')
    expect(refused.headers.get('Access-Control-Allow-Origin')).toBe(origin)
    expect(refused.headers.get('Access-Control-Expose-Headers')).toContain('Retry-After')
    expect(body['error']).toBe('temporarily_unavailable')
    expect(spent.keys).toEqual([`token:${CLIENT_IP}`])
  })

  it('rate-limits /callback with plain-text 429 using a distinct callback key prefix', async () => {
    const spent = fakeLimiter(false)
    const { env } = withLimiters(undefined, spent.limiter)
    const response = await ask(env, '/callback?grant=abc')

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('60')
    expect(response.headers.get('content-type')).toContain('text/plain')
    expect(spent.keys).toEqual([`callback:${CLIENT_IP}`])
  })

  it('leaves the /mcp route to the provider and the key limiters behind it', async () => {
    const registrations = fakeLimiter(false)
    const authorizations = fakeLimiter(false)
    const { env } = withLimiters(registrations.limiter, authorizations.limiter)
    const response = await ask(env, '/mcp', { method: 'POST' })

    expect(response.status).toBe(401)
    expect(registrations.keys).toEqual([])
    expect(authorizations.keys).toEqual([])
  })

  it('does not meter a caller with no CF-Connecting-IP, which is not the public internet', async () => {
    const spent = fakeLimiter(false)
    const { env } = withLimiters(spent.limiter)
    const response = await registerAnonymously(env)

    expect(response.status).toBe(201)
    expect(spent.keys).toEqual([])
  })

  it('fails open when the limiter binding throws, as apps/cms does', async () => {
    const { env } = withLimiters(brokenLimiter())
    const response = await register(env)

    expect(response.status).toBe(201)
  })
})

interface LogLine {
  readonly level?: string
  readonly service?: string
  readonly msg?: string
  readonly err?: string
}

const registerAnonymously = (env: Env): Promise<Response> =>
  worker.fetch(
    new Request(`${MCP_ORIGIN}/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: REGISTRATION,
    }),
    env,
    executionContext(),
  )

describe('what an unmetered request leaves behind for whoever has to notice it', () => {
  // On `console.error`, not `console.log`. This worker samples at 1.0, but apps/web ingests
  // 1% and apps/cms 5% of non-error records, so the channel is what keeps the line.
  const captured = (): LogLine[] => {
    const lines: LogLine[] = []

    vi.spyOn(console, 'error').mockImplementation((written: string) => {
      lines.push(JSON.parse(written) as LogLine)
    })

    return lines
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('names the binding the worker was deployed without, at error severity, under its service', async () => {
    const lines = captured()
    const { env } = withLimiters()
    const response = await register(env)

    expect(response.status).toBe(201)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ level: 'error', service: 'portfolio-mcp' })
    expect(lines[0]?.msg).toContain('PUBLIC_REGISTER_LIMITER')
  })

  it('reports the authorize binding under its own name, not the register one', async () => {
    const lines = captured()
    const { env } = withLimiters(fakeLimiter(true).limiter)

    await ask(env, '/authorize?client_id=client-1')

    expect(lines[0]?.msg).toContain('PUBLIC_AUTHORIZE_LIMITER')
  })

  it('carries the cause when the binding was there and refused to answer', async () => {
    const lines = captured()
    const { env } = withLimiters(brokenLimiter())

    await register(env)

    expect(lines).toHaveLength(1)
    expect(lines[0]?.err).toBe('the rate limit binding is unavailable')
  })

  it('says nothing about a caller with no CF-Connecting-IP, which was never public traffic', async () => {
    const lines = captured()
    const { env } = withLimiters()

    await registerAnonymously(env)

    expect(lines).toEqual([])
  })
})

describe('the lifetime of a dynamic client registration', () => {
  it('reaches KV as an expiry on the client entry rather than leaving it forever', async () => {
    const { env, kv } = withLimiters()

    await register(env)

    const client = kv.puts.filter((put) => put.key.startsWith('client:'))

    expect(client).toHaveLength(1)
    expect(client[0]?.expirationTtl).toBe(CLIENT_REGISTRATION_TTL_SECONDS)
  })
})
