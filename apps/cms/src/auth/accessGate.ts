import { bytesFromBase64, carriesApiKey } from '@portfolio/shared'

// Cloudflare Access guards the admin and the public sign-in at the edge. This is the same check
// inside the worker, so an owner session that leaves the browser (a copied cookie or JWT) is no
// use from anywhere else: on the public origin a session is honoured only next to a valid Access
// token for this application. Service-binding callers never carry CF-Connecting-IP and are not
// gated; nor are API keys, which are not sessions. On the public origin every session is the
// owner's, since a member's public sign-in is refused.
//
// The edge adds Cf-Access-Jwt-Assertion only on the paths the application covers. On the other
// /api paths the admin calls, the browser still sends the CF_Authorization cookie, which Access
// sets for the whole host as long as the application's "Cookie Path Attribute" stays off.

interface AccessConfig {
  readonly teamDomain: string
  readonly audience: string
}

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '')

// A copy that sets neither variable has no trace of them in its generated worker types.
const accessConfigOf = (vars: object): AccessConfig | null => {
  const { ACCESS_TEAM_DOMAIN, ACCESS_AUD } = vars as Record<string, unknown>
  const host = textOf(ACCESS_TEAM_DOMAIN)
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '')
  const audience = textOf(ACCESS_AUD)
  return host === '' || audience === '' ? null : { teamDomain: `https://${host}`, audience }
}

const ASSERTION_HEADER = 'cf-access-jwt-assertion'

const ACCESS_COOKIE = 'CF_Authorization'

const SESSION_COOKIE = 'payload-token'

const JWKS_TTL_MS = 10 * 60 * 1000

// A token naming an unknown key may refetch the set, but not more often than this, so forged
// key ids cannot turn every request into a fetch.
const JWKS_REFETCH_MS = 60 * 1000

const CERTS_TIMEOUT_MS = 5000

// A fetch that failed is not tried again for this long, so during an outage of the certs endpoint
// each request is refused at once instead of waiting out the timeout.
const CERTS_RETRY_MS = 30 * 1000

const ALGORITHM = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const

interface KeySet {
  readonly fetchedAt: number
  readonly keys: ReadonlyMap<string, CryptoKey>
  readonly failedAt?: number
}

const keySets = new Map<string, KeySet>()

const cookieValue = (headers: Headers, name: string): string | null => {
  for (const part of (headers.get('cookie') ?? '').split(';')) {
    const [key, ...rest] = part.split('=')
    if (key?.trim() === name) {
      return rest.join('=').trim()
    }
  }
  return null
}

const decoded = (part: string): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytesFromBase64(part)))
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

const fetchKeys = async (teamDomain: string): Promise<KeySet> => {
  const response = await fetch(`${teamDomain}/cdn-cgi/access/certs`, {
    signal: AbortSignal.timeout(CERTS_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw new Error(`Access certs answered ${response.status}`)
  }
  const { keys } = (await response.json()) as { keys?: (JsonWebKey & { kid?: string })[] }
  const imported = new Map<string, CryptoKey>()
  for (const jwk of keys ?? []) {
    if (typeof jwk.kid === 'string' && jwk.kty === 'RSA') {
      imported.set(jwk.kid, await crypto.subtle.importKey('jwk', jwk, ALGORITHM, false, ['verify']))
    }
  }
  return { fetchedAt: Date.now(), keys: imported }
}

const keyFor = async (teamDomain: string, kid: string): Promise<CryptoKey | null> => {
  const cached = keySets.get(teamDomain)
  const age = cached === undefined ? Number.POSITIVE_INFINITY : Date.now() - cached.fetchedAt
  const known = cached?.keys.get(kid)
  if (known !== undefined && age < JWKS_TTL_MS) {
    return known
  }
  if (cached !== undefined && known === undefined && age < JWKS_REFETCH_MS) {
    return null
  }
  if (cached?.failedAt !== undefined && Date.now() - cached.failedAt < CERTS_RETRY_MS) {
    throw new Error('Access certs failed moments ago')
  }
  try {
    const fresh = await fetchKeys(teamDomain)
    keySets.set(teamDomain, fresh)
    return fresh.keys.get(kid) ?? null
  } catch (error) {
    keySets.set(teamDomain, {
      fetchedAt: cached?.fetchedAt ?? Number.NEGATIVE_INFINITY,
      keys: cached?.keys ?? new Map(),
      failedAt: Date.now(),
    })
    throw error
  }
}

const audienceMatches = (aud: unknown, audience: string): boolean =>
  Array.isArray(aud) ? aud.includes(audience) : aud === audience

/**
 * Why a token does not open the gate, or null when it does. It fails closed: a key set that
 * cannot be fetched verifies nothing.
 */
const tokenProblem = async (token: string, config: AccessConfig): Promise<string | null> => {
  const [head, body, signature, ...extra] = token.split('.')
  if (head === undefined || body === undefined || signature === undefined || extra.length > 0) {
    return token === '' ? 'no token' : 'not a token'
  }
  const header = decoded(head)
  const claims = decoded(body)
  if (header?.['alg'] !== 'RS256' || typeof header['kid'] !== 'string' || claims === null) {
    return 'not a token'
  }
  const now = Date.now() / 1000
  const { exp, nbf, iss, aud } = claims
  if (typeof exp !== 'number' || exp <= now || (typeof nbf === 'number' && nbf > now)) {
    return 'outside its dates'
  }
  if (iss !== config.teamDomain) {
    return 'another team domain'
  }
  if (!audienceMatches(aud, config.audience)) {
    return 'another audience'
  }
  try {
    const key = await keyFor(config.teamDomain, header['kid'])
    if (key === null) {
      return 'an unknown key'
    }
    const signed = new TextEncoder().encode(`${head}.${body}`)
    const verified = await crypto.subtle.verify(ALGORITHM, key, bytesFromBase64(signature), signed)
    return verified ? null : 'a wrong signature'
  } catch (error) {
    return error instanceof Error ? error.message : 'not verifiable'
  }
}

// An API key belongs to a program, which holds no Access token and is checked by Payload.
const AGENT_KEY_PREFIX = 'users API-Key '

const carriesKey = (headers: Headers): boolean =>
  carriesApiKey(headers) || (headers.get('authorization') ?? '').startsWith(AGENT_KEY_PREFIX)

// What is taken away is everything that could be a session, not the spellings known today: all
// cookies, and any Authorization that is not an API key.
const withoutSession = (headers: Headers): Headers => {
  const kept = new Headers(headers)
  kept.delete('cookie')
  if (!carriesKey(headers)) {
    kept.delete('authorization')
  }
  return kept
}

const looksSignedIn = (headers: Headers): boolean =>
  (headers.get('cookie') ?? '').includes(SESSION_COOKIE) ||
  (headers.has('authorization') && !carriesKey(headers))

/**
 * The headers a public request should reach Payload with: its own next to a valid Access token,
 * and without any session otherwise, so Payload treats it as signed out. `refused` hears why a
 * session was ignored, so a wrong setting shows in the log and not only as a sign-in form that
 * keeps coming back.
 */
const gatedHeaders = async (
  headers: Headers,
  config: AccessConfig,
  refused: (reason: string) => void,
): Promise<Headers> => {
  if (!headers.has('cookie') && (!headers.has('authorization') || carriesKey(headers))) {
    return headers
  }
  const token = headers.get(ASSERTION_HEADER) ?? cookieValue(headers, ACCESS_COOKIE) ?? ''
  const problem = await tokenProblem(token, config)
  if (problem === null) {
    return headers
  }
  if (looksSignedIn(headers)) {
    refused(problem)
  }
  return withoutSession(headers)
}

export { accessConfigOf, gatedHeaders }
