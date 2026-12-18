import type { ApiKeyScope } from './apiKeys'
import { base64url, bytesFromBase64 } from './secrets'

const CONSENT_REQUEST_KIND = 'mcp-consent-request'

const CONSENT_GRANT_KIND = 'mcp-consent-grant'

const CONSENT_DECLINE_KIND = 'mcp-consent-decline'

const SESSION_APPROVAL_KIND = 'mcp-session-approval'

const CONSENT_REQUEST_TTL_SECONDS = 600

const CONSENT_GRANT_TTL_SECONDS = 120

const PASSWORD_FREE_CONSENT_SECONDS = 3600

const MS_PER_SECOND = 1000

const GRANT_ALGORITHM = 'Ed25519'

const NO_REQUEST_SECRET = 'MCP_CONSENT_REQUEST_SECRET is not configured on this worker'

const NO_SIGNING_KEY = 'MCP_GRANT_SIGNING_KEY is not configured on this worker'

type ConsentKind =
  | typeof CONSENT_REQUEST_KIND
  | typeof CONSENT_GRANT_KIND
  | typeof CONSENT_DECLINE_KIND
  | typeof SESSION_APPROVAL_KIND

type Claims = Record<string, unknown>

interface ConsentRequest {
  readonly clientId: string
  readonly clientName: string
  readonly redirectHost: string
  readonly scope: ApiKeyScope
  readonly txn: string
}

interface ConsentGrant {
  readonly approval: string
  readonly clientId: string
  readonly scope: ApiKeyScope
  readonly txn: string
  readonly userId: number
}

interface ConsentDecline {
  readonly clientId: string
  readonly txn: string
}

interface SessionApproval {
  readonly sid: string
  readonly txn: string
  readonly userId: number
}

const utf8 = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(new TextEncoder().encode(text))

const encodeSegment = (text: string): string => base64url(utf8(text))

const decodeSegment = (segment: string): string | null => {
  try {
    return new TextDecoder().decode(bytesFromBase64(segment))
  } catch {
    return null
  }
}

const bodyOf = (kind: ConsentKind, claims: Claims, ttlSeconds: number, now: Date): string => {
  const exp = Math.floor(now.getTime() / MS_PER_SECOND) + ttlSeconds
  return encodeSegment(JSON.stringify({ ...claims, exp, kind }))
}

const signedHalves = (token: string): readonly [string, string] | null => {
  const dot = token.indexOf('.')
  return dot === -1 ? null : [token.slice(0, dot), token.slice(dot + 1)]
}

const parseClaims = (body: string): Claims | null => {
  const text = decodeSegment(body)
  if (text === null) {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null ? (parsed as Claims) : null
  } catch {
    return null
  }
}

const unexpired = (claims: Claims, now: Date): boolean => {
  const exp = claims['exp']
  return typeof exp === 'number' && exp * MS_PER_SECOND > now.getTime()
}

const claimsOf = (body: string, kind: ConsentKind, now: Date): Claims | null => {
  const claims = parseClaims(body)
  if (claims === null || claims['kind'] !== kind || !unexpired(claims, now)) {
    return null
  }
  return claims
}

const grantSigningKey = (encoded: string): Promise<CryptoKey> => {
  if (encoded === '') {
    throw new Error(NO_SIGNING_KEY)
  }
  return crypto.subtle.importKey(
    'pkcs8',
    bytesFromBase64(encoded),
    { name: GRANT_ALGORITHM },
    false,
    ['sign'],
  )
}

const grantVerifyingKey = async (encoded: string): Promise<CryptoKey | null> => {
  try {
    return await crypto.subtle.importKey(
      'spki',
      bytesFromBase64(encoded),
      { name: GRANT_ALGORITHM },
      false,
      ['verify'],
    )
  } catch {
    return null
  }
}

export type { Claims, ConsentDecline, ConsentGrant, ConsentKind, ConsentRequest, SessionApproval }
export {
  bodyOf,
  CONSENT_DECLINE_KIND,
  CONSENT_GRANT_KIND,
  CONSENT_GRANT_TTL_SECONDS,
  CONSENT_REQUEST_KIND,
  CONSENT_REQUEST_TTL_SECONDS,
  claimsOf,
  GRANT_ALGORITHM,
  grantSigningKey,
  grantVerifyingKey,
  NO_REQUEST_SECRET,
  NO_SIGNING_KEY,
  PASSWORD_FREE_CONSENT_SECONDS,
  SESSION_APPROVAL_KIND,
  signedHalves,
  utf8,
}
