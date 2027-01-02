import { SESSION_SECONDS, SIGNUP_LINK_HOURS, TWO_STEP_CHALLENGE_SECONDS } from '@portfolio/shared'
import { askedLanguage, keptLanguage, LANGUAGE_COOKIE } from '../i18n/language'
import { cookieValue } from './cookie-value'
import { HIDE_AMOUNTS_COOKIE } from './hide-amounts'
import { askedTheme, keptTheme, THEME_COOKIE } from './theme'

const SESSION_COOKIE = '__Host-payload-token'
const RESET_COOKIE = '__Host-reset-token'
const RESET_COOKIE_MAX_AGE = 60 * 60
const SIGNUP_COOKIE = '__Host-signup-token'
const SIGNUP_COOKIE_MAX_AGE = SIGNUP_LINK_HOURS * 60 * 60
const SOCIAL_CSRF_COOKIE = '__Host-social-csrf'
const SOCIAL_CSRF_MAX_AGE = 10 * 60
const TWO_STEP_COOKIE = '__Host-two-step'
const SAMPLE_COOKIE = '__Host-sample'
const MIN_SESSION_SECONDS = 60

export const CMS_COOKIE = 'payload-token'

const attributes = (maxAge: number): string =>
  `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`

export function tokenFromCookie(request: Request): string | null {
  return cookieValue(request, SESSION_COOKIE)
}

export function hidesAmounts(request: Request): boolean {
  return cookieValue(request, HIDE_AMOUNTS_COOKIE) === '1'
}

/** Whether this browser is looking around in the sample ledger. */
export function hasSampleCookie(request: Request): boolean {
  return cookieValue(request, SAMPLE_COOKIE) === '1'
}

/** Kept until the browser closes. It holds the choice and nothing about the visitor. */
export function sampleCookie(): string {
  return `${SAMPLE_COOKIE}=1; HttpOnly; Secure; SameSite=Lax; Path=/`
}

const YEAR_SECONDS = 365 * 24 * 60 * 60

/** Remembers the language that a link asked for, or null when there is nothing new to remember. */
export function languageCookie(request: Request): string | null {
  const asked = askedLanguage(request)
  return asked === null || asked === keptLanguage(request)
    ? null
    : `${LANGUAGE_COOKIE}=${asked}; ${attributes(YEAR_SECONDS)}`
}

/** Remembers the colours that a link asked for, or null when there is nothing new to remember. */
export function themeCookie(request: Request): string | null {
  const asked = askedTheme(request)
  if (asked === null || asked === keptTheme(request)) {
    return null
  }
  return asked === 'system'
    ? `${THEME_COOKIE}=; ${attributes(0)}`
    : `${THEME_COOKIE}=${asked}; ${attributes(YEAR_SECONDS)}`
}

export function clearedSampleCookie(): string {
  return `${SAMPLE_COOKIE}=; ${attributes(0)}`
}

function linkToken(request: Request, name: string): string | null {
  const raw = cookieValue(request, name)
  if (raw === null || raw === '') {
    return null
  }
  try {
    return decodeURIComponent(raw)
  } catch {
    return null
  }
}

export function resetTokenFromCookie(request: Request): string | null {
  return linkToken(request, RESET_COOKIE)
}

export function signupTokenFromCookie(request: Request): string | null {
  return linkToken(request, SIGNUP_COOKIE)
}

export function sessionCookie(token: string, exp: number): string {
  const remaining = exp > 0 ? exp - Math.floor(Date.now() / 1000) : SESSION_SECONDS
  const maxAge = Math.max(MIN_SESSION_SECONDS, remaining)
  return `${SESSION_COOKIE}=${token}; ${attributes(maxAge)}`
}

/** The incoming Cookie header with the session token swapped, so every loader sees the new one. */
export function withSessionToken(header: string, token: string): string {
  return header
    .split(';')
    .map((part) =>
      part.trim().startsWith(`${SESSION_COOKIE}=`) ? `${SESSION_COOKIE}=${token}` : part.trim(),
    )
    .join('; ')
}

export function setsSessionCookie(headers: Headers): boolean {
  return headers.getSetCookie().some((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`))
}

export function clearedSessionCookie(): string {
  return `${SESSION_COOKIE}=; ${attributes(0)}`
}

export function resetTokenCookie(token: string): string {
  return `${RESET_COOKIE}=${encodeURIComponent(token)}; ${attributes(RESET_COOKIE_MAX_AGE)}`
}

export function clearedResetTokenCookie(): string {
  return `${RESET_COOKIE}=; ${attributes(0)}`
}

export function signupTokenCookie(token: string): string {
  return `${SIGNUP_COOKIE}=${encodeURIComponent(token)}; ${attributes(SIGNUP_COOKIE_MAX_AGE)}`
}

export function clearedSignupTokenCookie(): string {
  return `${SIGNUP_COOKIE}=; ${attributes(0)}`
}

export function challengeFromCookie(request: Request): string | null {
  return linkToken(request, TWO_STEP_COOKIE)
}

/** Remembers, for ten minutes, that this browser did the first step of a sign-in. */
export function challengeCookie(challenge: string): string {
  return `${TWO_STEP_COOKIE}=${encodeURIComponent(challenge)}; ${attributes(TWO_STEP_CHALLENGE_SECONDS)}`
}

export function clearedChallengeCookie(): string {
  return `${TWO_STEP_COOKIE}=; ${attributes(0)}`
}

export function socialCsrfFromCookie(request: Request): string | null {
  return linkToken(request, SOCIAL_CSRF_COOKIE)
}

export function socialCsrfCookie(token: string, sameSite: 'Lax' | 'None' = 'Lax'): string {
  return `${SOCIAL_CSRF_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=${sameSite}; Path=/; Max-Age=${SOCIAL_CSRF_MAX_AGE}`
}

export function clearedSocialCsrfCookie(sameSite: 'Lax' | 'None' = 'Lax'): string {
  return `${SOCIAL_CSRF_COOKIE}=; HttpOnly; Secure; SameSite=${sameSite}; Path=/; Max-Age=0`
}
