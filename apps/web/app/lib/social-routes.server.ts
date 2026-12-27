import {
  clientBucketOf,
  hexDigestsMatch,
  type SocialProvider,
  withinRateLimit,
} from '@portfolio/shared'
import { redirect } from 'react-router'
import type { SocialReason } from '../components/social-auth'
import { currentUser, safeNext } from './cms.server'
import {
  clearedSocialCsrfCookie,
  sessionCookie,
  socialCsrfCookie,
  socialCsrfFromCookie,
} from './cookies.server'
import { log } from './log.server'
import {
  mobileAuthPath,
  mobileCallbackUrl,
  parseMobileAuthParams,
  sealMobileAuthCode,
} from './mobile-auth.server'
import { secondStepPath, withChallenge } from './second-step.server'
import {
  buildAppleAuthorizeUrl,
  buildGoogleAuthorizeUrl,
  completeSocialLogin,
  exchangeAppleWebCode,
  exchangeGoogleCode,
  openSocialState,
  randomOAuthToken,
  type SocialAuthState,
  sealSocialState,
  socialProvidersOf,
} from './social-auth.server'

const UNKNOWN_CLIENT = 'unknown'

function withinSocialLimit(env: Env, request: Request, action: string): Promise<boolean> {
  return withinRateLimit({
    binding: 'LOGIN_LIMITER',
    key: `${action}:${clientBucketOf(request.headers) ?? UNKNOWN_CLIENT}`,
    limiter: env.LOGIN_LIMITER,
    log,
  })
}

/** What Google and Apple answer when the member turned back. Any other error is a failure. */
const CANCELLATIONS: readonly string[] = ['access_denied', 'user_cancelled_authorize']

function withSocialReason(next: string, reason: SocialReason): string {
  const url = new URL(next, 'https://next.invalid')
  url.searchParams.set('social', reason)
  return `${url.pathname}${url.search}`
}

/** Back to the page that asked a member to sign in again, or to the sign-in form for anyone else. */
const refusalTarget = (member: number | null, next: string, reason: SocialReason): string =>
  member === null ? `/login?social=${reason}` : withSocialReason(next, reason)

function parseAppleName(rawUser: string | null): string | null {
  if (!rawUser) {
    return null
  }
  try {
    const parsed = JSON.parse(rawUser) as {
      name?: { firstName?: unknown; lastName?: unknown }
    }
    const first = typeof parsed.name?.firstName === 'string' ? parsed.name.firstName.trim() : ''
    const last = typeof parsed.name?.lastName === 'string' ? parsed.name.lastName.trim() : ''
    const full = [first, last].filter(Boolean).join(' ').trim()
    return full === '' ? null : full
  } catch {
    return null
  }
}

export async function startSocialOAuth(
  provider: SocialProvider,
  request: Request,
  env: Env,
): Promise<Response> {
  const url = new URL(request.url)
  const mode = url.searchParams.get('mode') === 'mobile' ? 'mobile' : 'web'
  const next = safeNext(url.searchParams.get('next'))
  const confirming = mode === 'web' && url.searchParams.get('again') === '1'
  const again = confirming ? await currentUser(env, request) : null
  // Without a session there is nobody to hold the new sign-in to, so it could become anyone.
  if (confirming && again === null) {
    return redirect(`/login?ended=expired&next=${encodeURIComponent(next)}`)
  }
  const member = again === null ? null : again.id
  const refused = (reason: SocialReason) => redirect(refusalTarget(member, next, reason))

  if (!(await withinSocialLimit(env, request, `social-${provider}`))) {
    return mode === 'mobile'
      ? redirect(
          mobileCallbackUrl({
            error: 'rate_limited',
            state: url.searchParams.get('state') ?? '',
          }),
        )
      : refused('rate-limited')
  }

  const providers = socialProvidersOf(env)
  const enabled = provider === 'google' ? providers.google : providers.appleWeb
  if (!enabled) {
    return mode === 'mobile'
      ? redirect(
          mobileCallbackUrl({
            error: 'provider_unavailable',
            state: url.searchParams.get('state') ?? '',
          }),
        )
      : refused('unavailable')
  }

  let mobileChallenge: string | null = null
  let mobileState: string | null = null
  if (mode === 'mobile') {
    const mobileParams = parseMobileAuthParams(url.searchParams)
    if (mobileParams === null) {
      return new Response('Invalid mobile sign-in parameters.', { status: 400 })
    }
    mobileChallenge = mobileParams.challenge
    mobileState = mobileParams.state
  }

  const nonce = randomOAuthToken(24)
  const verifier = provider === 'google' ? randomOAuthToken(48) : null
  const csrf = mode === 'web' ? randomOAuthToken(24) : null

  const sealedState = await sealSocialState(env.SIGNUP_SECRET ?? '', {
    provider,
    nonce,
    verifier,
    next,
    mode,
    mobileChallenge,
    mobileState,
    csrf,
    member,
  })

  const redirectUri = `${url.origin}/auth/${provider}/callback`
  const authorizeUrl =
    provider === 'google'
      ? await buildGoogleAuthorizeUrl({
          clientId: env.GOOGLE_CLIENT_ID?.trim() ?? '',
          redirectUri,
          state: sealedState,
          nonce,
          codeVerifier: verifier ?? '',
        })
      : buildAppleAuthorizeUrl({
          servicesId: env.APPLE_SERVICES_ID?.trim() ?? '',
          redirectUri,
          state: sealedState,
          nonce,
        })

  const headers = new Headers()
  if (csrf !== null) {
    headers.append('Set-Cookie', socialCsrfCookie(csrf, provider === 'apple' ? 'None' : 'Lax'))
  }
  return redirect(authorizeUrl, { headers })
}

// A sign-in for the app that needs a code cannot go straight back to it: the code page is in this
// browser, and the page after it hands the session over, as after a password.
const afterSignIn = (state: SocialAuthState): string => {
  if (state.mode === 'mobile' && state.mobileChallenge && state.mobileState) {
    return mobileAuthPath(state.mobileChallenge, state.mobileState)
  }
  const next = safeNext(state.next)
  return state.member === null ? next : withSocialReason(next, 'confirmed')
}

export async function finishSocialOAuth(
  provider: SocialProvider,
  request: Request,
  env: Env,
  params: {
    readonly code: string | null
    readonly stateParam: string | null
    readonly errorParam: string | null
    readonly appleUserJson?: string | null
  },
): Promise<Response> {
  const sameSite: 'Lax' | 'None' = provider === 'apple' ? 'None' : 'Lax'
  const clearHeaders = (): Headers => {
    const headers = new Headers()
    headers.append('Set-Cookie', clearedSocialCsrfCookie(sameSite))
    return headers
  }

  const state = params.stateParam
    ? await openSocialState(env.SIGNUP_SECRET ?? '', params.stateParam, provider)
    : null

  const failRedirect = (reason: SocialReason, mobileError: string): Response => {
    const headers = clearHeaders()
    if (state?.mode === 'mobile' && state.mobileState) {
      return redirect(mobileCallbackUrl({ error: mobileError, state: state.mobileState }), {
        status: 303,
        headers,
      })
    }
    const back =
      state === null
        ? `/login?social=${reason}`
        : refusalTarget(state.member, safeNext(state.next), reason)
    return redirect(back, { status: 303, headers })
  }

  if (!(await withinSocialLimit(env, request, `social-${provider}-cb`))) {
    return failRedirect('rate-limited', 'rate_limited')
  }
  if (params.errorParam) {
    if (CANCELLATIONS.includes(params.errorParam)) {
      return failRedirect('cancelled', 'access_denied')
    }
    // The value itself comes from the browser, so it stays out of the log.
    log('warn', 'a sign-in provider answered with an error', { provider })
    return failRedirect('failed', 'provider_error')
  }
  if (state === null || !params.code) {
    return failRedirect('failed', 'invalid_state')
  }

  if (state.mode === 'web') {
    const cookieCsrf = socialCsrfFromCookie(request)
    if (!state.csrf || !cookieCsrf || !hexDigestsMatch(state.csrf, cookieCsrf)) {
      return failRedirect('failed', 'invalid_state')
    }
  }

  const redirectUri = `${new URL(request.url).origin}/auth/${provider}/callback`
  let subject: string
  let email: string | null
  let emailVerified: boolean
  let name: string | null
  let revocationToken: string | null = null

  if (provider === 'google') {
    if (!state.verifier) {
      return failRedirect('failed', 'invalid_state')
    }
    const verified = await exchangeGoogleCode(env, {
      code: params.code,
      redirectUri,
      codeVerifier: state.verifier,
      expectedNonce: state.nonce,
    })
    if (verified === null) {
      return failRedirect('failed', 'provider_error')
    }
    subject = verified.sub
    email = verified.email
    emailVerified = verified.emailVerified
    name = verified.name
  } else {
    const exchanged = await exchangeAppleWebCode(env, {
      code: params.code,
      redirectUri,
      expectedNonce: state.nonce,
    })
    if (exchanged === null) {
      return failRedirect('failed', 'provider_error')
    }
    subject = exchanged.verified.sub
    email = exchanged.verified.email
    emailVerified = exchanged.verified.emailVerified
    name = parseAppleName(params.appleUserJson ?? null) ?? exchanged.verified.name
    revocationToken = exchanged.sealedRevocationToken
  }

  const outcome = await completeSocialLogin(env, {
    provider,
    subject,
    email,
    emailVerified,
    name,
    revocationToken,
    member: state.member,
  })
  if (!outcome.ok) {
    if (outcome.kind === 'two-step') {
      return redirect(secondStepPath(afterSignIn(state)), {
        status: 303,
        headers: withChallenge(clearHeaders(), outcome.challenge),
      })
    }
    if (outcome.kind === 'other-member') {
      return failRedirect('other-member', 'sign_in_failed')
    }
    if (outcome.kind === 'suspended') {
      return state.mode === 'mobile' && state.mobileState
        ? redirect(mobileCallbackUrl({ error: 'account_suspended', state: state.mobileState }), {
            status: 303,
            headers: clearHeaders(),
          })
        : redirect('/account-suspended', { status: 303, headers: clearHeaders() })
    }
    if (outcome.kind === 'full') {
      return failRedirect('full', 'registration_full')
    }
    return failRedirect('failed', 'sign_in_failed')
  }

  const headers = clearHeaders()
  if (state.mode === 'mobile' && state.mobileChallenge && state.mobileState) {
    const code = await sealMobileAuthCode(
      env.SIGNUP_SECRET ?? '',
      {
        token: outcome.token,
        exp: outcome.exp,
        challenge: state.mobileChallenge,
        userId: outcome.user.id,
      },
      new Date(),
    )
    return redirect(mobileCallbackUrl({ code, state: state.mobileState }), {
      status: 303,
      headers,
    })
  }

  headers.append('Set-Cookie', sessionCookie(outcome.token, outcome.exp))
  return redirect(afterSignIn(state), { status: 303, headers })
}
