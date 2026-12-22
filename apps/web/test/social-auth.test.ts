import { base64url } from '@portfolio/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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

const SECRET = 'test-social-auth-secret-32-bytes!'

async function makeSignedRs256Token(
  claims: Record<string, unknown>,
  kid = 'test-kid-1',
): Promise<{ token: string; jwks: { keys: JsonWebKey[] } }> {
  const pair = (await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair
  const publicJwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey & {
    kid?: string
    alg?: string
    use?: string
  }
  publicJwk.kid = kid
  publicJwk.alg = 'RS256'
  publicJwk.use = 'sig'

  const header = base64url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', kid })))
  const payload = base64url(new TextEncoder().encode(JSON.stringify(claims)))
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      pair.privateKey,
      new TextEncoder().encode(`${header}.${payload}`),
    ),
  )
  return {
    token: `${header}.${payload}.${base64url(sig)}`,
    jwks: { keys: [publicJwk] },
  }
}

async function makeEcP256Pem(): Promise<{ pem: string; publicKey: CryptoKey }> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair
  const pkcs8 = new Uint8Array(
    (await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer,
  )
  const b64 = btoa(String.fromCharCode(...pkcs8))
  const pem = `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----`
  return { pem, publicKey: pair.publicKey }
}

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
  it('verifies Google tokens with raw nonce and Apple tokens with SHA-256 nonce', async () => {
    const nowSec = Math.floor(Date.now() / 1000)
    const { token: googleToken, jwks: googleJwks } = await makeSignedRs256Token({
      iss: 'https://accounts.google.com',
      aud: 'google-web-client-id',
      sub: 'google-sub-42',
      email: 'alex@kronstadtsoft.ro',
      email_verified: true,
      name: 'Alex',
      nonce: 'raw-google-nonce',
      iat: nowSec - 10,
      exp: nowSec + 300,
    })

    const mockFetch = vi.fn().mockResolvedValue(Response.json(googleJwks))
    const verifiedGoogle = await verifyOidcIdToken({
      token: googleToken,
      jwksUrl: 'https://www.googleapis.com/oauth2/v3/certs',
      allowedIssuers: new Set(['https://accounts.google.com']),
      audience: 'google-web-client-id',
      expectedNonce: 'raw-google-nonce',
      nowSeconds: nowSec,
      fetchImpl: mockFetch,
    })
    expect(verifiedGoogle).toEqual({
      sub: 'google-sub-42',
      email: 'alex@kronstadtsoft.ro',
      emailVerified: true,
      name: 'Alex',
    })

    // Wrong nonce and wrong audience must be rejected
    expect(
      await verifyOidcIdToken({
        token: googleToken,
        jwksUrl: 'https://www.googleapis.com/oauth2/v3/certs',
        allowedIssuers: new Set(['https://accounts.google.com']),
        audience: 'google-web-client-id',
        expectedNonce: 'wrong-nonce',
        nowSeconds: nowSec,
        fetchImpl: mockFetch,
      }),
    ).toBeNull()
    expect(
      await verifyOidcIdToken({
        token: googleToken,
        jwksUrl: 'https://www.googleapis.com/oauth2/v3/certs',
        allowedIssuers: new Set(['https://accounts.google.com']),
        audience: 'different-audience',
        expectedNonce: 'raw-google-nonce',
        nowSeconds: nowSec,
        fetchImpl: mockFetch,
      }),
    ).toBeNull()

    // Apple native ID token carries SHA-256 hex of rawNonce and string email_verified: "true"
    clearJwksCache()
    const rawNonce = 'apple-raw-nonce-999'
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawNonce))
    const hashedNonce = Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('')

    const { token: appleToken, jwks: appleJwks } = await makeSignedRs256Token(
      {
        iss: 'https://appleid.apple.com',
        aud: 'ro.kronstadtsoft.portofoliu',
        sub: '001234.abcdef',
        email: 'hide@privaterelay.appleid.com',
        email_verified: 'true',
        nonce: hashedNonce,
        iat: nowSec - 10,
        exp: nowSec + 300,
      },
      'apple-kid-1',
    )
    const verifiedApple = await verifyOidcIdToken({
      token: appleToken,
      jwksUrl: 'https://appleid.apple.com/auth/keys',
      allowedIssuers: new Set(['https://appleid.apple.com']),
      audience: 'ro.kronstadtsoft.portofoliu',
      expectedNonce: rawNonce,
      hashNonce: true,
      nowSeconds: nowSec,
      fetchImpl: vi.fn().mockResolvedValue(Response.json(appleJwks)),
    })
    expect(verifiedApple).toEqual({
      sub: '001234.abcdef',
      email: 'hide@privaterelay.appleid.com',
      emailVerified: true,
      name: null,
    })
  })
})

describe('Apple ES256 client_secret signing & /auth/revoke', () => {
  it('signs a valid ES256 JWT and posts refresh-token revocation to Apple', async () => {
    const { pem, publicKey } = await makeEcP256Pem()
    const clientSecret = await signAppleClientSecret({
      teamId: 'TEAM123456',
      keyId: 'KEY1234567',
      privateKeyPem: pem,
      clientId: 'ro.kronstadtsoft.portofoliu',
    })
    const [h, p, s] = clientSecret.split('.')
    expect(h && p && s).toBeTruthy()
    const sigBytes = Uint8Array.from(
      atob((s as string).replaceAll('-', '+').replaceAll('_', '/')),
      (c) => c.charCodeAt(0),
    )
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      sigBytes,
      new TextEncoder().encode(`${h}.${p}`),
    )
    expect(ok).toBe(true)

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
