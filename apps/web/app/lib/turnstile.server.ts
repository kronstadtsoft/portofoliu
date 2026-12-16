import { WEB_ORIGIN } from '@portfolio/shared'
import { TURNSTILE_FIELD, type TurnstileAction } from './turnstile'

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'

const SITEVERIFY_TIMEOUT_MS = 10_000

const MAX_TOKEN_LENGTH = 2048

export type TurnstileOutcome = 'ok' | 'failed' | 'missing' | 'unconfigured'

export const TURNSTILE_FAILED_MESSAGE =
  'The human check did not pass. Reload the page and try once more.'

export const TURNSTILE_PENDING_MESSAGE =
  'The human check has not finished yet. Wait a second and press again.'

export const TURNSTILE_UNCONFIGURED_MESSAGE =
  'This form is closed because its bot protection is not configured on this deployment. ' +
  'Nothing was sent.'

interface SiteverifyResult {
  readonly success?: unknown
  readonly action?: unknown
  readonly hostname?: unknown
  readonly metadata?: { readonly result_with_testing_key?: unknown }
}

function isTestingKeyResult(result: SiteverifyResult): boolean {
  return import.meta.env.DEV && result.metadata?.result_with_testing_key === true
}

export function turnstileSiteKey(env: Env): string | null {
  const key = env.TURNSTILE_SITE_KEY ?? ''
  return key === '' ? null : key
}

function expectedHostnames(env: Env): ReadonlySet<string> {
  const configured = (env.TURNSTILE_HOSTNAMES ?? '')
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter((name) => name !== '')
  if (configured.length > 0) {
    return new Set(configured)
  }
  const production = new URL(WEB_ORIGIN).hostname
  return import.meta.env.DEV
    ? new Set([production, 'localhost', '127.0.0.1'])
    : new Set([production])
}

async function siteverify(
  secret: string,
  token: string,
  clientIp: string | null,
): Promise<SiteverifyResult | null> {
  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
      body: new URLSearchParams({
        secret,
        response: token,
        ...(clientIp === null ? {} : { remoteip: clientIp }),
      }),
    })
    if (!response.ok) {
      return null
    }
    return (await response.json()) as SiteverifyResult
  } catch {
    return null
  }
}

export async function verifyTurnstile(
  env: Env,
  request: Request,
  form: FormData,
  action: TurnstileAction,
): Promise<TurnstileOutcome> {
  const secret = env.TURNSTILE_SECRET ?? ''
  if (secret === '' || turnstileSiteKey(env) === null) {
    return 'unconfigured'
  }

  const token = String(form.get(TURNSTILE_FIELD) ?? '')
  if (token === '') {
    return 'missing'
  }
  const hostnames = expectedHostnames(env)
  if (token.length > MAX_TOKEN_LENGTH || hostnames.size === 0) {
    return 'failed'
  }

  const result = await siteverify(secret, token, request.headers.get('CF-Connecting-IP'))
  if (result === null || result.success !== true) {
    return 'failed'
  }
  if (isTestingKeyResult(result)) {
    return 'ok'
  }
  if (result.action !== action) {
    return 'failed'
  }
  const hostname = typeof result.hostname === 'string' ? result.hostname.toLowerCase() : ''
  return hostnames.has(hostname) ? 'ok' : 'failed'
}
