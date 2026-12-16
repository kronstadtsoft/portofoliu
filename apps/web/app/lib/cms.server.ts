import {
  APP_SURFACE_HEADER,
  type ApiPlan,
  CMS_ORIGIN,
  DEFAULT_API_PLAN,
  FRONT_DOOR_HEADER,
  isApiPlan,
  MEMBER_SURFACE,
  USER_ROLES,
  USER_STATUSES,
  type UserRole,
  type UserStatus,
} from '@portfolio/shared'
import { CMS_COOKIE, tokenFromCookie } from './cookies.server'

export interface CmsUser {
  readonly id: number
  readonly email: string
  readonly name: string | null
  readonly role: UserRole
  readonly status: UserStatus
  readonly verified: boolean
  readonly plan: ApiPlan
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

export function cmsFetch(env: Env, path: string, init?: RequestInit): Promise<Response> {
  const dev = devOrigin(env)
  const headers = new Headers(init?.headers)
  headers.set('Origin', dev ?? CMS_ORIGIN)
  headers.set(FRONT_DOOR_HEADER, env.SIGNUP_SECRET ?? '')
  headers.set(APP_SURFACE_HEADER, MEMBER_SURFACE)
  const request: RequestInit = { ...init, headers }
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
  }
}

export async function currentUser(env: Env, request: Request): Promise<CmsUser | null> {
  const token = tokenFromCookie(request)
  if (token === null) {
    return null
  }
  const response = await cmsFetch(env, '/api/users/me', {
    headers: { Cookie: `${CMS_COOKIE}=${token}` },
  })
  if (!response.ok) {
    return null
  }
  const body = (await response.json()) as Record<string, unknown>
  return asUser(body['user'])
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
