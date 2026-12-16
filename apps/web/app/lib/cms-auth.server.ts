import {
  ACCOUNT_SUSPENDED_CODE,
  LINK_EXPIRED_CODE,
  LINK_INVALID_CODE,
  REGISTRATION_FULL_CODE,
} from '@portfolio/shared'
import {
  asUser,
  type CmsError,
  type CmsUser,
  cmsFetch,
  firstError,
  NO_ERROR,
  postJson,
} from './cms.server'
import { asRecord, asText } from './cms-json'

export interface CmsActionResult {
  readonly ok: boolean
  readonly status: number
  readonly error: CmsError
}

interface LoginSuccess {
  readonly ok: true
  readonly token: string
  readonly exp: number
  readonly user: CmsUser
}

type LoginFailureKind = 'credentials' | 'unverified' | 'suspended' | 'unavailable'

interface LoginFailure {
  readonly ok: false
  readonly kind: LoginFailureKind
  readonly message: string
}

export type LoginResult = LoginSuccess | LoginFailure

export function refusedAsSuspended(error: CmsError): boolean {
  return error.data?.['code'] === ACCOUNT_SUSPENDED_CODE
}

export const UNAVAILABLE_MESSAGE =
  'We could not reach the sign-in service. Nothing was changed. Try again in a moment.'

const WRONG_CREDENTIALS: LoginFailure = {
  ok: false,
  kind: 'credentials',
  message: 'Wrong email or password.',
}

function loginFailure(status: number, error: CmsError): LoginFailure {
  // A CMS lockout is account-specific. Only the IP limiter may expose a 429.
  if (
    status === 429 ||
    error.name === 'LockedAuth' ||
    error.message.toLowerCase().includes('locked')
  ) {
    return WRONG_CREDENTIALS
  }
  if (refusedAsSuspended(error)) {
    return { ok: false, kind: 'suspended', message: error.message }
  }
  if (status === 403 && error.message.toLowerCase().includes('verify your email')) {
    return {
      ok: false,
      kind: 'unverified',
      message:
        'This membership is not set up yet. Open the link we emailed you to choose a password.',
    }
  }
  if (status === 401) {
    return WRONG_CREDENTIALS
  }
  return { ok: false, kind: 'unavailable', message: UNAVAILABLE_MESSAGE }
}

export async function login(env: Env, email: string, password: string): Promise<LoginResult> {
  let response: Response
  try {
    response = await postJson(env, '/api/users/login', { email, password })
  } catch {
    return { ok: false, kind: 'unavailable', message: UNAVAILABLE_MESSAGE }
  }
  if (!response.ok) {
    return loginFailure(response.status, await firstError(response))
  }
  try {
    const body = (await response.json()) as Record<string, unknown>
    const token = body['token']
    const exp = body['exp']
    const user = asUser(body['user'])
    if (typeof token !== 'string' || user === null) {
      return { ok: false, kind: 'unavailable', message: UNAVAILABLE_MESSAGE }
    }
    return { ok: true, token, exp: typeof exp === 'number' ? exp : 0, user }
  } catch {
    return { ok: false, kind: 'unavailable', message: UNAVAILABLE_MESSAGE }
  }
}

export type RegisterResult = 'sent' | 'full' | 'invalid' | 'unavailable'

export async function register(env: Env, email: string): Promise<RegisterResult> {
  let response: Response
  try {
    response = await postJson(env, '/api/users/register', { email })
  } catch {
    return 'unavailable'
  }
  if (response.ok) {
    return 'sent'
  }
  const error = await firstError(response)
  if (error.data?.['code'] === REGISTRATION_FULL_CODE) {
    return 'full'
  }
  return response.status === 400 ? 'invalid' : 'unavailable'
}

export type DeadLink = 'expired' | 'invalid'

export const isDeadLink = (value: unknown): value is DeadLink =>
  value === 'expired' || value === 'invalid'

async function emailIn(response: Response): Promise<string | null> {
  const body: unknown = await response.json().catch(() => null)
  return asText(asRecord(body)?.['email'])
}

async function deadLinkIn(response: Response): Promise<DeadLink | null> {
  const code = (await firstError(response)).data?.['code']
  if (code === LINK_EXPIRED_CODE) {
    return 'expired'
  }
  return code === LINK_INVALID_CODE ? 'invalid' : null
}

export type CompleteSignupResult =
  | { readonly ok: true; readonly email: string }
  | { readonly ok: false; readonly reason: DeadLink | 'password' | 'unavailable' }

export async function completeSignup(
  env: Env,
  input: { token: string; password: string; name: string },
): Promise<CompleteSignupResult> {
  let response: Response
  try {
    response = await postJson(env, '/api/users/complete-signup', input)
  } catch {
    return { ok: false, reason: 'unavailable' }
  }
  if (response.ok) {
    const email = await emailIn(response)
    return email === null ? { ok: false, reason: 'unavailable' } : { ok: true, email }
  }
  const dead = await deadLinkIn(response)
  if (dead !== null) {
    return { ok: false, reason: dead }
  }
  return { ok: false, reason: response.status === 400 ? 'password' : 'unavailable' }
}

export interface LinkOwner {
  readonly email: string | null
  readonly link: DeadLink | null
}

export const UNKNOWN_LINK_OWNER: LinkOwner = { email: null, link: null }

export async function linkAddress(
  env: Env,
  purpose: 'signup' | 'reset',
  token: string,
): Promise<LinkOwner> {
  let response: Response
  try {
    response = await postJson(env, '/api/users/link-address', { purpose, token })
  } catch {
    return UNKNOWN_LINK_OWNER
  }
  if (response.ok) {
    return { email: await emailIn(response), link: null }
  }
  return { email: null, link: await deadLinkIn(response) }
}

export async function resendVerification(env: Env, email: string): Promise<CmsActionResult> {
  const response = await cmsFetch(env, '/api/users/resend-verification', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })
  return {
    ok: response.ok,
    status: response.status,
    error: response.ok ? NO_ERROR : await firstError(response),
  }
}

export async function forgotPassword(env: Env, email: string): Promise<CmsActionResult> {
  const response = await postJson(env, '/api/users/forgot-password', { email })
  return {
    ok: response.ok,
    status: response.status,
    error: response.ok ? NO_ERROR : await firstError(response),
  }
}

export interface ResetResult extends CmsActionResult {
  readonly token: string | null
  readonly exp: number
  readonly user: CmsUser | null
}

export async function resetPassword(
  env: Env,
  token: string,
  password: string,
): Promise<ResetResult> {
  const response = await postJson(env, '/api/users/reset-password', { token, password })
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      error: await firstError(response),
      token: null,
      exp: 0,
      user: null,
    }
  }
  const body = (await response.json()) as Record<string, unknown>
  const issued = body['token']
  const exp = body['exp']
  return {
    ok: true,
    status: response.status,
    error: NO_ERROR,
    token: typeof issued === 'string' ? issued : null,
    exp: typeof exp === 'number' ? exp : 0,
    user: asUser(body['user']),
  }
}
