import { connectNext, PASSWORD_MESSAGES, PASSWORD_RULE, SIGNUP_LINK_HOURS } from '@portfolio/shared'
import { useState } from 'react'
import { data, Form, redirect, useNavigation } from 'react-router'
import { AuthErrorBoundary, AuthLayout, AuthOutcome } from '../components/auth-layout'
import { MISMATCH_MESSAGE, PasswordField } from '../components/password-field'
import { checkedLabel, TurnstileField } from '../components/turnstile'
import { AccentLink, AddressField, Button, Field, FormAlert, Notice } from '../components/ui'
import { said, t } from '../i18n/text'
import { currentUser } from '../lib/cms.server'
import {
  isDeadLink,
  linkAddress,
  resendVerification,
  UNAVAILABLE_MESSAGE,
  UNKNOWN_LINK_OWNER,
} from '../lib/cms-auth.server'
import { cloudflareContext } from '../lib/context'
import { signupTokenCookie, signupTokenFromCookie } from '../lib/cookies.server'
import { guardPublicForm } from '../lib/guard.server'
import { turnstileSiteKey } from '../lib/turnstile.server'
import type { Route } from './+types/verify'

const PROBLEMS: Readonly<Record<string, string>> = {
  ...PASSWORD_MESSAGES,
  mismatch: MISMATCH_MESSAGE,
  unavailable: UNAVAILABLE_MESSAGE,
}

const problemFor = (value: string | null): string | null =>
  value !== null && Object.hasOwn(PROBLEMS, value) ? (PROBLEMS[value] ?? null) : null

function titleOf(state: { hasToken: boolean; link: string | null; resent: boolean }): string {
  if (state.resent) {
    return t('Check your inbox')
  }
  if (!state.hasToken) {
    return t('Open the link from your email')
  }
  if (state.link === null) {
    return t('Set your password')
  }
  return state.link === 'expired' ? t('That link has expired') : t('That link did not work')
}

function deadLinkLede(state: { hasToken: boolean; link: string | null }): string {
  if (!state.hasToken) {
    return t('This page sets your password only when opened from the sign-up email.')
  }
  return state.link === 'expired'
    ? t('A link to set your password works for {SIGNUP_LINK_HOURS} hours.', { SIGNUP_LINK_HOURS })
    : t('The link was already used, or it is not one of ours.')
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [
    {
      title: `${loaderData === undefined ? t('Set your password') : titleOf(loaderData)} — Portofoliu`,
    },
  ]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const url = new URL(request.url)
  const next = connectNext(url.searchParams.get('next'))
  const here = next === null ? '/verify' : `/verify?next=${encodeURIComponent(next)}`
  const fromLink = url.searchParams.get('token')
  if (fromLink !== null) {
    throw redirect(here, { headers: { 'Set-Cookie': signupTokenCookie(fromLink) } })
  }
  const token = signupTokenFromCookie(request)
  const asked = url.searchParams.get('link')
  const askedDead = isDeadLink(asked) ? asked : null
  const resent = url.searchParams.get('resent') === '1'
  const [owner, user] = await Promise.all([
    token === null || resent || askedDead !== null
      ? UNKNOWN_LINK_OWNER
      : linkAddress(env, 'signup', token),
    currentUser(env, request),
  ])
  const problem = url.searchParams.get('problem')
  return {
    hasToken: token !== null,
    completeTo:
      next === null ? '/verify/complete' : `/verify/complete?next=${encodeURIComponent(next)}`,
    email: owner.email,
    signedInAs: user !== null && user.email !== owner.email ? user.email : null,
    link: askedDead ?? owner.link,
    problem: problemFor(problem),
    resent,
    siteKey: turnstileSiteKey(env),
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const guard = await guardPublicForm(env, request, {
    action: 'resend-verification',
    binding: 'RECOVERY_LIMITER',
    challenge: true,
  })
  if (!guard.ok) {
    return data({ error: guard.error }, { status: guard.status })
  }
  await resendVerification(env, String(guard.form.get('email') ?? '').trim())
  throw redirect('/verify?resent=1')
}

function ResendForm({ siteKey, error }: { siteKey: string | null; error: string | null }) {
  const navigation = useNavigation()
  const busy = navigation.state !== 'idle'
  const [waiting, setWaiting] = useState(false)
  return (
    <Form method="post" className="space-y-5">
      <Field
        label={t('Email')}
        name="email"
        type="email"
        autoComplete="email"
        placeholder="you@example.com"
      />
      <TurnstileField siteKey={siteKey} action="resend-verification" onWaiting={setWaiting} />
      {error === null ? null : <Notice tone="alert">{error}</Notice>}
      <Button disabled={busy}>
        {checkedLabel({ waiting, busy }, t('Send a new link'), t('Sending…'))}
      </Button>
    </Form>
  )
}

export default function Verify({ loaderData, actionData }: Route.ComponentProps) {
  const navigation = useNavigation()
  const busy = navigation.state !== 'idle'
  const resendError = actionData?.error ?? null

  if (loaderData.resent) {
    return (
      <AuthOutcome
        title={t('Check your inbox')}
        lede={t(
          'If that address has a membership still waiting for its password, a link is in its inbox or on its way.',
        )}
        note={t(
          'We send one at most every ten minutes, so look for an earlier one too: the newest email holds the link that works. If nothing arrives, the membership may already be set up. Sign in, or reset the password.',
        )}
        footer={<AccentLink to="/login">{t('Back to sign in')}</AccentLink>}
      />
    )
  }

  if (!loaderData.hasToken || loaderData.link !== null) {
    return (
      <AuthLayout
        title={titleOf(loaderData)}
        lede={deadLinkLede(loaderData)}
        footer={<AccentLink to="/login">{t('Back to sign in')}</AccentLink>}
      >
        <div className="mt-8 space-y-5">
          <Notice>
            {t(
              'A link works once. If you already chose a password, sign in. Otherwise ask for a new link below.',
            )}
          </Notice>
          <ResendForm siteKey={loaderData.siteKey} error={resendError} />
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title={t('Set your password')}
      lede={t(
        'The last step of joining. Pick a long password, or let your password manager make one.',
      )}
      footer={<AccentLink to="/login">{t('Already set it? Sign in')}</AccentLink>}
    >
      {loaderData.signedInAs === null ? null : (
        <div className="mt-8">
          <Notice>
            {loaderData.email === null
              ? t(
                  'You are signed in as {signedInAs}. Setting this password signs you in as the new member instead.',
                  { signedInAs: loaderData.signedInAs },
                )
              : t(
                  'You are signed in as {signedInAs}. Setting this password signs you in as {email} instead.',
                  { signedInAs: loaderData.signedInAs, email: loaderData.email },
                )}
          </Notice>
        </div>
      )}
      <Form method="post" action={loaderData.completeTo} className="mt-8 space-y-5">
        <AddressField email={loaderData.email} />
        <Field
          label={t('Name')}
          name="name"
          autoComplete="name"
          required={false}
          placeholder={t('Optional')}
        />
        <PasswordField
          label={t('Password')}
          name="password"
          autoComplete="new-password"
          hint={said(PASSWORD_RULE)}
          rule={{ email: loaderData.email }}
        />
        <PasswordField
          label={t('Repeat the password')}
          name="confirmation"
          autoComplete="new-password"
          matches="password"
        />
        {loaderData.problem === null ? null : (
          <FormAlert key={loaderData.problem}>{said(loaderData.problem)}</FormAlert>
        )}
        <Button disabled={busy}>{busy ? t('Finishing…') : t('Finish joining')}</Button>
      </Form>
    </AuthLayout>
  )
}

export const ErrorBoundary = AuthErrorBoundary
