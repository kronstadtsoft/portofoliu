import { bytesFromBase64 } from '@portfolio/shared'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { rejectCrossOrigin } from '../app/lib/guard.server'
import {
  clearJwksCache,
  openAppleRevocationToken,
  openSocialState,
  revokeAppleTokens,
  sealAppleRevocationToken,
  sealSocialState,
  signAppleClientSecret,
  socialProvidersOf,
  verifyOidcIdToken,
} from '../app/lib/social-auth.server'
import { appleKey, KID, type OidcSigner, oidcSigner, withClaims } from './oidc'

const SECRET = 'test-social-auth-secret-32-bytes!'

beforeEach(() => {
  clearJwksCache()
})

describe('social OAuth state & Apple revocation token sealing', () => {
  it('round-trips sealed OAuth state and rejects wrong provider, expiry, and tampering', async () => {
    const now = new Date('2026-12-21T10:00:00.000Z')
    const sealed = await sealSocialState(
      SECRET,
      {
        provider: 'google',
        nonce: 'nonce-123',
        verifier: 'verifier-abc',
        next: '/connect?txn=1',
        mode: 'web',
        mobileChallenge: null,
        mobileState: null,
        csrf: 'csrf-xyz',
      },
      now,
    )

    const opened = await openSocialState(SECRET, sealed, 'google', now)
    expect(opened?.nonce).toBe('nonce-123')
    expect(opened?.next).toBe('/connect?txn=1')
    expect(opened?.csrf).toBe('csrf-xyz')

    expect(await openSocialState(SECRET, sealed, 'apple', now)).toBeNull()
    expect(
      await openSocialState(SECRET, sealed, 'google', new Date(now.getTime() + 11 * 60_000)),
    ).toBeNull()
    expect(await openSocialState(SECRET, `${sealed}x`, 'google', now)).toBeNull()
  })

  it('seals and opens Apple refresh tokens with their originating clientId', async () => {
    const sealed = await sealAppleRevocationToken(SECRET, {
      refreshToken: 'r-apple-token-1',
      clientId: 'ro.kronstadtsoft.portofoliu',
    })
    expect(await openAppleRevocationToken(SECRET, sealed)).toEqual({
      refreshToken: 'r-apple-token-1',
      clientId: 'ro.kronstadtsoft.portofoliu',
    })
    expect(await openAppleRevocationToken('wrong-secret', sealed)).toBeNull()
  })
})

describe('WebCrypto OIDC RS256 ID token verification', () => {
  const NOW = 1_900_000_000
  const ISSUER = 'https://accounts.google.com'
  const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
  const CLAIMS = {
    iss: ISSUER,
    aud: 'google-web-client-id',
    sub: 'google-sub-42',
    email: 'member@example.invalid',
    email_verified: true,
    name: 'Alex',
    nonce: 'raw-google-nonce',
    iat: NOW - 10,
    exp: NOW + 300,
  }
  const IDENTITY = {
    sub: 'google-sub-42',
    email: 'member@example.invalid',
    emailVerified: true,
    name: 'Alex',
  }

  let provider: OidcSigner
  let stranger: OidcSigner

  beforeAll(async () => {
    provider = await oidcSigner()
    stranger = await oidcSigner()
  })

  const publishing = (...answers: readonly OidcSigner['jwks'][]) => {
    const fetchImpl = vi.fn<typeof fetch>()
    for (const answer of answers.slice(0, -1)) {
      fetchImpl.mockResolvedValueOnce(Response.json(answer))
    }
    return fetchImpl.mockImplementation(() => Promise.resolve(Response.json(answers.at(-1))))
  }

  const verify = (token: string, fetchImpl: typeof fetch = publishing(provider.jwks)) =>
    verifyOidcIdToken({
      token,
      jwksUrl: JWKS_URL,
      allowedIssuers: new Set([ISSUER]),
      audience: 'google-web-client-id',
      expectedNonce: 'raw-google-nonce',
      nowSeconds: NOW,
      fetchImpl,
    })

  it('accepts a token the provider signed for this client and this sign-in', async () => {
    expect(await verify(await provider.sign(CLAIMS))).toEqual(IDENTITY)
  })

  it('accepts a token that names this client among several', async () => {
    const token = await provider.sign({ ...CLAIMS, aud: ['another', 'google-web-client-id'] })

    expect(await verify(token)).toEqual(IDENTITY)
  })

  // Every token but the first two carries a valid signature, so only the named check refuses it.
  it.each<[string, () => Promise<string>]>([
    ['another key signed under the same key id', () => stranger.sign(CLAIMS)],
    [
      'changed after it was signed',
      async () => withClaims(await provider.sign(CLAIMS), { ...CLAIMS, sub: 'someone-else' }),
    ],
    ['names no algorithm', () => provider.sign(CLAIMS, { alg: 'none', kid: KID })],
    ['names another algorithm', () => provider.sign(CLAIMS, { alg: 'HS256', kid: KID })],
    [
      'names a key the provider does not publish',
      () => provider.sign(CLAIMS, { alg: 'RS256', kid: 'unknown-kid' }),
    ],
    ['another issuer made', () => provider.sign({ ...CLAIMS, iss: 'https://issuer.invalid' })],
    ['names no issuer', () => provider.sign({ ...CLAIMS, iss: undefined })],
    ['was made for another client', () => provider.sign({ ...CLAIMS, aud: 'another-client' })],
    ['was made for other clients', () => provider.sign({ ...CLAIMS, aud: ['one', 'two'] })],
    ['expired more than a minute ago', () => provider.sign({ ...CLAIMS, exp: NOW - 61 })],
    ['never expires', () => provider.sign({ ...CLAIMS, exp: undefined })],
    ['was issued in the future', () => provider.sign({ ...CLAIMS, iat: NOW + 61 })],
    ['names no subject', () => provider.sign({ ...CLAIMS, sub: ' ' })],
    ['answers another sign-in', () => provider.sign({ ...CLAIMS, nonce: 'wrong-nonce' })],
    ['answers no particular sign-in', () => provider.sign({ ...CLAIMS, nonce: undefined })],
  ])('refuses a token that %s', async (_case, make) => {
    expect(await verify(await make())).toBeNull()
  })

  it('allows a minute of clock difference on both dates', async () => {
    const token = await provider.sign({ ...CLAIMS, exp: NOW - 60, iat: NOW + 60 })

    expect(await verify(token)).toEqual(IDENTITY)
  })

  it('fetches the key set again when the provider has moved to a new key', async () => {
    const rotated = await oidcSigner('test-kid-2')
    const fetchImpl = publishing(provider.jwks, rotated.jwks)

    expect(await verify(await provider.sign(CLAIMS), fetchImpl)).toEqual(IDENTITY)
    expect(await verify(await rotated.sign(CLAIMS), fetchImpl)).toEqual(IDENTITY)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('refuses every token while the key set cannot be read', async () => {
    const down = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 503 }))

    expect(await verify(await provider.sign(CLAIMS), down)).toBeNull()
  })

  it('compares an Apple app token with the SHA-256 of the nonce the app kept', async () => {
    const rawNonce = 'apple-raw-nonce-999'
    // printf 'apple-raw-nonce-999' | shasum -a 256
    const hashedNonce = '264c429f0524f29d15076cf64acb5061457e5129b13dac39a937584b2f8fcc0b'
    const claims = {
      iss: 'https://appleid.apple.com',
      aud: 'ro.kronstadtsoft.portofoliu',
      sub: '001234.abcdef',
      email: 'hide@privaterelay.appleid.com',
      email_verified: 'true',
      iat: NOW - 10,
      exp: NOW + 300,
    }
    const verifyApple = (token: string) =>
      verifyOidcIdToken({
        token,
        jwksUrl: 'https://appleid.apple.com/auth/keys',
        allowedIssuers: new Set(['https://appleid.apple.com']),
        audience: 'ro.kronstadtsoft.portofoliu',
        expectedNonce: rawNonce,
        hashNonce: true,
        nowSeconds: NOW,
        fetchImpl: publishing(provider.jwks),
      })

    expect(await verifyApple(await provider.sign({ ...claims, nonce: hashedNonce }))).toEqual({
      sub: '001234.abcdef',
      email: 'hide@privaterelay.appleid.com',
      emailVerified: true,
      name: null,
    })
    expect(await verifyApple(await provider.sign({ ...claims, nonce: rawNonce }))).toBeNull()
  })
})

describe('Apple ES256 client_secret signing & /auth/revoke', () => {
  it('signs the client secret Apple asks for: ES256, five minutes, for this app', async () => {
    const { pem, publicKey } = await appleKey()
    const clientSecret = await signAppleClientSecret(
      {
        teamId: 'TEAM123456',
        keyId: 'KEY1234567',
        privateKeyPem: pem,
        clientId: 'ro.kronstadtsoft.portofoliu',
      },
      1_900_000_000,
    )
    const [header = '', claims = '', signature = ''] = clientSecret.split('.')
    const decoded = (value: string): unknown =>
      JSON.parse(new TextDecoder().decode(bytesFromBase64(value)))

    expect(decoded(header)).toEqual({ alg: 'ES256', kid: 'KEY1234567', typ: 'JWT' })
    expect(decoded(claims)).toEqual({
      iss: 'TEAM123456',
      iat: 1_900_000_000,
      exp: 1_900_000_300,
      aud: 'https://appleid.apple.com',
      sub: 'ro.kronstadtsoft.portofoliu',
    })
    expect(
      await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        publicKey,
        bytesFromBase64(signature) as BufferSource,
        new TextEncoder().encode(`${header}.${claims}`),
      ),
    ).toBe(true)
  })

  it('posts the refresh token to Apple for revocation', async () => {
    const { pem } = await appleKey()
    const sealed = await sealAppleRevocationToken(SECRET, {
      refreshToken: 'apple-rt-to-revoke',
      clientId: 'ro.kronstadtsoft.portofoliu',
    })
    const calls: { url: string; body: string }[] = []
    await revokeAppleTokens(
      {
        SIGNUP_SECRET: SECRET,
        APPLE_TEAM_ID: 'TEAM123456',
        APPLE_KEY_ID: 'KEY1234567',
        APPLE_PRIVATE_KEY: pem,
      } as unknown as Env,
      [sealed],
      ((url: string | URL | Request, init?: RequestInit) => {
        calls.push({ url: String(url), body: String(init?.body ?? '') })
        return Promise.resolve(new Response(null, { status: 200 }))
      }) as typeof fetch,
    )
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe('https://appleid.apple.com/auth/revoke')
    expect(calls[0]?.body).toContain('token=apple-rt-to-revoke')
    expect(calls[0]?.body).toContain('client_id=ro.kronstadtsoft.portofoliu')
  })
})

describe('social providers discovery & CSRF guard for Apple form_post', () => {
  it('reports configured providers cleanly', () => {
    expect(socialProvidersOf({} as Env)).toEqual({
      google: false,
      appleWeb: false,
      appleNative: false,
    })
    expect(
      socialProvidersOf({
        GOOGLE_CLIENT_ID: 'gid',
        GOOGLE_CLIENT_SECRET: 'gsec',
        APPLE_IOS_BUNDLE_ID: 'ro.kronstadtsoft.portofoliu',
      } as Env),
    ).toEqual({
      google: true,
      appleWeb: false,
      appleNative: true,
    })
  })

  it('admits cross-site POST only for /auth/apple/callback while still blocking /login', () => {
    const applePost = new Request('https://portofoliu.app/auth/apple/callback', {
      method: 'POST',
      headers: { Origin: 'https://appleid.apple.com', 'Sec-Fetch-Site': 'cross-site' },
    })
    expect(rejectCrossOrigin(applePost)).toBeNull()

    const evilLogin = new Request('https://portofoliu.app/login', {
      method: 'POST',
      headers: { Origin: 'https://appleid.apple.com', 'Sec-Fetch-Site': 'cross-site' },
    })
    expect(rejectCrossOrigin(evilLogin)?.status).toBe(403)
  })
})
