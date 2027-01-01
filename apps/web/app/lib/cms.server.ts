import {
  APP_SURFACE_HEADER,
  type ApiPlan,
  CMS_ORIGIN,
  DEFAULT_API_PLAN,
  FRONT_DOOR_HEADER,
  isApiPlan,
  isSocialProvider,
  MEMBER_SURFACE,
  type SocialProvider,
  USER_ROLES,
  USER_STATUSES,
  type UserRole,
  type UserStatus,
} from '@portfolio/shared'
import { CMS_UNAVAILABLE } from './cms-read'
import { CMS_COOKIE, tokenFromCookie } from './cookies.server'

export interface CmsUser {
  readonly id: number
  readonly email: string
  readonly name: string | null
  readonly role: UserRole
  readonly status: UserStatus
  readonly verified: boolean
  readonly plan: ApiPlan
  readonly hasPassword: boolean
  readonly providers: readonly SocialProvider[]
}

function devOrigin(env: Env): string | null {
  if (!import.meta.env.DEV || env.CMS_DEV_URL === undefined || env.CMS_DEV_URL === '') {
    return null
  }
  return env.CMS_DEV_URL.replace(/\/+$/, '')
}

export function cmsOrigin(env: Env): string {
  return devOrigin(env) ?? CMS_ORIGIN
}

const CMS_TIMEOUT_MS = 10_000

// Building an export archive or erasing a membership walks every row the member owns, and an
// import looks up and saves up to two hundred holdings, or fifty transactions.
const SLOW_PATHS: ReadonlySet<string> = new Set([
  '/api/users/export',
  '/api/users/delete-membership',
  '/api/holdings/import',
  '/api/transactions/import',
])

const SLOW_TIMEOUT_MS = 60_000

export function cmsFetch(env: Env, path: string, init?: RequestInit): Promise<Response> {
  const dev = devOrigin(env)
  const headers = new Headers(init?.headers)
  headers.set('Origin', dev ?? CMS_ORIGIN)
  headers.set(FRONT_DOOR_HEADER, env.SIGNUP_SECRET ?? '')
  headers.set(APP_SURFACE_HEADER, MEMBER_SURFACE)
  const timeout = SLOW_PATHS.has(path) ? SLOW_TIMEOUT_MS : CMS_TIMEOUT_MS
  const request: RequestInit = { signal: AbortSignal.timeout(timeout), ...init, headers }
  if (dev !== null) {
    return fetch(`${dev}${path}`, request)
  }
  return env.CMS.fetch(`${CMS_ORIGIN}${path}`, request)
}

export function postJson(env: Env, path: string, body: unknown): Promise<Response> {
  return cmsFetch(env, path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export interface CmsError {
  readonly name: string
  readonly message: string
  readonly data: Record<string, unknown> | null
  readonly parsed: boolean
}

export const NO_ERROR: CmsError = { name: '', message: '', data: null, parsed: false }

export async function firstError(response: Response): Promise<CmsError> {
  try {
    const body = (await response.json()) as {
      errors?: { name?: unknown; message?: unknown; data?: unknown }[]
    }
    const first = body.errors?.[0]
    if (first === undefined) {
      return NO_ERROR
    }
    const data =
      typeof first.data === 'object' && first.data !== null
        ? (first.data as Record<string, unknown>)
        : null
    return {
      name: typeof first.name === 'string' ? first.name : '',
      message: typeof first.message === 'string' ? first.message : '',
      data,
      parsed: true,
    }
  } catch {
    return NO_ERROR
  }
}

export function asUser(value: unknown): CmsUser | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const record = value as Record<string, unknown>
  const id = record['id']
  const email = record['email']
  const role = record['role']
  const status = record['status']
  if (typeof id !== 'number' || typeof email !== 'string') {
    return null
  }
  if (!USER_ROLES.includes(role as UserRole)) {
    return null
  }
  return {
    id,
    email,
    name: typeof record['name'] === 'string' ? record['name'] : null,
    role: role as UserRole,
    status: USER_STATUSES.includes(status as UserStatus) ? (status as UserStatus) : 'suspended',
    verified: record['_verified'] === true,
    plan: isApiPlan(record['plan']) ? record['plan'] : DEFAULT_API_PLAN,
    hasPassword: record['hasPassword'] !== false,
    providers: Array.isArray(record['identities'])
      ? Array.from(
          new Set(
            record['identities'].flatMap((entry) => {
              const prov =
                typeof entry === 'object' && entry !== null
                  ? (entry as Record<string, unknown>)['provider']
                  : null
              return isSocialProvider(prov) ? [prov] : []
            }),
          ),
        )
      : [],
  }
}

export type SessionState =
  | { readonly kind: 'user'; readonly user: CmsUser }
  | { readonly kind: 'anonymous' }
  | { readonly kind: 'unavailable' }

const ANONYMOUS: SessionState = { kind: 'anonymous' }

const UNAVAILABLE: SessionState = { kind: 'unavailable' }

const UNAUTHORIZED = 401

/**
 * Only the CMS saying "nobody" ends a session. A CMS that fails, times out or cannot be
 * reached says nothing about the session, so the cookie stays and the page shows an outage.
 */
export async function sessionState(env: Env, request: Request): Promise<SessionState> {
  const token = tokenFromCookie(request)
  if (token === null) {
    return ANONYMOUS
  }
  try {
    const response = await cmsFetch(env, '/api/users/me', {
      headers: { Cookie: `${CMS_COOKIE}=${token}` },
    })
    if (response.status === UNAUTHORIZED) {
      return ANONYMOUS
    }
    if (!response.ok) {
      return UNAVAILABLE
    }
    const user = asUser(((await response.json()) as Record<string, unknown>)['user'])
    return user === null ? ANONYMOUS : { kind: 'user', user }
  } catch {
    return UNAVAILABLE
  }
}

function cmsUnavailable(): Response {
  return new Response(CMS_UNAVAILABLE, { status: 503, statusText: 'Service Unavailable' })
}

export async function currentUser(env: Env, request: Request): Promise<CmsUser | null> {
  const state = await sessionState(env, request)
  if (state.kind === 'unavailable') {
    throw cmsUnavailable()
  }
  return state.kind === 'user' ? state.user : null
}

export async function revokeCmsSession(env: Env, request: Request): Promise<void> {
  const token = tokenFromCookie(request)
  if (token === null) {
    return
  }
  try {
    await cmsFetch(env, '/api/users/logout', {
      method: 'POST',
      headers: { Cookie: `${CMS_COOKIE}=${token}` },
    })
  } catch {
    return
  }
}

const ROUTER_ROUTES_PARAM = '_routes'

const ROUTER_INDEX_PARAM = 'index'

export function pagePath(url: URL): string {
  return url.pathname.endsWith('/_.data')
    ? url.pathname.replace(/_\.data$/, '')
    : url.pathname.replace(/\.data$/, '')
}

export function loginTarget(url: URL): string {
  const pathname = pagePath(url)
  const params = new URLSearchParams()
  for (const [key, value] of url.searchParams) {
    const drop = key === ROUTER_ROUTES_PARAM || (key === ROUTER_INDEX_PARAM && value === '')
    if (!drop) {
      params.append(key, value)
    }
  }
  const query = params.toString()
  if (pathname === '/' && query === '') {
    return ''
  }
  return query === '' ? pathname : `${pathname}?${query}`
}

export function safeNext(next: string | null): string {
  if (next === null) {
    return '/'
  }
  try {
    const url = new URL(next, 'https://next.invalid')
    if (url.origin !== 'https://next.invalid' || url.pathname.startsWith('//')) {
      return '/'
    }
    return `${url.pathname}${url.search}`
  } catch {
    return '/'
  }
}
