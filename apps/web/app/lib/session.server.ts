import { DEFAULT_API_PLAN } from '@portfolio/shared'
import { redirect } from 'react-router'
import { type CmsUser, currentUser, loginTarget, pagePath } from './cms.server'
import { clearedSessionCookie, tokenFromCookie } from './cookies.server'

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

export async function requireActiveUser(env: Env, request: Request): Promise<CmsUser> {
  const fake = devFakeUser(env)
  if (fake !== null) {
    return fake
  }
  const user = await currentUser(env, request)
  if (user === null) {
    if (tokenFromCookie(request) === null) {
      throw redirect(anonymousUrl(request))
    }
    throw redirect(loginUrl(request, 'expired'), {
      headers: { 'Set-Cookie': clearedSessionCookie() },
    })
  }
  if (user.status !== 'active') {
    throw redirect('/account-suspended')
  }
  return user
}
