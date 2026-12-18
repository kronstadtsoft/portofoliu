import { getCloudflareContext } from '@opennextjs/cloudflare'
import {
  EDGE_CLIENT_HEADER,
  freshNonce,
  STRICT_TRANSPORT,
  STRICT_TRANSPORT_HEADER,
  withinRateLimit,
  workerLog,
} from '@portfolio/shared'
import { type NextRequest, NextResponse } from 'next/server'
import { accessConfigOf, gatedHeaders } from './auth/accessGate'
import { carriesFrontDoorSecret, carriesMcpFrontDoorSecret } from './auth/frontDoor'
import {
  classifyPublicRequest,
  normalisedPath,
  PUBLIC_REFUSAL_MESSAGE,
  type PublicVerdict,
  RATE_LIMITED_MESSAGE,
  rateLimitKeyFor,
} from './auth/publicApi'
import { productionBuild } from './env'
import { inListRefusal } from './inListGuard'

// Uncast, so a limiter renamed in wrangler.jsonc fails `pnpm typecheck` rather than failing
// open forever. The generated env is the only list of binding names.
const limiters = (): Partial<CloudflareEnv> => {
  try {
    return getCloudflareContext().env
  } catch {
    return {}
  }
}

const isUnder = (path: string, prefix: string): boolean =>
  path === prefix || path.startsWith(`${prefix}/`)

// The same set next.config.ts sends; set here too so a response the middleware answers itself,
// which never reaches the Next route, carries them as well.
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': "frame-ancestors 'none'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Referrer-Policy': 'no-referrer',
  [STRICT_TRANSPORT_HEADER]: STRICT_TRANSPORT,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
}

const PRIVATE_CACHE_CONTROL = 'private, no-store'

// The API answers JSON and stored files, never a page, so it can run under the same policy the
// artifact downloads carry. Whichever of the two layers wins, an uploaded file stays sandboxed.
const API_CSP = "default-src 'none'; sandbox; frame-ancestors 'none'"

type PathKind = 'api' | 'admin' | 'page'

const pathKindOf = (normalised: string | null): PathKind => {
  if (normalised === null || isUnder(normalised, '/api')) {
    return 'api'
  }
  return isUnder(normalised, '/admin') ? 'admin' : 'page'
}

const hardened = (response: NextResponse, kind: PathKind): NextResponse => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    response.headers.set(name, value)
  }
  if (kind === 'api') {
    response.headers.set('Content-Security-Policy', API_CSP)
  }
  if (kind !== 'page') {
    response.headers.set('Cache-Control', PRIVATE_CACHE_CONTROL)
  }
  return response
}

const refuse = (message: string, status: number): NextResponse =>
  hardened(NextResponse.json({ errors: [{ message }] }, { status }), 'api')

// `next dev` evaluates modules and injects scripts that no nonce covers.
const ENFORCES_ADMIN_SCRIPT_POLICY = productionBuild

// The one inline script Payload renders without a nonce. It picks the dark theme before the first
// paint when the browser asks for it. test/adminPolicy.test.ts fails when an upgrade changes it.
const THEME_SCRIPT = "'sha256-eW4XVtkvWTCtmjlnNAPE5rZMcNdfXCcVtmT7b4zs/SM='"

// Next reads the nonce out of the policy on the request and stamps it on every script the page
// renders; 'strict-dynamic' then admits the chunks those scripts load. Payload's admin needs
// nothing else: blob: covers the preview of a file being uploaded.
const adminPolicy = (nonce: string): string =>
  [
    "default-src 'self'",
    `script-src 'nonce-${nonce}' 'strict-dynamic' ${THEME_SCRIPT}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "form-action 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
  ].join('; ')

const pass = (kind: PathKind, forwarded: Headers): NextResponse => {
  if (kind !== 'admin' || !ENFORCES_ADMIN_SCRIPT_POLICY) {
    return hardened(NextResponse.next({ request: { headers: forwarded } }), kind)
  }
  const policy = adminPolicy(freshNonce())
  const headers = new Headers(forwarded)
  headers.set('Content-Security-Policy', policy)
  const response = hardened(NextResponse.next({ request: { headers } }), kind)
  response.headers.set('Content-Security-Policy', policy)
  return response
}

// Middleware runs before Payload, so `payload.logger` does not exist here yet.
const log = workerLog('portfolio-cms')

let accessOffLogged = false

// The edge sets CF-Connecting-IP on everything arriving at the custom domain, and a service
// binding never carries it (see wrangler.jsonc), so only public requests are gated.
const accessGated = async (request: NextRequest, kind: PathKind): Promise<Headers> => {
  if (kind === 'page' || request.headers.get(EDGE_CLIENT_HEADER) === null) {
    return request.headers
  }
  const access = accessConfigOf(limiters())
  if (access === null) {
    if (!accessOffLogged) {
      accessOffLogged = true
      log('info', 'cloudflare access check off: ACCESS_TEAM_DOMAIN or ACCESS_AUD is unset')
    }
    return request.headers
  }
  return await gatedHeaders(request.headers, access, (reason) => {
    log('warn', 'session ignored by the cloudflare access check', { reason })
  })
}

const verdictResponse = async (
  verdict: PublicVerdict,
  request: NextRequest,
  kind: PathKind,
): Promise<NextResponse> => {
  const admit = async () => pass(kind, await accessGated(request, kind))
  if (verdict === 'allow') {
    return await admit()
  }
  if (verdict === 'refuse') {
    return refuse(PUBLIC_REFUSAL_MESSAGE, 403)
  }
  const key = rateLimitKeyFor(verdict, request.headers)
  if (key === null) {
    return await admit()
  }
  const binding = verdict === 'auth' ? 'PUBLIC_AUTH_LIMITER' : 'PUBLIC_API_LIMITER'
  const allowed = await withinRateLimit({
    binding,
    key,
    limiter: limiters()[binding],
    log,
  })
  return allowed ? await admit() : refuse(RATE_LIMITED_MESSAGE, 429)
}

const METHOD_OVERRIDE_HEADERS = ['x-http-method-override', 'x-payload-http-method-override']

const MAX_OVERRIDE_BODY_BYTES = 64 * 1024

const OVERRIDE_TOO_LARGE_MESSAGE = 'The method-override query body is too large.'

const readBoundedText = async (request: Request, maxBytes: number): Promise<string | null> => {
  const clone = request.clone()
  if (clone.body === null) {
    return ''
  }
  const reader = clone.body.getReader()
  const decoder = new TextDecoder()
  let total = 0
  let out = ''
  try {
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      total += next.value.byteLength
      if (total > maxBytes) {
        // Do not await cancel on a cloned tee branch: the sibling branch is unread until the
        // middleware returns 400, so awaiting cancel deadlocks in undici/workerd.
        void reader.cancel().catch(() => undefined)
        return null
      }
      out += decoder.decode(next.value, { stream: true })
    }
    return out + decoder.decode()
  } finally {
    reader.releaseLock()
  }
}

const methodOverrideInListRefusal = async (
  request: NextRequest,
  url: URL,
): Promise<string | null> => {
  if (request.method !== 'POST') {
    return null
  }
  const isGetOverride = METHOD_OVERRIDE_HEADERS.some(
    (name) => request.headers.get(name)?.trim().toUpperCase() === 'GET',
  )
  if (!isGetOverride) {
    return null
  }
  const contentType = request.headers.get('content-type')?.toLowerCase() ?? ''
  if (!contentType.includes('application/x-www-form-urlencoded')) {
    return null
  }
  const declared = Number(request.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > MAX_OVERRIDE_BODY_BYTES) {
    return OVERRIDE_TOO_LARGE_MESSAGE
  }
  const body = await readBoundedText(request, MAX_OVERRIDE_BODY_BYTES)
  if (body === null) {
    return OVERRIDE_TOO_LARGE_MESSAGE
  }
  const bodyParams = new URLSearchParams(body)
  const merged = new URLSearchParams(url.searchParams)
  for (const [key, value] of bodyParams) {
    merged.append(key, value)
  }
  // Payload's handleEndpoints appends `?${body}` verbatim onto request.url; check both the exact
  // concatenated query and the merged parameter count so split or concatenated lists cannot slip by.
  const concatenated = new URL(`${request.url}?${body}`).searchParams
  return inListRefusal(bodyParams) ?? inListRefusal(merged) ?? inListRefusal(concatenated)
}

export async function middleware(request: NextRequest): Promise<NextResponse> {
  const url = new URL(request.url)
  const normalised = normalisedPath(url.pathname)
  // A path that cannot be read one unambiguous way is treated as API traffic, so it is refused
  // below rather than waved through as a page.
  const kind = pathKindOf(normalised)
  const inList =
    kind === 'api'
      ? (inListRefusal(url.searchParams) ?? (await methodOverrideInListRefusal(request, url)))
      : null
  if (inList !== null) {
    return refuse(inList, 400)
  }

  if (await carriesFrontDoorSecret(request.headers)) {
    return pass(kind, request.headers)
  }

  if (normalised === '/api/api-keys/grant' && (await carriesMcpFrontDoorSecret(request.headers))) {
    return pass(kind, request.headers)
  }

  return verdictResponse(classifyPublicRequest(url.pathname, request.headers), request, kind)
}

// Every route but Next's own static output: a percent-encoded `/%61pi/...` has to reach the
// classifier too, and the admin pages get the same headers as the API.
export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon\\.svg).*)'],
}
