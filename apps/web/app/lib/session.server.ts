import { bytesFromBase64, DEFAULT_API_PLAN, SESSION_SECONDS } from '@portfolio/shared'
import { redirect } from 'react-router'
import { type CmsUser, cmsFetch, currentUser, loginTarget, pagePath } from './cms.server'
import {
  CMS_COOKIE,
  clearedSessionCookie,
  sessionCookie,
  tokenFromCookie,
  withSessionToken,
} from './cookies.server'
import { isSessionless } from './indexing'

function devFakeUser(env: Env): CmsUser | null {
  if (!import.meta.env.DEV) {
    return null
  }
  const email = env.DEV_FAKE_USER
  if (typeof email !== 'string' || email === '') {
    return null
  }
  return {
    id: 0,
    email,
    name: 'Dev preview',
    role: 'owner',
    status: 'active',
    verified: true,
    plan: DEFAULT_API_PLAN,
    hasPassword: true,
    providers: [],
  }
}

export function loginUrl(request: Request, ended: string | null): string {
  const target = loginTarget(new URL(request.url))
  const params = new URLSearchParams()
  if (ended !== null) {
    params.set('ended', ended)
  }
  if (target !== '') {
    params.set('next', target)
  }
  const query = params.toString()
  return query === '' ? '/login' : `/login?${query}`
}

/**
 * Where a visitor carrying no session cookie at all is sent. Someone who typed the
 * bare address has not asked for a page yet, so they get the landing; anyone
 * following a deep link already knows where they were going, so they get the form
 * with the destination kept.
 */
export function anonymousUrl(request: Request): string {
  return pagePath(new URL(request.url)) === '/' ? '/welcome' : loginUrl(request, null)
}

const endings = new WeakSet<object>()

/** Where a request whose session has ended goes: the form, saying so, with the dead cookie cleared. */
export function sessionEnded(request: Request): Response {
  const response = redirect(loginUrl(request, 'expired'), {
    headers: { 'Set-Cookie': clearedSessionCookie() },
  })
  endings.add(response)
  return response
}

/** Whether a value a loader or an action threw is `sessionEnded`'s redirect. */
export function isSessionEnd(thrown: unknown): boolean {
  return typeof thrown === 'object' && thrown !== null && endings.has(thrown)
}

export async function requireActiveUser(env: Env, request: Request): Promise<CmsUser> {
  const fake = devFakeUser(env)
  if (fake !== null) {
    return fake
  }
  const user = await currentUser(env, request)
  if (user === null) {
    throw tokenFromCookie(request) === null
      ? redirect(anonymousUrl(request))
      : sessionEnded(request)
  }
  if (user.status !== 'active') {
    throw redirect('/account-suspended')
  }
  return user
}

function secondsLeft(token: string): number | null {
  const [, claims] = token.split('.')
  if (claims === undefined) {
    return null
  }
  try {
    const { exp } = JSON.parse(new TextDecoder().decode(bytesFromBase64(claims))) as {
      exp?: unknown
    }
    return typeof exp === 'number' ? exp - Math.floor(Date.now() / 1000) : null
  } catch {
    return null
  }
}

export interface SlidSession {
  readonly request: Request
  readonly setCookie: string | null
}

/**
 * Once less than half of a session is left, refresh it before any loader runs: once per request,
 * however many loaders the request fans out to, and every loader then reads with the new token.
 * The token's own `exp` is only a hint here; the CMS checks the token. A refresh that fails
 * changes nothing, and the session simply runs out later.
 */
export async function slideSession(env: Env, request: Request): Promise<SlidSession> {
  const unchanged = { request, setCookie: null }
  if (isSessionless(new URL(request.url).pathname)) {
    return unchanged
  }
  const token = tokenFromCookie(request)
  const left = token === null ? null : secondsLeft(token)
  if (token === null || left === null || left <= 0 || left > SESSION_SECONDS / 2) {
    return unchanged
  }
  let body: { refreshedToken?: unknown; exp?: unknown }
  try {
    const response = await cmsFetch(env, '/api/users/refresh-token', {
      method: 'POST',
      headers: { Cookie: `${CMS_COOKIE}=${token}` },
    })
    if (!response.ok) {
      return unchanged
    }
    body = await response.json()
  } catch {
    return unchanged
  }
  if (typeof body.refreshedToken !== 'string' || typeof body.exp !== 'number') {
    return unchanged
  }
  const headers = new Headers(request.headers)
  headers.set('Cookie', withSessionToken(headers.get('Cookie') ?? '', body.refreshedToken))
  return {
    request: new Request(request, { headers }),
    setCookie: sessionCookie(body.refreshedToken, body.exp),
  }
}
