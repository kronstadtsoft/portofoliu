import { redirect } from 'react-router'
import { loginTarget } from './cms.server'
import { tokenFromCookie } from './cookies.server'

export function loginRedirect(request: Request): Response {
  const target = loginTarget(new URL(request.url))
  const next = target === '' ? '' : `?next=${encodeURIComponent(target)}`
  return redirect(`/login${next}`)
}

export function requireToken(request: Request): string {
  const token = tokenFromCookie(request)
  if (token === null) {
    throw loginRedirect(request)
  }
  return token
}
