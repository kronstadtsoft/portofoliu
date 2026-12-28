import { addressLimitKey, clientBucketOf, withinRateLimit } from '@portfolio/shared'
import { phrase } from '../i18n/text'
import { log } from './log.server'
import { isMobileApiPath, rejectBrowserOriginOnMobileApi } from './mobile-auth.server'
import { TURNSTILE_FIELD, type TurnstileAction } from './turnstile'
import {
  TURNSTILE_FAILED_MESSAGE,
  TURNSTILE_PENDING_MESSAGE,
  TURNSTILE_UNCONFIGURED_MESSAGE,
  verifyTurnstile,
} from './turnstile.server'

const UNKNOWN_CLIENT = 'unknown'

const REFUSED = 403

const RATE_LIMITED = 429

const UNCONFIGURED = 503

const RATE_LIMITED_MESSAGE = phrase(
  'Too many attempts from this connection. Wait a minute and try again.',
)

const CROSS_SITE_MESSAGE = phrase('This form was submitted from somewhere else and was refused.')

export function rejectCrossOrigin(request: Request): Response | null {
  const { pathname } = new URL(request.url)
  if (isMobileApiPath(pathname)) {
    return rejectBrowserOriginOnMobileApi(request)
  }
  // Apple Sign In (`response_mode=form_post`) delivers its OIDC callback as a cross-site POST from
  // `https://appleid.apple.com`; the route verifies its AES-256-GCM sealed `state`, CSRF cookie,
  // and RS256 ID token + nonce directly.
  if (pathname === '/auth/apple/callback' && request.method === 'POST') {
    return null
  }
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
  `${action}:${clientBucketOf(request.headers) ?? UNKNOWN_CLIENT}`

type PublicFormAction = TurnstileAction | 'reset-password' | 'complete-signup' | 'two-step'

type PublicFormGuard =
  | {
      action: TurnstileAction
      binding: LimiterBinding
      challenge: true
      everyone?: LimiterBinding
    }
  // The human check is asked for only once the address typed into the form passes its own
  // limit. Nobody is refused for it, so nobody can keep another person out by trying their
  // address; the answer is the same whether or not the address belongs to anyone.
  | {
      action: TurnstileAction
      binding: LimiterBinding
      challenge: 'busy-address'
      address: LimiterBinding
    }
  | { action: PublicFormAction; binding: LimiterBinding; challenge: false }

const EVERYONE_BUSY_MESSAGE = phrase(
  'Too many people are doing this at once. Wait a minute and try again.',
)

const BUSY_ADDRESS_MESSAGE = phrase(
  'This address has been tried several times in the last minute. Complete the human check, then sign in again.',
)

type PublicFormResult =
  | { ok: true; form: FormData; challenged: boolean }
  | { ok: false; error: string; status: number; challenged: boolean }

type Refusal = Extract<PublicFormResult, { ok: false }>

const refusal = (error: string, status: number, challenged = false): Refusal => ({
  ok: false,
  error,
  status,
  challenged,
})

async function challengeRefusal(
  env: Env,
  request: Request,
  form: FormData,
  action: TurnstileAction,
  missing: string,
): Promise<Refusal | null> {
  const outcome = await verifyTurnstile(
    env,
    request,
    String(form.get(TURNSTILE_FIELD) ?? ''),
    action,
  )
  if (outcome === 'unconfigured') {
    return refusal(TURNSTILE_UNCONFIGURED_MESSAGE, UNCONFIGURED, true)
  }
  if (outcome === 'missing') {
    return refusal(missing, REFUSED, true)
  }
  return outcome === 'failed' ? refusal(TURNSTILE_FAILED_MESSAGE, REFUSED, true) : null
}

async function busyAddress(
  env: Env,
  form: FormData,
  guard: { action: string; address: LimiterBinding },
) {
  const secret = env.SIGNUP_SECRET
  if (secret === undefined || secret === '') {
    log('error', 'SIGNUP_SECRET is not set, so sign-in is not limited per address.')
    return false
  }
  const within = await withinRateLimit({
    binding: guard.address,
    key: await addressLimitKey(secret, guard.action, String(form.get('email') ?? '')),
    limiter: env[guard.address],
    log,
  })
  return !within
}

export async function guardPublicForm(
  env: Env,
  request: Request,
  guard: PublicFormGuard,
): Promise<PublicFormResult> {
  const form = await request.formData()
  // A form sent before its human check finished asks nothing of the CMS, so it is answered
  // before the rate limit and does not use up one of the person's few attempts.
  if (guard.challenge === true && String(form.get(TURNSTILE_FIELD) ?? '') === '') {
    const refused = await challengeRefusal(
      env,
      request,
      form,
      guard.action,
      TURNSTILE_PENDING_MESSAGE,
    )
    if (refused !== null) {
      return refused
    }
  }
  const allowed = await withinRateLimit({
    binding: guard.binding,
    key: rateLimitKey(request, guard.action),
    limiter: env[guard.binding],
    log,
  })
  if (!allowed) {
    return refusal(RATE_LIMITED_MESSAGE, RATE_LIMITED)
  }
  if (guard.challenge === false) {
    return { ok: true, form, challenged: false }
  }
  if (guard.challenge === 'busy-address') {
    if (!(await busyAddress(env, form, guard))) {
      return { ok: true, form, challenged: false }
    }
    const refused = await challengeRefusal(env, request, form, guard.action, BUSY_ADDRESS_MESSAGE)
    return refused ?? { ok: true, form, challenged: true }
  }
  const refused = await challengeRefusal(env, request, form, guard.action, TURNSTILE_FAILED_MESSAGE)
  if (refused !== null) {
    return refused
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
      return refusal(EVERYONE_BUSY_MESSAGE, RATE_LIMITED)
    }
  }
  return { ok: true, form, challenged: false }
}
