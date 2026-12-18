import { getOAuthApi } from '@cloudflare/workers-oauth-provider'
import { MCP_ORIGIN, MCP_URL } from '@portfolio/shared'
import { sealConsentGrant } from '@portfolio/shared/consent-signing'
import { describe, expect, it } from 'vitest'
import provider from '../src/index'
import { providerOptions } from '../src/provider'
import wranglerJsonc from '../wrangler.jsonc?raw'
import { executionContext } from './fakes/bindings'
import { fakeCms, page } from './fakes/cms'
import { APPROVAL, consentEnv, GRANT_SIGNING_KEY } from './fakes/consent'
import { KEY } from './fakes/server'

const ask = (path: string, init?: RequestInit): Promise<Response> =>
  provider.fetch(
    new Request(`${MCP_ORIGIN}${path}`, init),
    consentEnv({ cms: fakeCms(() => page([])) }).env,
    executionContext(),
  )

describe('the OAuth provider in front of the tools', () => {
  it('refuses an unauthenticated call to the MCP route and says how to authenticate', async () => {
    const response = await ask('/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })

    expect(response.status).toBe(401)
    expect(response.headers.get('WWW-Authenticate')).toContain('Bearer')
    expect(response.headers.get('WWW-Authenticate')).toContain(
      `resource_metadata="${MCP_ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
    )
  })

  it('publishes protected-resource metadata naming this server and its two scopes', async () => {
    const response = await ask('/.well-known/oauth-protected-resource')
    const body = (await response.json()) as Record<string, unknown>

    expect(response.status).toBe(200)
    expect(body['resource_name']).toBe('portofoliu')
    expect(body['scopes_supported']).toEqual(['read', 'read-write'])
    expect(body['resource']).toBe('https://mcp.portofoliu.app/mcp')
    expect(body['authorization_servers']).toEqual([MCP_ORIGIN])
    expect(body['bearer_methods_supported']).toEqual(['header'])
    expect(await (await ask('/.well-known/oauth-protected-resource/mcp')).json()).toEqual(body)
  })

  it('publishes an authorization server pointing at this worker, with S256 only', async () => {
    const response = await ask('/.well-known/oauth-authorization-server')
    const body = (await response.json()) as Record<string, unknown>

    expect(body['issuer']).toBe(MCP_ORIGIN)
    expect(body['response_types_supported']).toEqual(['code'])
    expect(body['grant_types_supported']).toEqual(['authorization_code', 'refresh_token'])
    expect(body['scopes_supported']).toEqual(['read', 'read-write'])
    expect(providerOptions.clientIdMetadataDocumentEnabled).toBe(true)
    expect(wranglerJsonc).toMatch(/"compatibility_flags":\s*\[[^\]]*"global_fetch_strictly_public"/)
    expect(body['authorization_endpoint']).toBe(`${MCP_ORIGIN}/authorize`)
    expect(body['token_endpoint']).toBe(`${MCP_ORIGIN}/token`)
    expect(body['registration_endpoint']).toBe(`${MCP_ORIGIN}/register`)
    expect(body['code_challenge_methods_supported']).toEqual(['S256'])
  })

  it.each(['https://claude.ai', 'https://chatgpt.com'])(
    'allows bearer preflight and exposes challenges to %s',
    async (origin) => {
      for (const path of [
        '/mcp',
        '/token',
        '/register',
        '/.well-known/oauth-protected-resource',
        '/.well-known/oauth-authorization-server',
      ]) {
        const response = await ask(path, {
          method: 'OPTIONS',
          headers: {
            origin,
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'authorization,content-type,mcp-protocol-version',
          },
        })
        expect(response.status).toBe(204)
        expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin)
        expect(response.headers.get('Access-Control-Allow-Headers')).toContain('Authorization')
        expect(response.headers.get('Access-Control-Allow-Headers')).toContain('*')
        expect(response.headers.get('Access-Control-Allow-Methods')).toBe('*')
      }
      const challenge = await ask('/mcp', { headers: { origin } })
      expect(challenge.headers.get('Access-Control-Expose-Headers')).toContain('WWW-Authenticate')
    },
  )

  it('hands anything outside the OAuth and MCP routes to the consent handler', async () => {
    const response = await ask('/')

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/plain')
  })
})

describe('the deployed route and the advertised origin', () => {
  const routePatterns = (): readonly string[] => {
    const withoutComments = wranglerJsonc
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('//'))
      .join('\n')
    const config = JSON.parse(withoutComments) as {
      routes?: readonly { readonly pattern: string }[]
    }
    return (config.routes ?? []).map((route) => route.pattern)
  }

  it('serves every route on the host MCP_ORIGIN names', () => {
    const expected = new URL(MCP_ORIGIN).host
    const patterns = routePatterns()

    expect(patterns.length).toBeGreaterThan(0)
    for (const pattern of patterns) {
      expect(pattern).toBe(expected)
    }
  })
})

// RFC 7636 Appendix B example pair.
const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
const challenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
const redirect = 'https://client.example/callback'

const registered = async () => {
  const { env: base, kv } = consentEnv({
    cms: fakeCms(() => ({ body: { key: KEY, doc: { id: 1 } } })),
  })
  const env = { ...base, OAUTH_PROVIDER: getOAuthApi(providerOptions, base) }
  const request = (path: string, init?: RequestInit) =>
    provider.fetch(new Request(MCP_ORIGIN + path, init), env, executionContext())
  const response = await request('/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      redirect_uris: [redirect],
      client_name: 'Demo',
      token_endpoint_auth_method: 'none',
    }),
  })
  const { client_id } = await response.json<{ client_id: string }>()
  const authorize = (params: Record<string, string> = {}) =>
    request(
      '/authorize?' +
        new URLSearchParams({
          client_id,
          redirect_uri: redirect,
          response_type: 'code',
          state: 'opaque',
          scope: 'read-write',
          code_challenge_method: 'S256',
          code_challenge: challenge,
          resource: MCP_URL,
          ...params,
        }),
    )
  const token = (params: Record<string, string>) =>
    request('/token', {
      method: 'POST',
      body: new URLSearchParams({ client_id, ...params }),
    })
  return { authorize, client_id, token, kv, request, registration: response.status }
}

describe('OAuth authorization with a dynamically registered client', () => {
  it('only redirects errors to validated callbacks and refuses other audiences and plain PKCE', async () => {
    const { authorize, kv, registration } = await registered()
    expect(registration).toBe(201)
    const invalid = await authorize({ redirect_uri: 'https://other.example/callback' })
    expect(invalid.status).toBe(400)
    expect(invalid.headers.has('location')).toBe(false)
    for (const [params, code] of [
      [{ resource: MCP_ORIGIN }, 'invalid_target'],
      [{ code_challenge_method: 'plain' }, 'invalid_request'],
    ] as const) {
      const response = await authorize(params)
      expect(response.status).toBe(302)
      const location = new URL(response.headers.get('location') ?? '')
      expect(location.origin + location.pathname).toBe(redirect)
      expect(location.searchParams.get('error')).toBe(code)
      expect(location.searchParams.get('state')).toBe('opaque')
      expect(location.searchParams.get('iss')).toBe(MCP_ORIGIN)
    }
    expect([...kv.store.keys()].some((key) => key.startsWith('mcp-txn:'))).toBe(false)
  })

  it('binds issued and refreshed tokens to the exact resource and approved scope', async () => {
    const { authorize, client_id, token, kv, request } = await registered()
    expect((await authorize()).status).toBe(302)
    const txn =
      [...kv.store.keys()].find((key) => key.startsWith('mcp-txn:'))?.slice('mcp-txn:'.length) ?? ''
    const grant = await sealConsentGrant(
      { approval: APPROVAL, clientId: client_id, scope: 'read-write', userId: 1, txn },
      GRANT_SIGNING_KEY,
      new Date(),
    )
    const callback = await request(`/callback?grant=${encodeURIComponent(grant)}`)
    const code = new URL(callback.headers.get('location') ?? '').searchParams.get('code') ?? ''
    const exchange = {
      grant_type: 'authorization_code',
      redirect_uri: redirect,
      code,
      code_verifier: verifier,
    }
    expect(await (await token({ ...exchange, resource: MCP_ORIGIN })).json()).toMatchObject({
      error: 'invalid_target',
    })
    const issued = await (await token({ ...exchange, resource: MCP_URL, scope: 'other' })).json<{
      resource: string
      scope: string
      refresh_token: string
    }>()
    expect(issued).toMatchObject({ resource: MCP_URL, scope: 'read-write' })
    const refresh = { grant_type: 'refresh_token', refresh_token: issued.refresh_token }
    expect(await (await token({ ...refresh, resource: MCP_ORIGIN })).json()).toMatchObject({
      error: 'invalid_target',
    })
    expect(await (await token(refresh)).json()).toMatchObject({
      resource: MCP_URL,
      scope: 'read-write',
    })
  })

  it('falls back to the approved read scope when a client requests read-write at /token', async () => {
    const { authorize, client_id, token, kv, request } = await registered()
    expect((await authorize({ scope: 'read' })).status).toBe(302)
    const txn =
      [...kv.store.keys()].find((key) => key.startsWith('mcp-txn:'))?.slice('mcp-txn:'.length) ?? ''
    const grant = await sealConsentGrant(
      { approval: APPROVAL, clientId: client_id, scope: 'read', userId: 1, txn },
      GRANT_SIGNING_KEY,
      new Date(),
    )
    const callback = await request(`/callback?grant=${encodeURIComponent(grant)}`)
    const code = new URL(callback.headers.get('location') ?? '').searchParams.get('code') ?? ''
    const issued = await (
      await token({
        grant_type: 'authorization_code',
        redirect_uri: redirect,
        code,
        code_verifier: verifier,
        resource: MCP_URL,
        scope: 'read-write',
      })
    ).json<{ resource: string; scope: string }>()
    expect(issued).toMatchObject({ resource: MCP_URL, scope: 'read' })
  })

  it('rejects confidential clients that omit PKCE at /authorize', async () => {
    const { env: base, kv } = consentEnv({
      cms: fakeCms(() => ({ body: { key: KEY, doc: { id: 1 } } })),
    })
    const env = { ...base, OAUTH_PROVIDER: getOAuthApi(providerOptions, base) }
    const request = (path: string, init?: RequestInit) =>
      provider.fetch(new Request(MCP_ORIGIN + path, init), env, executionContext())
    const reg = await request('/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        redirect_uris: [redirect],
        client_name: 'Confidential Client',
        token_endpoint_auth_method: 'client_secret_post',
      }),
    })
    expect(reg.status).toBe(201)
    const { client_id } = await reg.json<{ client_id: string }>()
    const auth = await request(
      '/authorize?' +
        new URLSearchParams({
          client_id,
          redirect_uri: redirect,
          response_type: 'code',
          state: 'opaque',
          scope: 'read',
          resource: MCP_URL,
        }),
    )
    expect(auth.status).toBe(302)
    const location = new URL(auth.headers.get('location') ?? '')
    expect(location.origin + location.pathname).toBe(redirect)
    expect(location.searchParams.get('error')).toBe('invalid_request')
    expect([...kv.store.keys()].some((key) => key.startsWith('mcp-txn:'))).toBe(false)
  })
})

describe('dynamic client registration hardening', () => {
  it('rejects custom schemes, plaintext non-loopback http, IP literals and fragments at /register', async () => {
    for (const badUri of [
      'customapp://claude.ai/cb',
      'http://client.example/cb',
      'https://192.168.1.5/cb',
      Object.assign(new URL('https://client.example/cb'), { username: 'u', password: 'p' }).href,
      'https://client.example/cb#frag',
    ]) {
      const { env: base, kv } = consentEnv({ cms: fakeCms(() => page([])) })
      const response = await provider.fetch(
        new Request(`${MCP_ORIGIN}/register`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            redirect_uris: [badUri],
            client_name: 'Bad Client',
            token_endpoint_auth_method: 'none',
          }),
        }),
        base,
        executionContext(),
      )

      expect(response.status, badUri).toBe(400)
      expect(kv.puts, badUri).toEqual([])
    }
  })

  it('strips unknown metadata and bounds client_name before storing in KV', async () => {
    const { env: base, kv } = consentEnv({ cms: fakeCms(() => page([])) })
    const response = await provider.fetch(
      new Request(`${MCP_ORIGIN}/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          redirect_uris: [redirect],
          client_name: `${'A'.repeat(250)}\nignored`,
          token_endpoint_auth_method: 'none',
          'client_name#en': 'HUGE'.repeat(100),
          unknown_blob: 'Z'.repeat(2000),
        }),
      }),
      base,
      executionContext(),
    )

    expect(response.status).toBe(201)
    const storedRaw = [...kv.store.entries()].find(([key]) => key.startsWith('client:'))?.[1] ?? ''
    const stored = JSON.parse(storedRaw) as Record<string, unknown>

    expect(String(stored['clientName']).length).toBeLessThanOrEqual(120)
    expect(stored['i18n']).toBeUndefined()
    expect(storedRaw).not.toContain('unknown_blob')
  })

  it('rejects /register payloads over 16 KiB with 413 via both Content-Length and streamed body', async () => {
    const { env: base, kv } = consentEnv({ cms: fakeCms(() => page([])) })
    const oversized = JSON.stringify({
      redirect_uris: [redirect],
      client_name: 'Oversized',
      padding: 'X'.repeat(17 * 1024),
    })

    const declared = await provider.fetch(
      new Request(`${MCP_ORIGIN}/register`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': String(oversized.length),
          origin: 'https://claude.ai',
        },
        body: oversized,
      }),
      base,
      executionContext(),
    )

    expect(declared.status).toBe(413)
    expect(declared.headers.get('Access-Control-Allow-Origin')).toBe('https://claude.ai')

    const streamedBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(oversized))
        controller.close()
      },
    })
    const streamed = await provider.fetch(
      new Request(`${MCP_ORIGIN}/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: streamedBody,
      }),
      base,
      executionContext(),
    )

    expect(streamed.status).toBe(413)
    expect(kv.puts).toEqual([])
  })

  it('serves /.well-known/openai-apps-challenge when OPENAI_APPS_CHALLENGE is configured and 404 otherwise', async () => {
    const { env: base } = consentEnv({ cms: fakeCms(() => page([])) })

    const missing = await provider.fetch(
      new Request(`${MCP_ORIGIN}/.well-known/openai-apps-challenge`),
      base,
      executionContext(),
    )

    expect(missing.status).toBe(404)

    const configured = await provider.fetch(
      new Request(`${MCP_ORIGIN}/.well-known/openai-apps-challenge`),
      { ...base, OPENAI_APPS_CHALLENGE: 'openai-challenge-token-example' } as Env,
      executionContext(),
    )

    expect(configured.status).toBe(200)
    expect(configured.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(configured.headers.get('cache-control')).toBe('no-store')
    expect(await configured.text()).toBe('openai-challenge-token-example')
  })
})
