import type { AuthRequest } from '@cloudflare/workers-oauth-provider'
import { WEB_ORIGIN } from '@portfolio/shared'
import { sealConsentGrant } from '@portfolio/shared/consent-signing'
import { describe, expect, it } from 'vitest'
import { REDIRECT_BACK } from './fakes/bindings'
import { fakeCms } from './fakes/cms'
import {
  APPROVAL,
  askedBy,
  at,
  authorize,
  CLIENT_ID,
  callback,
  consentEnv,
  GRANT_SIGNING_KEY,
  IMPOSTOR_SIGNING_KEY,
  MCP_FRONT_DOOR_SECRET,
  txnOf,
} from './fakes/consent'

const MINTED_KEY = `pat_${'a'.repeat(43)}`

const USER_ID = 7

const KEY_ID = 12

const mintingCms = () => fakeCms(() => ({ body: { doc: { id: KEY_ID }, key: MINTED_KEY } }))

const staged = (scope: readonly string[]) =>
  consentEnv({ asked: { scope: [...scope] }, cms: mintingCms() })

describe('GET /authorize', () => {
  it('stashes the auth request under a fresh transaction and sends the browser to the web app', async () => {
    const { env, kv } = staged(['read'])
    const response = await authorize(env)
    const location = new URL(response.headers.get('location') ?? '')

    expect(response.status).toBe(302)
    expect(location.origin).toBe(WEB_ORIGIN)
    expect(location.pathname).toBe('/connect')
    expect(kv.store.size).toBe(1)
    expect([...kv.store.keys()][0]).toMatch(/^mcp-txn:/)
  })

  it('seals the client name, the destination, the asked scope and the transaction', async () => {
    const { env, kv } = staged(['read'])
    const ask = await askedBy(env)

    expect(ask).toEqual({
      clientId: CLIENT_ID,
      clientName: 'Claude Desktop',
      redirectHost: 'https://client.example',
      scope: 'read',
      txn: txnOf(kv),
    })
  })

  it('reads read-write straight off the OAuth scopes, with no translation layer', async () => {
    const { env } = staged(['read', 'read-write'])

    expect((await askedBy(env))?.scope).toBe('read-write')
  })

  it('falls back to read when the client asked for nothing this server understands', async () => {
    const { env } = staged(['profile'])

    expect((await askedBy(env))?.scope).toBe('read')
  })

  it('refuses without naming its own configuration when the request secret is unset', async () => {
    const { env } = consentEnv({ requestSecret: '' })
    const response = await at(env, '/authorize')
    const body = await response.text()

    expect(response.status).toBe(500)
    expect(body).not.toContain('MCP_CONSENT_REQUEST_SECRET')
    expect(body).not.toContain('MCP_GRANT_PUBLIC_KEY')
    expect(body).not.toContain('MCP_FRONT_DOOR_SECRET')
    expect(body).not.toContain('SIGNUP_SECRET')
    expect(body).toContain('nothing was connected')
  })

  it('requires S256 PKCE unconditionally, even for confidential clients', async () => {
    for (const asked of [
      { codeChallenge: undefined, codeChallengeMethod: undefined },
      { codeChallenge: '', codeChallengeMethod: 'S256' },
      { codeChallenge: 'challenge', codeChallengeMethod: 'plain' },
    ] as unknown as readonly Partial<AuthRequest>[]) {
      const { env, kv } = consentEnv({
        asked,
        client: {
          clientId: CLIENT_ID,
          clientName: 'Confidential App',
          redirectUris: ['https://client.example/callback'],
          tokenEndpointAuthMethod: 'client_secret_post',
        },
      })
      const response = await authorize(env)

      expect(response.status).toBe(302)
      const location = new URL(response.headers.get('location') ?? '')
      expect(location.origin + location.pathname).toBe('https://client.example/callback')
      expect(location.searchParams.get('error')).toBe('invalid_request')
      expect(location.searchParams.get('error_description')).toContain('PKCE')
      expect(kv.store.size).toBe(0)
    }
  })
})

describe('GET /callback', () => {
  const approve = (txn: string, scope: 'read' | 'read-write' = 'read') =>
    sealConsentGrant(
      { approval: APPROVAL, clientId: CLIENT_ID, scope, txn, userId: USER_ID },
      GRANT_SIGNING_KEY,
      new Date(),
    )

  it('mints a key over the front door and completes the authorization with it', async () => {
    const { env, kv, provider, cms } = staged(['read'])

    await authorize(env)

    const response = await callback(env, await approve(txnOf(kv)))
    const [grantCall] = cms.calls

    expect(grantCall?.method).toBe('POST')
    expect(grantCall?.path).toBe('/api/api-keys/grant')
    expect(grantCall?.frontDoor).toBe(MCP_FRONT_DOOR_SECRET)
    expect(grantCall?.body).toMatchObject({ label: 'Claude Desktop' })
    expect(provider.completed[0]).toMatchObject({
      userId: String(USER_ID),
      scope: ['read'],
      props: { key: MINTED_KEY, keyId: KEY_ID, scope: 'read' },
    })
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe(REDIRECT_BACK)
  })

  it('hands the sealed grant on to the CMS so it can verify the signature itself', async () => {
    const { env, kv, cms } = staged(['read'])

    await authorize(env)

    const sealed = await approve(txnOf(kv))

    await callback(env, sealed)

    expect(cms.calls[0]?.body).toMatchObject({ grant: sealed })
  })

  it('consumes the transaction, so the same approval cannot be replayed', async () => {
    const { env, kv, provider, cms } = staged(['read'])

    await authorize(env)

    const sealed = await approve(txnOf(kv))
    const first = await callback(env, sealed)
    const second = await callback(env, sealed)

    expect(first.status).toBe(302)
    expect(second.status).toBe(403)
    expect(await second.text()).toContain('exactly once')
    expect(cms.calls).toHaveLength(1)
    expect(provider.completed).toHaveLength(1)
    expect(kv.store.size).toBe(0)
  })

  it('deletes the transaction before it spends anything on the CMS', async () => {
    const openWhenMinting: boolean[] = []
    const { env, kv } = consentEnv({
      asked: { scope: ['read'] },
      cms: fakeCms(() => {
        openWhenMinting.push([...kv.store.keys()].some((key) => key.startsWith('mcp-txn:')))
        return { body: { doc: { id: KEY_ID }, key: MINTED_KEY } }
      }),
    })

    await authorize(env)
    await callback(env, await approve(txnOf(kv)))

    expect(openWhenMinting).toEqual([false])
  })

  it('refuses a grant signed by another private key and touches neither KV nor the CMS', async () => {
    const { env, kv, cms } = staged(['read'])

    await authorize(env)

    const forged = await sealConsentGrant(
      { approval: APPROVAL, clientId: CLIENT_ID, scope: 'read-write', txn: txnOf(kv), userId: 99 },
      IMPOSTOR_SIGNING_KEY,
      new Date(),
    )
    const response = await callback(env, forged)

    expect(response.status).toBe(403)
    expect(cms.calls).toHaveLength(0)
    expect(kv.store.size).toBe(1)
  })

  it('checks the approved client and permission before minting a key', async () => {
    for (const [clientId, scope] of [
      ['another-client', 'read'],
      [CLIENT_ID, 'read-write'],
    ] as const) {
      const { env, kv, cms } = staged(['read'])
      await authorize(env)
      const grant = await sealConsentGrant(
        { approval: APPROVAL, clientId, scope, txn: txnOf(kv), userId: USER_ID },
        GRANT_SIGNING_KEY,
        new Date(),
      )
      expect((await callback(env, grant)).status).toBe(403)
      expect(cms.calls).toHaveLength(0)
    }
  })

  it('refuses a grant that names a transaction this server never opened', async () => {
    const { env, cms } = staged(['read'])
    const response = await callback(env, await approve('never-issued'))

    expect(response.status).toBe(403)
    expect(cms.calls).toHaveLength(0)
  })

  it('refuses a callback carrying no approval at all', async () => {
    const { env } = staged(['read'])

    expect((await at(env, '/callback')).status).toBe(400)
  })

  it('refuses a signature of the wrong length as an approval, not as a fault', async () => {
    const { env, kv, cms } = staged(['read'])

    await authorize(env)

    const response = await callback(env, 'abc.deadbeef')

    expect(response.status).toBe(403)
    expect(await response.text()).toContain('not valid any more')
    expect(cms.calls).toHaveLength(0)
    expect(kv.store.size).toBe(1)
  })

  it('refuses without naming its own configuration when the public key is unset', async () => {
    const { env, kv, cms } = consentEnv({ cms: mintingCms(), publicKey: '' })

    await authorize(env)

    const response = await callback(env, await approve(txnOf(kv)))
    const body = await response.text()

    expect(response.status).toBe(500)
    expect(body).not.toContain('MCP_GRANT_PUBLIC_KEY')
    expect(body).not.toContain('MCP_CONSENT_REQUEST_SECRET')
    expect(body).not.toContain('MCP_FRONT_DOOR_SECRET')
    expect(body).not.toContain('SIGNUP_SECRET')
    expect(body).toContain('nothing was connected')
    expect(cms.calls).toHaveLength(0)
    expect(kv.store.size).toBe(1)
  })

  it('carries the approved scope, not the asked one, into the grant props', async () => {
    const { env, kv, provider } = staged(['read', 'read-write'])

    await authorize(env)
    await callback(env, await approve(txnOf(kv), 'read'))

    expect(provider.completed[0]?.props['scope']).toBe('read')
  })
})

describe('GET /', () => {
  it('says what the server is, in plain text', async () => {
    const { env } = staged(['read'])
    const response = await at(env, '/')
    const body = await response.text()

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/plain')
    expect(body).toContain('moves money')
    expect(body).toContain(WEB_ORIGIN)
  })

  it('names the commit it was deployed from on /version', async () => {
    const { env } = staged(['read'])
    const response = await at({ ...env, DEPLOYED_COMMIT: 'abc1234' }, '/version')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ commit: 'abc1234' })
  })

  it('answers /version with a null commit when the deploy did not stamp one', async () => {
    const { env } = staged(['read'])

    expect(await (await at(env, '/version')).json()).toEqual({ commit: null })
  })

  it('answers anything else with a plain 404', async () => {
    const { env } = staged(['read'])

    expect((await at(env, '/admin')).status).toBe(404)
  })
})
