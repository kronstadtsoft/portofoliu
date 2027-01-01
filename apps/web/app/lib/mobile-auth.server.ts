import {
  ACCOUNT_SUSPENDED_CODE,
  base64url,
  bytesFromBase64,
  describeError,
  hexDigestsMatch,
  SESSION_SECONDS,
} from '@portfolio/shared'
import { starterWords } from '../i18n/written.server'
import { asUser, type CmsUser, cmsFetch } from './cms.server'
import { CMS_COOKIE } from './cookies.server'

const MOBILE_API_PREFIX = '/api/mobile'

const MOBILE_CALLBACK_BASE = 'portofoliu://auth-callback'

const MOBILE_CODE_TTL_MS = 60_000

const CLOCK_SKEW_MS = 5000

const IV_BYTES = 12

const KEY_INFO = 'portofoliu-mobile-auth-code-v1'

const KEY_SALT = 'portofoliu-mobile-auth-salt-v1'

const PKCE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43,128}$/

const PKCE_VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/

const STATE_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/

const BEARER_PATTERN = /^Bearer\s+(\S+)$/i

const UNAUTHORIZED = 401

const FORBIDDEN = 403

const NOT_FOUND = 404

const SERVER_ERROR = 500

const SERVICE_UNAVAILABLE = 503

const NO_STORE_JSON = { 'Cache-Control': 'private, no-store' } as const

export function mobileJson(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE_JSON })
}

export function isMobileApiPath(pathname: string): boolean {
  return pathname === MOBILE_API_PREFIX || pathname.startsWith(`${MOBILE_API_PREFIX}/`)
}

/**
 * Mobile API endpoints authenticate strictly with `Authorization: Bearer` and never read cookies.
 * Refusing any request carrying browser-attached `Origin` or `Sec-Fetch-Site` headers keeps web
 * pages from making credentialed or cross-site requests to `/api/mobile/*`.
 */
export function rejectBrowserOriginOnMobileApi(request: Request): Response | null {
  if (request.headers.get('Origin') !== null || request.headers.get('Sec-Fetch-Site') !== null) {
    return mobileJson(
      { error: 'Browser-origin requests are not allowed on the mobile API.' },
      FORBIDDEN,
    )
  }
  return null
}

export function bearerTokenOf(request: Request): string | null {
  const header = request.headers.get('Authorization')
  if (header === null) {
    return null
  }
  const match = BEARER_PATTERN.exec(header.trim())
  return match?.[1] ?? null
}

export function jwtExpiryOf(token: string, nowSeconds = Math.floor(Date.now() / 1000)): number {
  const [, claims] = token.split('.')
  if (claims === undefined) {
    return nowSeconds + SESSION_SECONDS
  }
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytesFromBase64(claims))) as {
      exp?: unknown
    }
    return typeof parsed.exp === 'number' && Number.isFinite(parsed.exp)
      ? parsed.exp
      : nowSeconds + SESSION_SECONDS
  } catch {
    return nowSeconds + SESSION_SECONDS
  }
}

export type MobileUserState =
  | { readonly kind: 'user'; readonly user: CmsUser }
  | { readonly kind: 'unauthorized' }
  | { readonly kind: 'suspended' }
  | { readonly kind: 'unavailable' }

export async function verifyMobileUser(env: Env, token: string): Promise<MobileUserState> {
  try {
    const response = await cmsFetch(env, '/api/users/me', {
      headers: { Cookie: `${CMS_COOKIE}=${token}` },
    })
    if (response.status === UNAUTHORIZED) {
      return { kind: 'unauthorized' }
    }
    if (!response.ok) {
      return { kind: 'unavailable' }
    }
    const body = (await response.json()) as Record<string, unknown>
    const user = asUser(body['user'])
    if (user === null) {
      return { kind: 'unauthorized' }
    }
    if (user.status !== 'active') {
      return { kind: 'suspended' }
    }
    return { kind: 'user', user }
  } catch {
    return { kind: 'unavailable' }
  }
}

export class MobileApiError extends Error {
  readonly status: number
  readonly code: string | null

  constructor(message: string, status: number, code: string | null = null) {
    super(message)
    this.name = 'MobileApiError'
    this.status = status
    this.code = code
  }
}

export function authFailureResponse(
  state: Exclude<MobileUserState, { readonly kind: 'user' }>,
): Response {
  if (state.kind === 'suspended') {
    return mobileJson(
      {
        code: ACCOUNT_SUSPENDED_CODE,
        error: 'This membership is suspended and cannot be used.',
      },
      FORBIDDEN,
    )
  }
  if (state.kind === 'unavailable') {
    return mobileJson(
      {
        code: 'unavailable',
        error: 'The ledger service could not be reached. Try again in a moment.',
      },
      SERVICE_UNAVAILABLE,
    )
  }
  return mobileJson(
    { code: 'session-ended', error: 'Your session ended. Sign in again.' },
    UNAUTHORIZED,
  )
}

export interface MobileCmsReader {
  readonly fetch: (path: string, init?: RequestInit) => Promise<Response>
  readonly read: (path: string) => Promise<unknown>
  readonly readMaybe: (path: string) => Promise<unknown | null>
}

const unreadable = (path: string, status: number): MobileApiError =>
  new MobileApiError(
    `Could not read ${path} (${status}).`,
    status,
    status >= SERVER_ERROR ? 'unavailable' : null,
  )

export function cmsReaderForToken(env: Env, token: string): MobileCmsReader {
  const cookie = `${CMS_COOKIE}=${token}`

  const send = async (path: string, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers)
    headers.set('Cookie', cookie)
    let response: Response
    try {
      response = await cmsFetch(env, path, { ...init, headers })
    } catch (error) {
      throw new MobileApiError(
        `Your ledger did not answer (${describeError(error)}).`,
        SERVICE_UNAVAILABLE,
        'unavailable',
      )
    }
    if (response.status === UNAUTHORIZED) {
      throw new MobileApiError('Your session ended. Sign in again.', UNAUTHORIZED, 'session-ended')
    }
    return response
  }

  return {
    fetch: send,
    async read(path) {
      const response = await send(path)
      if (response.status === FORBIDDEN) {
        throw new MobileApiError('That request was refused.', FORBIDDEN)
      }
      if (!response.ok) {
        throw unreadable(path, response.status)
      }
      try {
        return starterWords(path, await response.json())
      } catch {
        throw new MobileApiError(
          'The ledger returned an unreadable response.',
          SERVICE_UNAVAILABLE,
          'unavailable',
        )
      }
    },
    async readMaybe(path) {
      const response = await send(path)
      if (response.status === NOT_FOUND) {
        return null
      }
      if (response.status === FORBIDDEN) {
        throw new MobileApiError('That request was refused.', FORBIDDEN)
      }
      if (!response.ok) {
        throw unreadable(path, response.status)
      }
      try {
        return starterWords(path, await response.json())
      } catch {
        throw new MobileApiError(
          'The ledger returned an unreadable response.',
          SERVICE_UNAVAILABLE,
          'unavailable',
        )
      }
    },
  }
}

// ---- PKCE S256 & ephemeral AES-256-GCM authorization codes -----------------------------------

export interface MobileAuthRequest {
  readonly challenge: string
  readonly state: string
}

export function parseMobileAuthParams(params: URLSearchParams): MobileAuthRequest | null {
  const challenge = params.get('code_challenge') ?? ''
  const method = params.get('code_challenge_method') ?? ''
  const state = params.get('state') ?? ''
  if (method !== 'S256' || !PKCE_CHALLENGE_PATTERN.test(challenge) || !STATE_PATTERN.test(state)) {
    return null
  }
  return { challenge, state }
}

/** The page that hands a browser's session to the app that asked for it. */
export function mobileAuthPath(challenge: string, state: string): string {
  const params = { code_challenge: challenge, code_challenge_method: 'S256', state }
  return `/mobile-auth?${new URLSearchParams(params).toString()}`
}

export function mobileCallbackUrl(params: Record<string, string>): string {
  return `${MOBILE_CALLBACK_BASE}?${new URLSearchParams(params).toString()}`
}

export async function pkceChallengeOf(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64url(new Uint8Array(digest))
}

export async function pkceMatches(verifier: string, challenge: string): Promise<boolean> {
  if (!PKCE_VERIFIER_PATTERN.test(verifier) || !PKCE_CHALLENGE_PATTERN.test(challenge)) {
    return false
  }
  const computed = await pkceChallengeOf(verifier)
  return hexDigestsMatch(computed, challenge)
}

async function deriveCodeKey(secret: string): Promise<CryptoKey> {
  const encoder = new TextEncoder()
  const baseKey = await crypto.subtle.importKey('raw', encoder.encode(secret), 'HKDF', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: encoder.encode(KEY_SALT),
      info: encoder.encode(KEY_INFO),
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export interface MobileAuthCodePayload {
  readonly token: string
  readonly exp: number
  readonly challenge: string
  readonly userId: number
}

export async function sealMobileAuthCode(
  secret: string,
  payload: MobileAuthCodePayload,
  now: Date = new Date(),
): Promise<string> {
  if (secret === '') {
    throw new Error('SIGNUP_SECRET is required to seal mobile auth codes.')
  }
  const key = await deriveCodeKey(secret)
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const iat = now.getTime()
  const encoded = new TextEncoder().encode(
    JSON.stringify({
      tok: payload.token,
      exp: payload.exp,
      cc: payload.challenge,
      uid: payload.userId,
      iat,
      eat: iat + MOBILE_CODE_TTL_MS,
    }),
  )
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded))
  const combined = new Uint8Array(iv.byteLength + cipher.byteLength)
  combined.set(iv, 0)
  combined.set(cipher, iv.byteLength)
  return base64url(combined)
}

export interface OpenedMobileAuthCode {
  readonly token: string
  readonly exp: number
  readonly userId: number
}

export async function openMobileAuthCode(
  secret: string,
  code: string,
  verifier: string,
  now: Date = new Date(),
): Promise<OpenedMobileAuthCode | null> {
  if (secret === '' || code === '' || !PKCE_VERIFIER_PATTERN.test(verifier)) {
    return null
  }
  try {
    const raw = bytesFromBase64(code)
    if (raw.byteLength <= IV_BYTES) {
      return null
    }
    const iv = raw.slice(0, IV_BYTES)
    const cipher = raw.slice(IV_BYTES)
    const key = await deriveCodeKey(secret)
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher)
    const data = JSON.parse(new TextDecoder().decode(plain)) as Record<string, unknown>
    const token = data['tok']
    const exp = data['exp']
    const challenge = data['cc']
    const userId = data['uid']
    const iat = data['iat']
    const eat = data['eat']
    if (
      typeof token !== 'string' ||
      typeof exp !== 'number' ||
      typeof challenge !== 'string' ||
      typeof userId !== 'number' ||
      typeof iat !== 'number' ||
      typeof eat !== 'number'
    ) {
      return null
    }
    const current = now.getTime()
    if (current > eat || current < iat - CLOCK_SKEW_MS) {
      return null
    }
    if (!(await pkceMatches(verifier, challenge))) {
      return null
    }
    return { token, exp, userId }
  } catch {
    return null
  }
}
