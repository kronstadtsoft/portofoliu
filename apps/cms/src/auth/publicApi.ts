import { carriesApiKey, clientBucketOf, WEB_ORIGIN } from '@portfolio/shared'

type PublicVerdict = 'allow' | 'api' | 'auth' | 'key' | 'refuse'

const API_ROOT = '/api'

const API_PREFIX = '/api/'

const USERS_SLUG = 'users'

const DOCUMENT_ID = /^\d+$/

const MAX_DECODE_PASSES = 2

// How many leading segments ('api', the collection, the action) must arrive unencoded. Payload
// routes on the decoded path, so a %-escape there is the one way to make the path this file
// classifies differ from the one Payload serves.
const PLAIN_LEADING_SEGMENTS = 3

const ANONYMOUS_AUTH_SEGMENTS: ReadonlySet<string> = new Set(['login'])

const SESSION_SEGMENTS: ReadonlySet<string> = new Set([
  'access',
  'change-password',
  'logout',
  'me',
  'refresh-token',
])

const KEY_BLIND_SEGMENTS: ReadonlySet<string> = new Set([
  'change-password',
  'logout',
  'refresh-token',
])

// Every collection in payload.config.ts, kept by hand because this file runs in the middleware,
// which must not import Payload. test/publicApi.test.ts fails when the two drift apart.
const PUBLIC_COLLECTION_SLUGS: ReadonlySet<string> = new Set([
  'accounts',
  'alert-events',
  'alerts',
  'api-key-usage',
  'api-keys',
  'artifacts',
  'calendar-links',
  'checklist-templates',
  'events',
  'fx-rates',
  'holdings',
  'market-history',
  'policies',
  'price-fetch-log',
  'price-history',
  'prices',
  'push-devices',
  'research',
  'snapshots',
  'tags',
  'transactions',
  'two-step',
  'user-settings',
  USERS_SLUG,
])

// Root endpoints: Payload's own access summary, the market-data read and the machine-only
// maintenance endpoints in payload.config.ts, which check the caller themselves.
const PUBLIC_ROOT_SEGMENTS: ReadonlySet<string> = new Set([
  'access',
  'account-retention',
  'erasure-ledger',
  'market',
])

// The admin panel stores a signed-in owner's list columns and nav state here. A session may,
// a personal key has no business there.
const SESSION_ONLY_COLLECTIONS: ReadonlySet<string> = new Set(['payload-preferences'])

const PUBLIC_REFUSAL_MESSAGE =
  'This endpoint is not reachable from the public API. Account recovery and email ' +
  `confirmation live at ${WEB_ORIGIN}.`

const RATE_LIMITED_MESSAGE = 'Too many requests from this connection. Wait a minute and try again.'

const decodedFully = (path: string): string | null => {
  let decoded = path
  for (let pass = 0; pass < MAX_DECODE_PASSES && decoded.includes('%'); pass += 1) {
    try {
      decoded = decodeURIComponent(decoded)
    } catch {
      return null
    }
  }
  return decoded.includes('%') ? null : decoded
}

const hasEscapedLead = (pathname: string): boolean =>
  pathname
    .split('/')
    .slice(1, PLAIN_LEADING_SEGMENTS + 1)
    .some((segment) => segment.includes('%'))

const hasTraversal = (segments: readonly string[]): boolean =>
  segments.some((segment) => segment === '..' || segment === '.')

// The path as Payload will see it, or null when it cannot be read one unambiguous way.
const normalisedPath = (pathname: string): string | null => {
  const decoded = decodedFully(pathname)
  if (decoded === null || decoded.includes('\0') || decoded.includes('\\')) {
    return null
  }
  const collapsed = decoded.replace(/\/{2,}/g, '/')
  if (hasTraversal(collapsed.split('/'))) {
    return null
  }
  const lowered = collapsed.toLowerCase()
  const underApi = lowered === API_ROOT || lowered.startsWith(API_PREFIX)
  return underApi && hasEscapedLead(pathname) ? null : lowered
}

const classifyUserSegment = (segment: string): PublicVerdict => {
  if (DOCUMENT_ID.test(segment)) {
    return 'api'
  }
  if (ANONYMOUS_AUTH_SEGMENTS.has(segment)) {
    return 'auth'
  }
  return SESSION_SEGMENTS.has(segment) ? 'api' : 'refuse'
}

interface ApiPath {
  readonly slug: string
  // null for the collection itself (`/api/users`), '' for a bare trailing slash.
  readonly action: string | null
}

const apiPathOf = (path: string): ApiPath => {
  const [slug = '', action = null] = path.slice(API_PREFIX.length).split('/')
  return { action, slug }
}

const classifyApiPath = ({ action, slug }: ApiPath, keyed: boolean): PublicVerdict => {
  if (slug === USERS_SLUG) {
    return action === null ? 'api' : classifyUserSegment(action)
  }
  if (PUBLIC_COLLECTION_SLUGS.has(slug) || PUBLIC_ROOT_SEGMENTS.has(slug)) {
    return 'api'
  }
  return SESSION_ONLY_COLLECTIONS.has(slug) && !keyed ? 'api' : 'refuse'
}

const classifyPath = (path: string, keyed: boolean): PublicVerdict => {
  if (!path.startsWith(API_PREFIX)) {
    return path === API_ROOT ? 'refuse' : 'allow'
  }
  return classifyApiPath(apiPathOf(path), keyed)
}

const keyVerdict = (path: string): PublicVerdict => {
  const { action, slug } = apiPathOf(path)
  return slug === USERS_SLUG && KEY_BLIND_SEGMENTS.has(action ?? '') ? 'refuse' : 'key'
}

const classifyPublicRequest = (pathname: string, headers: Headers): PublicVerdict => {
  const path = normalisedPath(pathname)
  if (path === null) {
    return 'refuse'
  }
  const keyed = carriesApiKey(headers)
  const verdict = classifyPath(path, keyed)
  if (verdict !== 'api' || !keyed) {
    return verdict
  }
  return keyVerdict(path)
}

const bucketOf = (verdict: PublicVerdict): PublicVerdict => (verdict === 'key' ? 'api' : verdict)

const rateLimitKeyFor = (verdict: PublicVerdict, headers: Headers): string | null => {
  const client = clientBucketOf(headers)
  return client === null ? null : `${bucketOf(verdict)}:${client}`
}

export {
  classifyPublicRequest,
  normalisedPath,
  PUBLIC_COLLECTION_SLUGS,
  PUBLIC_REFUSAL_MESSAGE,
  PUBLIC_ROOT_SEGMENTS,
  type PublicVerdict,
  RATE_LIMITED_MESSAGE,
  rateLimitKeyFor,
}
