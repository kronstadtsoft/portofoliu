import { connectNext } from '@portfolio/shared'
import { useState } from 'react'
import { data, Form, redirect, useNavigation } from 'react-router'
import { AuthErrorBoundary, AuthLayout } from '../components/auth-layout'
import { PasswordField } from '../components/password-field'
import { SOCIAL_ERROR_NOTES, SocialAuthButtons, socialErrorReason } from '../components/social-auth'
import { checkedLabel, TurnstileField } from '../components/turnstile'
import { AccentLink, Button, Field, FormAlert, Notice } from '../components/ui'
import { phrase, rich, said, t } from '../i18n/text'
import { currentUser, safeNext } from '../lib/cms.server'
import { login } from '../lib/cms-auth.server'
import { cloudflareContext } from '../lib/context'
import { sessionCookie } from '../lib/cookies.server'
import { guardPublicForm } from '../lib/guard.server'
import { toSecondStep } from '../lib/second-step.server'
import { socialProvidersOf } from '../lib/social-auth.server'
import { turnstileSiteKey } from '../lib/turnstile.server'
import type { Route } from './+types/login'

const ENDED_NOTES = {
  expired: phrase(
    'Your session ended, and its cookie has been cleared. A session ends when it runs out, when the password changes, or when the membership is suspended. Sign in again to continue.',
  ),
  reset: phrase('Password changed. Sign in again.'),
  late: phrase('The code came too late, or the password changed in between. Sign in again.'),
} as const

type EndedReason = keyof typeof ENDED_NOTES

function endedReason(params: URLSearchParams): EndedReason | null {
  if (params.get('reset') === 'done') {
    return 'reset'
  }
  const ended = params.get('ended')
  return ended === 'expired' || ended === 'late' ? ended : null
}

export function meta() {
  return [{ title: t('Sign in — Portofoliu') }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const url = new URL(request.url)
  const user = await currentUser(env, request)
  if (user !== null) {
    if (user.status !== 'active') {
      throw redirect('/account-suspended')
    }
    throw redirect(safeNext(url.searchParams.get('next')))
  }
  const rawNext = url.searchParams.get('next')
  const providers = socialProvidersOf(env)
  return {
    ended: endedReason(url.searchParams),
    socialError: socialErrorReason(url.searchParams),
    next: connectNext(rawNext),
    rawNext: rawNext ? safeNext(rawNext) : null,
    social: { apple: providers.appleWeb, google: providers.google },
    siteKey: turnstileSiteKey(env),
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const guard = await guardPublicForm(env, request, {
    action: 'login',
    binding: 'LOGIN_LIMITER',
    challenge: 'busy-address',
    address: 'LOGIN_ACCOUNT_LIMITER',
  })
  if (!guard.ok) {
    return data(
      {
        error: guard.error,
        wrongCredentials: false,
        challenged: guard.challenged,
      },
      { status: guard.status },
    )
  }
  const email = String(guard.form.get('email') ?? '')
  const password = String(guard.form.get('password') ?? '')
  const destination = safeNext(new URL(request.url).searchParams.get('next'))
  const result = await login(env, email, password)
  if (!result.ok) {
    if (result.kind === 'two-step') {
      throw toSecondStep(result.challenge, destination)
    }
    if (result.kind === 'suspended') {
      throw redirect('/account-suspended')
    }
    return data(
      {
        error: result.message,
        wrongCredentials: result.kind === 'credentials',
        challenged: guard.challenged,
      },
      { status: result.kind === 'unavailable' ? 502 : 401 },
    )
  }
  throw redirect(destination, {
    headers: { 'Set-Cookie': sessionCookie(result.token, result.exp) },
  })
}

export default function Login({ loaderData, actionData }: Route.ComponentProps) {
  const navigation = useNavigation()
  const busy = navigation.state !== 'idle'
  const [waiting, setWaiting] = useState(false)
  const invalid = actionData?.wrongCredentials === true
  const { next } = loaderData
  const signupTo = next === null ? '/signup' : `/signup?next=${encodeURIComponent(next)}`
  return (
    <AuthLayout
      title={t('Sign in')}
      lede={t('Use the email address and password you chose for Portofoliu.')}
      footer={
        <div className="space-y-1.5">
          <p>
            {rich('Not a member yet? <a>Sign up</a>', {
              a: (inner) => <AccentLink to={signupTo}>{inner}</AccentLink>,
            })}
          </p>
          <p>
            <AccentLink to="/privacy">{t('Privacy')}</AccentLink> ·{' '}
            <AccentLink to="/terms">{t('Terms')}</AccentLink>
          </p>
        </div>
      }
    >
      {next === null ? null : (
        <div className="mt-8">
          <Notice title={t('An assistant is waiting to connect')}>
            {t(
              'Sign in, or sign up, to continue. Nothing is connected until you approve it on the next page.',
            )}
          </Notice>
        </div>
      )}
      {loaderData.ended === null ? null : (
        <div className="mt-8">
          <Notice title={t('Signed out')}>{said(ENDED_NOTES[loaderData.ended])}</Notice>
        </div>
      )}
      {loaderData.socialError === null ? null : (
        <div className="mt-8">
          <FormAlert key={loaderData.socialError}>
            {said(SOCIAL_ERROR_NOTES[loaderData.socialError])}
          </FormAlert>
        </div>
      )}
      <SocialAuthButtons
        apple={loaderData.social.apple}
        google={loaderData.social.google}
        next={loaderData.rawNext}
      />
      <Form method="post" className="mt-8 space-y-5">
        <Field
          label={t('Email')}
          name="email"
          type="email"
          autoComplete="username"
          placeholder="you@example.com"
          invalid={invalid}
        />
        <PasswordField
          label={t('Password')}
          name="password"
          autoComplete="current-password"
          invalid={invalid}
        />
        {actionData?.challenged === true ? (
          <TurnstileField siteKey={loaderData.siteKey} action="login" onWaiting={setWaiting} />
        ) : null}
        {actionData === undefined ? null : (
          <FormAlert key={actionData.error}>{said(actionData.error)}</FormAlert>
        )}
        <Button disabled={busy}>
          {checkedLabel({ waiting, busy }, t('Sign in'), t('Signing in…'))}
        </Button>
        <p className="text-sm text-ink-soft">
          <AccentLink to="/forgot-password">{t('Forgotten your password?')}</AccentLink>
        </p>
      </Form>
    </AuthLayout>
  )
}

export const ErrorBoundary = AuthErrorBoundary
