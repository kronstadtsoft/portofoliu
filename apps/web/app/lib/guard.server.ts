import { withinRateLimit } from '@portfolio/shared'
import { log } from './log.server'
import type { TurnstileAction } from './turnstile'
import {
  TURNSTILE_FAILED_MESSAGE,
  TURNSTILE_UNCONFIGURED_MESSAGE,
  verifyTurnstile,
} from './turnstile.server'

const UNKNOWN_CLIENT = 'unknown'

const REFUSED = 403

const RATE_LIMITED = 429

const UNCONFIGURED = 503

const RATE_LIMITED_MESSAGE = 'Too many attempts from this connection. Wait a minute and try again.'

const CROSS_SITE_MESSAGE = 'This form was submitted from somewhere else and was refused.'

export function rejectCrossOrigin(request: Request): Response | null {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    return null
  }
  const site = request.headers.get('Sec-Fetch-Site')
  const origin = request.headers.get('Origin')
  if (
    (site === null && origin === null) ||
    (site !== null && site !== 'same-origin' && site !== 'none') ||
    (origin !== null && origin !== new URL(request.url).origin)
  ) {
    return new Response(CROSS_SITE_MESSAGE, { status: REFUSED, statusText: 'Forbidden' })
  }
  return null
}

type LimiterBinding = {
  [Name in keyof Env]-?: NonNullable<Env[Name]> extends RateLimit ? Name : never
}[keyof Env]

const rateLimitKey = (request: Request, action: string): string =>
  `${action}:${request.headers.get('CF-Connecting-IP') ?? UNKNOWN_CLIENT}`

type PublicFormAction = TurnstileAction | 'login' | 'reset-password' | 'complete-signup'

type PublicFormGuard =
  | {
      action: TurnstileAction
      binding: LimiterBinding
      challenge: true
      everyone?: LimiterBinding
    }
  | { action: PublicFormAction; binding: LimiterBinding; challenge: false }

const EVERYONE_BUSY_MESSAGE = 'Too many people are doing this at once. Wait a minute and try again.'

type PublicFormResult = { ok: true; form: FormData } | { ok: false; error: string; status: number }

export async function guardPublicForm(
  env: Env,
  request: Request,
  guard: PublicFormGuard,
): Promise<PublicFormResult> {
  const allowed = await withinRateLimit({
    binding: guard.binding,
    key: rateLimitKey(request, guard.action),
    limiter: env[guard.binding],
    log,
  })
  if (!allowed) {
    return { ok: false, error: RATE_LIMITED_MESSAGE, status: RATE_LIMITED }
  }
  const form = await request.formData()
  if (!guard.challenge) {
    return { ok: true, form }
  }
  const outcome = await verifyTurnstile(env, request, form, guard.action)
  if (outcome === 'unconfigured') {
    return { ok: false, error: TURNSTILE_UNCONFIGURED_MESSAGE, status: UNCONFIGURED }
  }
  if (outcome === 'failed') {
    return { ok: false, error: TURNSTILE_FAILED_MESSAGE, status: REFUSED }
  }
  // After Turnstile, so that only requests that passed it count against the shared limit and
  // a bot flood cannot lock real people out.
  if (guard.everyone !== undefined) {
    const room = await withinRateLimit({
      binding: guard.everyone,
      key: `${guard.action}:all`,
      limiter: env[guard.everyone],
      log,
    })
    if (!room) {
      return { ok: false, error: EVERYONE_BUSY_MESSAGE, status: RATE_LIMITED }
    }
  }
  return { ok: true, form }
}
