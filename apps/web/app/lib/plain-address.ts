import { askedLanguage, LANGUAGE_PARAM } from '../i18n/language'
import { isIndexable } from './indexing'
import { askedTheme, THEME_PARAM } from './theme'

/**
 * The address without the choices in it that a cookie now keeps, or null where it holds none. A
 * bookmark or the Back button must not bring an older choice back. The language stays in the
 * address of a page that a search engine looks up. The phone app keeps no cookie, and iOS drops
 * its sign-in header on a redirect, so the addresses of the app are left as they are.
 */
export function plainAddress(request: Request): string | null {
  const address = new URL(request.url)
  if (
    request.method !== 'GET' ||
    address.pathname.startsWith('/api/') ||
    address.pathname.endsWith('.data')
  ) {
    return null
  }
  const kept = [
    ...(askedTheme(request) === null ? [] : [THEME_PARAM]),
    ...(askedLanguage(request) === null || isIndexable(address.pathname) ? [] : [LANGUAGE_PARAM]),
  ]
  for (const param of kept) {
    address.searchParams.delete(param)
  }
  return kept.length === 0 ? null : address.toString()
}
