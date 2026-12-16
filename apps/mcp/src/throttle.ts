import { withinRateLimit } from '@portfolio/shared'
import { log } from './log'

const RATE_LIMITED = 429

const RETRY_AFTER_SECONDS = 60

const EDGE_CLIENT_HEADER = 'CF-Connecting-IP'

type ThrottledRoute = 'authorize' | 'callback' | 'register' | 'token'

const ROUTES: Record<string, ThrottledRoute> = {
  '/authorize': 'authorize',
  '/callback': 'callback',
  '/register': 'register',
  '/token': 'token',
}

const JSON_ROUTES: ReadonlySet<ThrottledRoute> = new Set(['register', 'token'])

const REFUSALS: Record<ThrottledRoute, string> = {
  authorize:
    'Too many connection attempts from this connection. Wait a minute, then start the ' +
    'connection again from your MCP client.',
  callback:
    'Too many connection confirmations from this connection. Wait a minute, then start the ' +
    'connection again from your MCP client.',
  register: 'Too many client registrations from this connection. Wait a minute and try again.',
  token: 'Too many token requests from this connection. Wait a minute and try again.',
}

const throttledRoute = (request: Request): ThrottledRoute | null =>
  ROUTES[new URL(request.url).pathname] ?? null

const rateLimitKey = (request: Request, route: ThrottledRoute): string | null => {
  const client = request.headers.get(EDGE_CLIENT_HEADER)

  return client === null || client === '' ? null : `${route}:${client}`
}

const isJsonRoute = (route: ThrottledRoute): boolean => JSON_ROUTES.has(route)

const refusalBody = (route: ThrottledRoute): string =>
  isJsonRoute(route)
    ? JSON.stringify({ error: 'temporarily_unavailable', error_description: REFUSALS[route] })
    : REFUSALS[route]

const refusalType = (route: ThrottledRoute): string =>
  isJsonRoute(route) ? 'application/json' : 'text/plain; charset=utf-8'

const refuse = (route: ThrottledRoute, origin: string | null): Response =>
  new Response(refusalBody(route), {
    status: RATE_LIMITED,
    headers: {
      'content-type': refusalType(route),
      'cache-control': 'no-store',
      'Retry-After': String(RETRY_AFTER_SECONDS),
      ...(isJsonRoute(route) && origin
        ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Expose-Headers': 'Retry-After' }
        : {}),
    },
  })

const BINDINGS: Record<
  ThrottledRoute,
  'PUBLIC_REGISTER_LIMITER' | 'PUBLIC_TOKEN_LIMITER' | 'PUBLIC_AUTHORIZE_LIMITER'
> = {
  authorize: 'PUBLIC_AUTHORIZE_LIMITER',
  callback: 'PUBLIC_AUTHORIZE_LIMITER',
  register: 'PUBLIC_REGISTER_LIMITER',
  token: 'PUBLIC_TOKEN_LIMITER',
}

const rateLimited = async (request: Request, env: Env): Promise<Response | null> => {
  const route = throttledRoute(request)

  if (route === null || request.method === 'OPTIONS') {
    return null
  }

  const key = rateLimitKey(request, route)

  if (key === null) {
    return null
  }

  const binding = BINDINGS[route]

  const allowed = await withinRateLimit({
    binding,
    key,
    limiter: env[binding],
    log,
  })

  return allowed ? null : refuse(route, request.headers.get('Origin'))
}

export type { ThrottledRoute }
export { RETRY_AFTER_SECONDS, rateLimited }
