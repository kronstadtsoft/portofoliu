import {
  ACCOUNT_SUSPENDED_CODE,
  base64url,
  bytesFromBase64,
  hexDigestsMatch,
  isSocialProvider,
  OTHER_MEMBER_CODE,
  REGISTRATION_FULL_CODE,
  type SocialProvider,
} from '@portfolio/shared'
import { asUser, type CmsUser, cmsFetch, firstError } from './cms.server'
import { log } from './log.server'
import { jwtExpiryOf, pkceChallengeOf } from './mobile-auth.server'

const DEFAULT_APPLE_IOS_BUNDLE_ID = 'ro.kronstadtsoft.portofoliu'
const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth'
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const GOOGLE_ISSUERS: ReadonlySet<string> = new Set([
  'https://accounts.google.com',
  'accounts.google.com',
])

const APPLE_AUTH_ENDPOINT = 'https://appleid.apple.com/auth/authorize'
const APPLE_TOKEN_ENDPOINT = 'https://appleid.apple.com/auth/token'
const APPLE_REVOKE_ENDPOINT = 'https://appleid.apple.com/auth/revoke'
const APPLE_JWKS_URL = 'https://appleid.apple.com/auth/keys'
const APPLE_ISSUER = 'https://appleid.apple.com'

const STATE_TTL_MS = 10 * 60 * 1000
const JWKS_TTL_MS = 10 * 60 * 1000
const CLOCK_SKEW_SECONDS = 60
const IV_BYTES = 12
const KEY_SALT = 'portofoliu-social-auth-salt-v1'
const STATE_KEY_INFO = 'portofoliu-social-state-v1'
const REVOCATION_KEY_INFO = 'portofoliu-apple-revocation-v1'

export interface SocialProvidersStatus {
  readonly google: boolean
  readonly appleWeb: boolean
  readonly appleNative: boolean
}

export function appleIosBundleId(env: Env): string {
  const configured = env.APPLE_IOS_BUNDLE_ID?.trim()
  return configured ? configured : DEFAULT_APPLE_IOS_BUNDLE_ID
}

export function appleKeyConfigured(env: Env): boolean {
  return Boolean(
    env.APPLE_TEAM_ID?.trim() && env.APPLE_KEY_ID?.trim() && env.APPLE_PRIVATE_KEY?.trim(),
  )
}

export function socialProvidersOf(env: Env): SocialProvidersStatus {
  const google = Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim())
  const appleWeb = Boolean(env.APPLE_SERVICES_ID?.trim() && appleKeyConfigured(env))
  const appleNative = Boolean(env.APPLE_IOS_BUNDLE_ID?.trim() || appleKeyConfigured(env))
  return { google, appleWeb, appleNative }
}

/** The providers of a member that this server can sign them in with in a browser. */
export function webProvidersOf(
  env: Env,
  linked: readonly SocialProvider[],
): readonly SocialProvider[] {
  const { google, appleWeb } = socialProvidersOf(env)
  return linked.filter((provider) => (provider === 'google' ? google : appleWeb))
}

// ---- AES-256-GCM sealing (OAuth state & Apple refresh tokens) --------------------------------

async function deriveAesKey(secret: string, info: string): Promise<CryptoKey> {
  const encoder = new TextEncoder()
  const baseKey = await crypto.subtle.importKey('raw', encoder.encode(secret), 'HKDF', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: encoder.encode(KEY_SALT),
      info: encoder.encode(info),
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

async function sealJson(secret: string, info: string, value: unknown): Promise<string> {
  if (secret === '') {
    throw new Error('SIGNUP_SECRET is required for social sign-in.')
  }
  const key = await deriveAesKey(secret, info)
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const plain = new TextEncoder().encode(JSON.stringify(value))
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain))
  const combined = new Uint8Array(iv.byteLength + cipher.byteLength)
  combined.set(iv, 0)
  combined.set(cipher, iv.byteLength)
  return base64url(combined)
}

async function openJson(
  secret: string,
  info: string,
  sealed: string,
): Promise<Record<string, unknown> | null> {
  if (secret === '' || sealed === '') {
    return null
  }
  try {
    const raw = bytesFromBase64(sealed)
    if (raw.byteLength <= IV_BYTES) {
      return null
    }
    const iv = raw.slice(0, IV_BYTES)
    const cipher = raw.slice(IV_BYTES)
    const key = await deriveAesKey(secret, info)
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher)
    const parsed: unknown = JSON.parse(new TextDecoder().decode(plain))
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

export interface SocialAuthState {
  readonly provider: SocialProvider
  readonly nonce: string
  readonly verifier: string | null
  readonly next: string
  readonly mode: 'web' | 'mobile'
  readonly mobileChallenge: string | null
  readonly mobileState: string | null
  readonly csrf: string | null
  /** The signed-in member who is signing in again, and the only one this sign-in may be for. */
  readonly member: number | null
}

export function randomOAuthToken(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)))
}

export function sealSocialState(
  secret: string,
  state: SocialAuthState,
  now: Date = new Date(),
): Promise<string> {
  const iat = now.getTime()
  return sealJson(secret, STATE_KEY_INFO, {
    p: state.provider,
    n: state.nonce,
    v: state.verifier,
    x: state.next,
    m: state.mode,
    mc: state.mobileChallenge,
    ms: state.mobileState,
    c: state.csrf,
    u: state.member,
    iat,
    eat: iat + STATE_TTL_MS,
  })
}

export async function openSocialState(
  secret: string,
  sealed: string,
  expectedProvider: SocialProvider,
  now: Date = new Date(),
): Promise<SocialAuthState | null> {
  const data = await openJson(secret, STATE_KEY_INFO, sealed)
  if (data === null) {
    return null
  }
  const provider = data['p']
  const nonce = data['n']
  const verifier = data['v']
  const next = data['x']
  const mode = data['m']
  const mobileChallenge = data['mc']
  const mobileState = data['ms']
  const csrf = data['c']
  const iat = data['iat']
  const eat = data['eat']
  if (
    !isSocialProvider(provider) ||
    provider !== expectedProvider ||
    typeof nonce !== 'string' ||
    nonce === '' ||
    (verifier !== null && typeof verifier !== 'string') ||
    typeof next !== 'string' ||
    (mode !== 'web' && mode !== 'mobile') ||
    (mobileChallenge !== null && typeof mobileChallenge !== 'string') ||
    (mobileState !== null && typeof mobileState !== 'string') ||
    (csrf !== null && typeof csrf !== 'string') ||
    typeof iat !== 'number' ||
    typeof eat !== 'number'
  ) {
    return null
  }
  const current = now.getTime()
  if (current > eat || current < iat - CLOCK_SKEW_SECONDS * 1000) {
    return null
  }
  return {
    provider,
    nonce,
    verifier,
    next,
    mode,
    mobileChallenge,
    mobileState,
    csrf,
    member: typeof data['u'] === 'number' ? data['u'] : null,
  }
}

export function sealAppleRevocationToken(
  secret: string,
  payload: { readonly refreshToken: string; readonly clientId: string },
): Promise<string> {
  return sealJson(secret, REVOCATION_KEY_INFO, {
    rt: payload.refreshToken,
    cid: payload.clientId,
  })
}

export async function openAppleRevocationToken(
  secret: string,
  sealed: string,
): Promise<{ readonly refreshToken: string; readonly clientId: string } | null> {
  const data = await openJson(secret, REVOCATION_KEY_INFO, sealed)
  if (data === null) {
    return null
  }
  const refreshToken = data['rt']
  const clientId = data['cid']
  if (typeof refreshToken !== 'string' || refreshToken === '' || typeof clientId !== 'string') {
    return null
  }
  return { refreshToken, clientId }
}

// ---- WebCrypto JWKS RS256 ID token verification ----------------------------------------------

interface JwkKey extends JsonWebKey {
  readonly kid?: string
  readonly kty?: string
  readonly alg?: string
  readonly use?: string
}

interface JwksCacheEntry {
  readonly keys: readonly JwkKey[]
  readonly fetchedAt: number
}

const jwksCache = new Map<string, JwksCacheEntry>()

export function clearJwksCache(): void {
  jwksCache.clear()
}

async function fetchJwks(
  url: string,
  fetchImpl: typeof fetch,
  forceRefresh = false,
): Promise<readonly JwkKey[]> {
  const now = Date.now()
  const cached = jwksCache.get(url)
  if (!forceRefresh && cached !== undefined && now - cached.fetchedAt < JWKS_TTL_MS) {
    return cached.keys
  }
  const res = await fetchImpl(url, { headers: { Accept: 'application/json' } })
  if (!res.ok) {
    throw new Error(`JWKS fetch failed (${res.status})`)
  }
  const body = (await res.json()) as { keys?: unknown }
  const keys = Array.isArray(body.keys) ? (body.keys as JwkKey[]) : []
  jwksCache.set(url, { keys, fetchedAt: now })
  return keys
}

function decodeJwtPart(part: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytesFromBase64(part)))
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

export interface VerifiedIdToken {
  readonly sub: string
  readonly email: string | null
  readonly emailVerified: boolean
  readonly name: string | null
}

export interface VerifyIdTokenOptions {
  readonly token: string
  readonly jwksUrl: string
  readonly allowedIssuers: ReadonlySet<string>
  readonly audience: string
  readonly expectedNonce?: string | null
  readonly hashNonce?: boolean
  readonly nowSeconds?: number
  readonly fetchImpl?: typeof fetch
}

async function sha256HexString(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function verifyOidcIdToken(
  options: VerifyIdTokenOptions,
): Promise<VerifiedIdToken | null> {
  const fetchImpl = options.fetchImpl ?? fetch
  const parts = options.token.split('.')
  if (parts.length !== 3) {
    return null
  }
  const [headerB64, payloadB64, sigB64] = parts
  if (!headerB64 || !payloadB64 || !sigB64) {
    return null
  }
  const header = decodeJwtPart(headerB64)
  const payload = decodeJwtPart(payloadB64)
  if (header === null || payload === null) {
    return null
  }
  if (header['alg'] !== 'RS256' || typeof header['kid'] !== 'string' || header['kid'] === '') {
    return null
  }
  const kid = header['kid']

  let keys: readonly JwkKey[]
  try {
    keys = await fetchJwks(options.jwksUrl, fetchImpl, false)
  } catch {
    return null
  }
  let jwk = keys.find((k) => k.kid === kid && k.kty === 'RSA')
  if (jwk === undefined) {
    try {
      keys = await fetchJwks(options.jwksUrl, fetchImpl, true)
      jwk = keys.find((k) => k.kid === kid && k.kty === 'RSA')
    } catch {
      return null
    }
  }
  if (jwk === undefined) {
    return null
  }

  let verified = false
  try {
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    )
    const sigBytes = bytesFromBase64(sigB64)
    const signedBytes = new TextEncoder().encode(`${headerB64}.${payloadB64}`)
    verified = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      sigBytes as BufferSource,
      signedBytes,
    )
  } catch {
    return null
  }
  if (!verified) {
    return null
  }

  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000)
  const iss = payload['iss']
  const aud = payload['aud']
  const exp = payload['exp']
  const iat = payload['iat']
  const sub = payload['sub']

  if (typeof iss !== 'string' || !options.allowedIssuers.has(iss)) {
    return null
  }
  const audMatches =
    aud === options.audience || (Array.isArray(aud) && aud.includes(options.audience))
  if (!audMatches) {
    return null
  }
  if (typeof exp !== 'number' || exp + CLOCK_SKEW_SECONDS < now) {
    return null
  }
  if (typeof iat === 'number' && iat - CLOCK_SKEW_SECONDS > now) {
    return null
  }
  if (typeof sub !== 'string' || sub.trim() === '') {
    return null
  }

  if (options.expectedNonce) {
    const tokenNonce = payload['nonce']
    if (typeof tokenNonce !== 'string' || tokenNonce === '') {
      return null
    }
    const target = options.hashNonce
      ? await sha256HexString(options.expectedNonce)
      : options.expectedNonce
    if (!hexDigestsMatch(tokenNonce, target)) {
      return null
    }
  }

  const rawEmail = payload['email']
  const email = typeof rawEmail === 'string' && rawEmail.trim() !== '' ? rawEmail.trim() : null
  const rawVerified = payload['email_verified']
  const emailVerified = rawVerified === true || rawVerified === 'true'
  const rawName = payload['name']
  const name = typeof rawName === 'string' && rawName.trim() !== '' ? rawName.trim() : null

  return { sub: sub.trim(), email, emailVerified, name }
}

// ---- Apple ES256 client_secret & token exchange/revocation -----------------------------------

function pemToDer(pem: string): Uint8Array {
  const clean = pem
    .replaceAll('\\n', '\n')
    .replace(/-----BEGIN [A-Z ]+-----/g, '')
    .replace(/-----END [A-Z ]+-----/g, '')
    .replace(/\s+/g, '')
  const binary = atob(clean)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

export async function signAppleClientSecret(
  params: {
    readonly teamId: string
    readonly keyId: string
    readonly privateKeyPem: string
    readonly clientId: string
  },
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<string> {
  const der = pemToDer(params.privateKeyPem)
  const key = await crypto.subtle.importKey(
    'pkcs8',
    der as BufferSource,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  )
  const header = base64url(
    new TextEncoder().encode(JSON.stringify({ alg: 'ES256', kid: params.keyId, typ: 'JWT' })),
  )
  const claims = base64url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: params.teamId,
        iat: nowSeconds,
        exp: nowSeconds + 300,
        aud: APPLE_ISSUER,
        sub: params.clientId,
      }),
    ),
  )
  const signingInput = `${header}.${claims}`
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      new TextEncoder().encode(signingInput),
    ),
  )
  return `${signingInput}.${base64url(sig)}`
}

export async function revokeAppleTokens(
  env: Env,
  sealedTokens: readonly string[],
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  if (sealedTokens.length === 0 || !appleKeyConfigured(env)) {
    return
  }
  const secret = env.SIGNUP_SECRET ?? ''
  const teamId = env.APPLE_TEAM_ID?.trim() ?? ''
  const keyId = env.APPLE_KEY_ID?.trim() ?? ''
  const privateKeyPem = env.APPLE_PRIVATE_KEY?.trim() ?? ''

  for (const sealed of sealedTokens) {
    const opened = await openAppleRevocationToken(secret, sealed)
    if (opened === null) {
      continue
    }
    try {
      const clientSecret = await signAppleClientSecret({
        teamId,
        keyId,
        privateKeyPem,
        clientId: opened.clientId,
      })
      const response = await fetchImpl(APPLE_REVOKE_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: opened.clientId,
          client_secret: clientSecret,
          token: opened.refreshToken,
          token_type_hint: 'refresh_token',
        }).toString(),
      })
      if (!response.ok) {
        log('error', 'apple token revocation failed', { status: response.status })
      }
    } catch (error) {
      log('error', 'apple token revocation error', { detail: String(error) })
    }
  }
}

// ---- Provider authorize URL builders & token exchanges ---------------------------------------

export async function buildGoogleAuthorizeUrl(params: {
  readonly clientId: string
  readonly redirectUri: string
  readonly state: string
  readonly nonce: string
  readonly codeVerifier: string
}): Promise<string> {
  const challenge = await pkceChallengeOf(params.codeVerifier)
  const qs = new URLSearchParams({
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state: params.state,
    nonce: params.nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  })
  return `${GOOGLE_AUTH_ENDPOINT}?${qs.toString()}`
}

export function buildAppleAuthorizeUrl(params: {
  readonly servicesId: string
  readonly redirectUri: string
  readonly state: string
  readonly nonce: string
}): string {
  const qs = new URLSearchParams({
    client_id: params.servicesId,
    redirect_uri: params.redirectUri,
    response_type: 'code',
    response_mode: 'form_post',
    scope: 'name email',
    state: params.state,
    nonce: params.nonce,
  })
  return `${APPLE_AUTH_ENDPOINT}?${qs.toString()}`
}

export async function exchangeGoogleCode(
  env: Env,
  params: {
    readonly code: string
    readonly redirectUri: string
    readonly codeVerifier: string
    readonly expectedNonce: string
  },
  fetchImpl: typeof fetch = fetch,
): Promise<VerifiedIdToken | null> {
  const clientId = env.GOOGLE_CLIENT_ID?.trim() ?? ''
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim() ?? ''
  if (clientId === '' || clientSecret === '') {
    return null
  }
  const response = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: params.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: params.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: params.codeVerifier,
    }).toString(),
  })
  if (!response.ok) {
    return null
  }
  const body = (await response.json().catch(() => null)) as { id_token?: unknown } | null
  if (typeof body?.id_token !== 'string' || body.id_token === '') {
    return null
  }
  return verifyOidcIdToken({
    token: body.id_token,
    jwksUrl: GOOGLE_JWKS_URL,
    allowedIssuers: GOOGLE_ISSUERS,
    audience: clientId,
    expectedNonce: params.expectedNonce,
    fetchImpl,
  })
}

export interface AppleExchangeResult {
  readonly verified: VerifiedIdToken
  readonly sealedRevocationToken: string | null
}

export async function exchangeAppleWebCode(
  env: Env,
  params: {
    readonly code: string
    readonly redirectUri: string
    readonly expectedNonce: string
  },
  fetchImpl: typeof fetch = fetch,
): Promise<AppleExchangeResult | null> {
  const servicesId = env.APPLE_SERVICES_ID?.trim() ?? ''
  const teamId = env.APPLE_TEAM_ID?.trim() ?? ''
  const keyId = env.APPLE_KEY_ID?.trim() ?? ''
  const privateKeyPem = env.APPLE_PRIVATE_KEY?.trim() ?? ''
  if (servicesId === '' || teamId === '' || keyId === '' || privateKeyPem === '') {
    return null
  }
  const clientSecret = await signAppleClientSecret({
    teamId,
    keyId,
    privateKeyPem,
    clientId: servicesId,
  })
  const response = await fetchImpl(APPLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: params.code,
      client_id: servicesId,
      client_secret: clientSecret,
      redirect_uri: params.redirectUri,
      grant_type: 'authorization_code',
    }).toString(),
  })
  if (!response.ok) {
    return null
  }
  const body = (await response.json().catch(() => null)) as {
    id_token?: unknown
    refresh_token?: unknown
  } | null
  if (typeof body?.id_token !== 'string' || body.id_token === '') {
    return null
  }
  const verified = await verifyOidcIdToken({
    token: body.id_token,
    jwksUrl: APPLE_JWKS_URL,
    allowedIssuers: new Set([APPLE_ISSUER]),
    audience: servicesId,
    expectedNonce: params.expectedNonce,
    fetchImpl,
  })
  if (verified === null) {
    return null
  }
  const sealedRevocationToken =
    typeof body.refresh_token === 'string' && body.refresh_token !== ''
      ? await sealAppleRevocationToken(env.SIGNUP_SECRET ?? '', {
          refreshToken: body.refresh_token,
          clientId: servicesId,
        })
      : null
  return { verified, sealedRevocationToken }
}

export async function verifyAppleNativeSignIn(
  env: Env,
  params: {
    readonly identityToken: string
    readonly rawNonce: string
    readonly authorizationCode?: string | null
  },
  fetchImpl: typeof fetch = fetch,
): Promise<AppleExchangeResult | null> {
  const bundleId = appleIosBundleId(env)
  const verified = await verifyOidcIdToken({
    token: params.identityToken,
    jwksUrl: APPLE_JWKS_URL,
    allowedIssuers: new Set([APPLE_ISSUER]),
    audience: bundleId,
    expectedNonce: params.rawNonce,
    hashNonce: true,
    fetchImpl,
  })
  if (verified === null) {
    return null
  }

  let sealedRevocationToken: string | null = null
  if (params.authorizationCode && appleKeyConfigured(env)) {
    try {
      const clientSecret = await signAppleClientSecret({
        teamId: env.APPLE_TEAM_ID?.trim() ?? '',
        keyId: env.APPLE_KEY_ID?.trim() ?? '',
        privateKeyPem: env.APPLE_PRIVATE_KEY?.trim() ?? '',
        clientId: bundleId,
      })
      const tokenRes = await fetchImpl(APPLE_TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: params.authorizationCode,
          client_id: bundleId,
          client_secret: clientSecret,
          grant_type: 'authorization_code',
        }).toString(),
      })
      if (tokenRes.ok) {
        const body = (await tokenRes.json().catch(() => null)) as { refresh_token?: unknown } | null
        if (typeof body?.refresh_token === 'string' && body.refresh_token !== '') {
          sealedRevocationToken = await sealAppleRevocationToken(env.SIGNUP_SECRET ?? '', {
            refreshToken: body.refresh_token,
            clientId: bundleId,
          })
        }
      }
    } catch (error) {
      log('error', 'apple native code exchange for revocation token failed', {
        detail: String(error),
      })
    }
  }

  return { verified, sealedRevocationToken }
}

// ---- CMS OAuth login bridge ------------------------------------------------------------------

export type SocialCmsOutcome =
  | { readonly ok: true; readonly token: string; readonly exp: number; readonly user: CmsUser }
  | {
      readonly ok: false
      readonly kind: 'suspended' | 'full' | 'other-member' | 'refused' | 'unavailable'
      readonly message: string
    }

export async function completeSocialLogin(
  env: Env,
  input: {
    readonly provider: SocialProvider
    readonly subject: string
    readonly email: string | null
    readonly emailVerified: boolean
    readonly name: string | null
    readonly revocationToken: string | null
    readonly member: number | null
  },
): Promise<SocialCmsOutcome> {
  try {
    const response = await cmsFetch(env, '/api/users/oauth-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
    if (!response.ok) {
      const err = await firstError(response)
      const code = typeof err.data?.['code'] === 'string' ? err.data['code'] : null
      if (code === ACCOUNT_SUSPENDED_CODE) {
        return {
          ok: false,
          kind: 'suspended',
          message: err.message || 'This membership is suspended and cannot sign in.',
        }
      }
      if (code === OTHER_MEMBER_CODE) {
        return { ok: false, kind: 'other-member', message: err.message }
      }
      if (code === REGISTRATION_FULL_CODE) {
        return {
          ok: false,
          kind: 'full',
          message: err.message || 'Registration is full for now.',
        }
      }
      return {
        ok: false,
        kind: response.status >= 500 ? 'unavailable' : 'refused',
        message: err.message || 'Could not sign in just now. Try again.',
      }
    }
    const body = (await response.json()) as Record<string, unknown>
    const token = body['token']
    const user = asUser(body['user'])
    if (typeof token !== 'string' || token === '' || user === null) {
      return {
        ok: false,
        kind: 'unavailable',
        message: 'Could not complete sign-in just now. Try again.',
      }
    }
    const exp = typeof body['exp'] === 'number' ? body['exp'] : jwtExpiryOf(token)
    return { ok: true, token, exp, user }
  } catch {
    return {
      ok: false,
      kind: 'unavailable',
      message: 'The ledger service could not be reached. Try again in a moment.',
    }
  }
}
