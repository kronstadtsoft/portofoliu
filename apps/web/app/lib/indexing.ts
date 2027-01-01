export const INDEXABLE_PAGES = ['/welcome', '/assistants', '/privacy', '/terms'] as const

export type IndexablePage = (typeof INDEXABLE_PAGES)[number]

export const isIndexable = (pathname: string): boolean =>
  INDEXABLE_PAGES.some((path) => path === pathname)

export const CRAWLER_FILES = ['/robots.txt', '/sitemap.xml', '/llms.txt'] as const

// Publicly reachable auth and status screens stay crawlable so search engines can read
// their X-Robots-Tag: noindex, nofollow header instead of indexing bare URLs blind.
export const CRAWLABLE_NOINDEX_PREFIXES = [
  '/login',
  '/signup',
  '/verify',
  '/forgot-password',
  '/reset-password',
  '/account-suspended',
  '/farewell',
  '/feed.ics',
  '/.well-known/openai-apps-challenge',
] as const

export const DISALLOWED_PREFIXES = [
  '/logout',
  '/dev-login',
  '/version',
  '/sample',
  '/accounts',
  '/holdings',
  '/research',
  '/templates',
  '/policy',
  '/calendar',
  '/targets',
  '/transactions',
  '/return',
  '/summary',
  '/alerts',
  '/exposure',
  '/settings',
  '/assistant',
  '/connect',
  '/artifacts',
  '/design',
  '/mobile-auth',
  '/human-check',
  '/api/mobile',
  '/auth',
] as const

const SESSIONLESS_PATHS: readonly string[] = [
  ...INDEXABLE_PAGES,
  ...CRAWLER_FILES,
  ...CRAWLABLE_NOINDEX_PREFIXES,
  '/logout',
  '/dev-login',
  '/version',
  '/sample',
  '/api/mobile',
  '/auth',
]

/**
 * A path that reads nothing of a member's ledger. It must not wait for the CMS to extend the
 * session, and a public file must not carry a session cookie into a shared cache.
 */
export function isSessionless(pathname: string): boolean {
  const path = pathname.replace(/\.data$/, '')
  return SESSIONLESS_PATHS.some((open) => path === open || path.startsWith(`${open}/`))
}

export const ROBOTS_TAG_HEADER = 'X-Robots-Tag'

export const NOINDEX = 'noindex, nofollow'

const OPEN_PATHS: ReadonlySet<string> = new Set<string>([...INDEXABLE_PAGES, ...CRAWLER_FILES])

const REDIRECT_MIN = 300

const REDIRECT_MAX = 399

const isRedirect = (status: number): boolean => status >= REDIRECT_MIN && status <= REDIRECT_MAX

const redirectsToWelcome = (requestUrl: URL, location: string | null): boolean => {
  if (location === null || location === '') {
    return false
  }
  try {
    const resolved = new URL(location, requestUrl)
    return resolved.origin === requestUrl.origin && resolved.pathname === '/welcome'
  } catch {
    return false
  }
}

export function wantsNoindex(
  requestUrl: URL,
  status: number,
  location: string | null = null,
): boolean {
  if (OPEN_PATHS.has(requestUrl.pathname)) {
    return false
  }
  return !(
    requestUrl.pathname === '/' &&
    isRedirect(status) &&
    redirectsToWelcome(requestUrl, location)
  )
}

export function markUnindexed(request: Request, response: Response): Response {
  const url = new URL(request.url)
  if (wantsNoindex(url, response.status, response.headers.get('Location'))) {
    response.headers.set(ROBOTS_TAG_HEADER, NOINDEX)
  }
  return response
}
