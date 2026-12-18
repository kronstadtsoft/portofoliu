import { CimdFetchError } from '@cloudflare/workers-oauth-provider'
import { MCP_ORIGIN, sealConsentDecline } from '@portfolio/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GrantErasure } from '../src/erasure'
import entry from '../src/index'
import { mcpHandler } from '../src/server'
import { executionContext } from './fakes/bindings'
import { fakeCms, page, type Reply } from './fakes/cms'
import { authorize, CLIENT_ID, consentEnv, declineAt, REQUEST_SECRET, txnOf } from './fakes/consent'
import { KEY } from './fakes/server'

const UNAUTHORIZED = 401

const FORBIDDEN = 403

const OWNER = '7'

const GRANT_ID = 'g1'

const KEY_ID = 12

afterEach(() => {
  vi.restoreAllMocks()
})

const declined = (txn: string, clientId = CLIENT_ID, secret = REQUEST_SECRET): Promise<string> =>
  sealConsentDecline({ clientId, txn }, secret, new Date())

describe('declining on the consent screen', () => {
  it('sends the client access_denied with its state and the issuer, as RFC 6749 asks', async () => {
    const { env, kv } = consentEnv({ asked: { state: 'opaque-state' } })
    await authorize(env)

    const response = await declineAt(env, await declined(txnOf(kv)))
    const back = new URL(response.headers.get('location') ?? '')

    expect(response.status).toBe(302)
    expect(`${back.origin}${back.pathname}`).toBe('https://client.example/callback')
    expect(back.searchParams.get('error')).toBe('access_denied')
    expect(back.searchParams.get('state')).toBe('opaque-state')
    expect(back.searchParams.get('iss')).toBe(MCP_ORIGIN)
    expect(kv.store.size).toBe(0)
  })

  it('answers a decline once, and mints nothing on the way', async () => {
    const { env, kv, cms, provider } = consentEnv()
    await authorize(env)
    const sealed = await declined(txnOf(kv))

    await declineAt(env, sealed)
    const second = await declineAt(env, sealed)

    expect(second.status).toBe(FORBIDDEN)
    expect(cms.calls).toHaveLength(0)
    expect(provider.completed).toHaveLength(0)
  })

  it('refuses a decline the web app did not seal, or one for another client', async () => {
    const { env, kv } = consentEnv()
    await authorize(env)
    const txn = txnOf(kv)

    const forged = await declineAt(env, await declined(txn, CLIENT_ID, 'another-secret'))
    const elsewhere = await declineAt(env, await declined(txn, 'another-client'))

    expect(forged.status).toBe(FORBIDDEN)
    expect(elsewhere.status).toBe(FORBIDDEN)
  })
})

describe('a client id whose metadata document cannot be fetched', () => {
  it('is a 400 at warning level, not a logged fault', async () => {
    const { env } = consentEnv()
    env.OAUTH_PROVIDER.parseAuthRequest = () =>
      Promise.reject(new CimdFetchError('https://client.invalid/meta.json', new Error('HTTP 404')))
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    const response = await authorize(env)

    expect(response.status).toBe(400)
    expect(errors).not.toHaveBeenCalled()
    expect(warnings).toHaveBeenCalled()
  })
})

const toolCall = (name: string): Request =>
  new Request(`${MCP_ORIGIN}/mcp`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${OWNER}:${GRANT_ID}:secret`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2026-07-28',
      'Mcp-Method': 'tools/call',
      'Mcp-Name': name,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name,
        arguments: {},
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })

const calling = (answer: (path: string) => Reply) => {
  const revoked: string[] = []
  const cms = fakeCms((call) => answer(call.path))
  const env = {
    CMS: cms.fetcher,
    OAUTH_PROVIDER: {
      revokeGrant: (grantId: string, userId: string) => {
        revoked.push(`${userId}:${grantId}`)
        return Promise.resolve()
      },
    },
  } as unknown as Env

  return {
    cms,
    revoked,
    run: (name: string) =>
      mcpHandler.fetch(
        toolCall(name),
        env,
        executionContext({ key: KEY, keyId: KEY_ID, scope: 'read' }),
      ),
  }
}

describe('a connection whose key the member removed', () => {
  it('answers HTTP 401 with a challenge, and ends the grant, when the CMS no longer knows the key', async () => {
    const { revoked, run } = calling(() => ({ status: UNAUTHORIZED, body: {} }))

    const response = await run('portfolio_summary')

    expect(response.status).toBe(UNAUTHORIZED)
    expect(response.headers.get('www-authenticate')).toContain('error="invalid_token"')
    expect(response.headers.get('www-authenticate')).toContain('resource_metadata=')
    expect(revoked).toEqual([`${OWNER}:${GRANT_ID}`])
  })

  it('reads a 403 as an ordinary refusal, never as a dead key', async () => {
    const { cms, revoked, run } = calling(() => ({ status: FORBIDDEN, body: {} }))

    expect((await run('list_accounts')).status).toBe(200)
    expect(revoked).toEqual([])
    expect(cms.calls.map((call) => call.path)).not.toContain('/api/users/me')
  })

  it('leaves a working key alone', async () => {
    const { revoked, run } = calling(() => page([]))

    expect((await run('list_accounts')).status).toBe(200)
    expect(revoked).toEqual([])
  })
})

const grantRow = (keyId: number): string =>
  JSON.stringify({
    id: `g${keyId}`,
    clientId: CLIENT_ID,
    userId: OWNER,
    scope: ['read'],
    metadata: { label: 'Claude', keyId },
    encryptedProps: 'sealed',
    createdAt: 1_760_000_000,
  })

describe('removing a key in Settings', () => {
  it('revokes the grant that carried that key and no other', async () => {
    const { env, kv } = consentEnv()
    kv.store.set(`grant:${OWNER}:g${KEY_ID}`, grantRow(KEY_ID))
    kv.store.set(`grant:${OWNER}:g13`, grantRow(13))

    const revoked = await new GrantErasure(executionContext(), env).revokeKeyGrants(OWNER, KEY_ID)

    expect(revoked).toBe(1)
    expect([...kv.store.keys()]).toEqual([`grant:${OWNER}:g13`])
  })

  it('finds that grant however many other grants the member holds', async () => {
    const { env, kv } = consentEnv()
    for (let index = 0; index < 1200; index += 1) {
      kv.store.set(`grant:${OWNER}:a${String(index).padStart(4, '0')}`, grantRow(100 + index))
    }
    kv.store.set(`grant:${OWNER}:g${KEY_ID}`, grantRow(KEY_ID))

    const revoked = await new GrantErasure(executionContext(), env).revokeKeyGrants(OWNER, KEY_ID)

    expect(revoked).toBe(1)
    expect(kv.store.has(`grant:${OWNER}:g${KEY_ID}`)).toBe(false)
    expect(kv.store.size).toBe(1200)
  })
})

describe('a client revoking its own refresh token', () => {
  const revocation = (token: string): Request =>
    new Request(`${MCP_ORIGIN}/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token, client_id: CLIENT_ID }).toString(),
    })

  const registered = (kv: { store: Map<string, string> }): void => {
    kv.store.set(
      `client:${CLIENT_ID}`,
      JSON.stringify({
        clientId: CLIENT_ID,
        tokenEndpointAuthMethod: 'none',
        redirectUris: ['https://client.example/callback'],
      }),
    )
  }

  // A grant whose refresh token is `token`, so the provider's own revocation removes it.
  const revocable = async (kv: { store: Map<string, string> }, token: string): Promise<void> => {
    const hashed = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))),
      (byte) => byte.toString(16).padStart(2, '0'),
    ).join('')
    registered(kv)
    kv.store.set(
      `grant:${OWNER}:g${KEY_ID}`,
      JSON.stringify({ ...JSON.parse(grantRow(KEY_ID)), refreshTokenId: hashed }),
    )
  }

  const retired = [
    ['/api/api-keys/retire', { clientId: CLIENT_ID, keyId: KEY_ID, userId: Number(OWNER) }],
  ]

  it('retires the key that connection held, naming the member, the key and the client', async () => {
    const cms = fakeCms(() => ({ status: 204 }))
    const { env, kv } = consentEnv({ cms })
    const refreshToken = `${OWNER}:g${KEY_ID}:refresh-secret`
    await revocable(kv, refreshToken)

    const response = await entry.fetch(revocation(refreshToken), env, executionContext())

    expect(response.status).toBe(200)
    expect(cms.calls.map((call) => [call.path, call.body])).toEqual(retired)
  })

  it('retires the key of a grant that sorts past the first page of the member’s grants', async () => {
    const cms = fakeCms(() => ({ status: 204 }))
    const { env, kv } = consentEnv({ cms })
    for (let index = 0; index < 150; index += 1) {
      kv.store.set(`grant:${OWNER}:a${String(index).padStart(3, '0')}`, grantRow(100 + index))
    }
    const refreshToken = `${OWNER}:g${KEY_ID}:refresh-secret`
    await revocable(kv, refreshToken)

    await entry.fetch(revocation(refreshToken), env, executionContext())

    expect(cms.calls.map((call) => [call.path, call.body])).toEqual(retired)
  })

  it('retires the key of a grant a lagging listing does not show yet', async () => {
    const cms = fakeCms(() => ({ status: 204 }))
    const { env, kv } = consentEnv({ cms })
    const refreshToken = `${OWNER}:g${KEY_ID}:refresh-secret`
    await revocable(kv, refreshToken)
    const store = env.OAUTH_KV
    const lagging = {
      get: store.get.bind(store),
      put: store.put.bind(store),
      delete: store.delete.bind(store),
      list: async (asked?: KVNamespaceListOptions) => {
        const listed = await store.list(asked)
        return { ...listed, keys: listed.keys.filter((key) => !key.name.startsWith('grant:')) }
      },
    } as unknown as KVNamespace

    await entry.fetch(revocation(refreshToken), { ...env, OAUTH_KV: lagging }, executionContext())

    expect(cms.calls.map((call) => [call.path, call.body])).toEqual(retired)
  })

  it('retires nothing while the grant still stands', async () => {
    const cms = fakeCms(() => ({ status: 204 }))
    const { env, kv } = consentEnv({ cms })
    kv.store.set(`grant:${OWNER}:g${KEY_ID}`, grantRow(KEY_ID))
    registered(kv)

    await entry.fetch(revocation(`${OWNER}:g${KEY_ID}:not-its-token`), env, executionContext())

    expect(cms.calls).toHaveLength(0)
  })
})
