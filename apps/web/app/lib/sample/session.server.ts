import type { MiddlewareFunction } from 'react-router'
import { redirect } from 'react-router'
import { loginTarget, pagePath } from '../cms.server'
import { hasSampleCookie, tokenFromCookie } from '../cookies.server'
import { UNSAVED_PARAM } from './notice'

/** Pages about a membership, which a visitor does not have. They ask for a sign-in as ever. */
const MEMBERS_ONLY = ['/settings', '/assistant', '/connect']

/** The path as the router matches it: decoded, and in any case. */
const routedPath = (url: URL): string => {
  const path = pagePath(url)
  try {
    return decodeURIComponent(path).toLowerCase()
  } catch {
    return path
  }
}

/** Who the pages greet while a visitor looks around. */
export const SAMPLE_VIEWER = { email: 'demo@example.com', role: 'member' } as const

/**
 * Whether this request is answered from the sample ledger. A session always wins, and its first
 * request clears the sample's cookie (`workers/app.ts`), so no member comes back to the sample.
 */
export function showsSample(request: Request): boolean {
  if (tokenFromCookie(request) !== null || !hasSampleCookie(request)) {
    return false
  }
  const path = routedPath(new URL(request.url))
  return !MEMBERS_ONLY.some((closed) => path === closed || path.startsWith(`${closed}/`))
}

/**
 * Turns every form of the sample back to its own page, which then says that nothing was saved.
 * Stopping here keeps an action from looking up a symbol or a price for a visitor.
 */
export const refuseSampleWrites: MiddlewareFunction<Response> = ({ request }) => {
  if (['GET', 'HEAD'].includes(request.method) || !showsSample(request)) {
    return
  }
  const page = new URL(loginTarget(new URL(request.url)) || '/', request.url)
  page.searchParams.set(UNSAVED_PARAM, '1')
  throw redirect(`${page.pathname}${page.search}`)
}
