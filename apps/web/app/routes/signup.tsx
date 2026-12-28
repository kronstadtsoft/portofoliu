import { connectNext, EMAIL_SHAPE, MINIMUM_AGE, SIGNUP_LINK_HOURS } from '@portfolio/shared'
import { useState } from 'react'
import { data, Form, redirect, useNavigation } from 'react-router'
import { AuthErrorBoundary, AuthLayout, AuthOutcome } from '../components/auth-layout'
import { SocialAuthButtons } from '../components/social-auth'
import { checkedLabel, TurnstileField } from '../components/turnstile'
import { AccentLink, Button, Field, FormAlert, Notice } from '../components/ui'
import { phrase, rich, said, t } from '../i18n/text'
import { currentUser } from '../lib/cms.server'
import { register } from '../lib/cms-auth.server'
import { cloudflareContext } from '../lib/context'
import { guardPublicForm } from '../lib/guard.server'
import { socialProvidersOf } from '../lib/social-auth.server'
import { turnstileSiteKey } from '../lib/turnstile.server'
import type { Route } from './+types/signup'

const UNAVAILABLE_MESSAGE = phrase('Something went wrong on our side. Try again in a moment.')

const withNext = (path: string, next: string | null): string =>
  next === null ? path : `${path}?next=${encodeURIComponent(next)}`

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const user = await currentUser(env, request)
  if (user !== null) {
    throw redirect('/')
  }
  const providers = socialProvidersOf(env)
  return {
    next: connectNext(new URL(request.url).searchParams.get('next')),
    social: { apple: providers.appleWeb, google: providers.google },
    siteKey: turnstileSiteKey(env),
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const guard = await guardPublicForm(env, request, {
    action: 'signup',
    binding: 'SIGNUP_LIMITER',
    challenge: true,
    everyone: 'SIGNUP_ALL_LIMITER',
  })
  if (!guard.ok) {
    return data({ outcome: 'refused', error: guard.error, field: '' } as const, {
      status: guard.status,
    })
  }
  const email = String(guard.form.get('email') ?? '').trim()
  if (!EMAIL_SHAPE.test(email)) {
    return data(
      {
        outcome: 'refused',
        error: t('That does not look like an email address.'),
        field: 'email',
      } as const,
      { status: 400 },
    )
  }

  const result = await register(env, email, connectNext(guard.form.get('next')))
  if (result === 'sent' || result === 'full') {
    return { outcome: result, email, again: guard.form.get('again') === '1' } as const
  }
  if (result === 'invalid') {
    return data(
      {
        outcome: 'refused',
        error: t('That address cannot receive mail from us. Use another one.'),
        field: 'email',
      } as const,
      { status: 400 },
    )
  }
  return data({ outcome: 'refused', error: UNAVAILABLE_MESSAGE, field: '' } as const, {
    status: 502,
  })
}

function Sent({
  email,
  again,
  next,
  siteKey,
}: {
  email: string
  again: boolean
  next: string | null
  siteKey: string | null
}) {
  const busy = useNavigation().state !== 'idle'
  const [waiting, setWaiting] = useState(false)
  return (
    <>
      <title>{t('Check your inbox — Portofoliu')}</title>
      <AuthLayout
        title={t('Check your inbox')}
        lede={
          <>
            {rich('We sent a link to set your password to <b>{email}</b>.', {
              b: (inner) => <strong className="text-ink">{inner}</strong>,
              email,
            })}
          </>
        }
        footer={
          <AccentLink to={withNext('/signup', next)}>{t('Use a different address')}</AccentLink>
        }
      >
        <div className="mt-8 space-y-5">
          <p className="text-sm leading-relaxed text-ink-soft">
            {t(
              'Open it within {SIGNUP_LINK_HOURS} hours to choose a password. If nothing arrives within a few minutes, check your spam folder. If this address is already a member, we sent a note with a sign-in link instead.',
              { SIGNUP_LINK_HOURS },
            )}
          </p>
          {again ? (
            <Notice>
              {t(
                'Asked again. We send one link at most every ten minutes, so if one went out in the last ten minutes no new one was sent. Use the newest email you have.',
              )}
            </Notice>
          ) : null}
          <Form method="post" className="space-y-5">
            <input type="hidden" name="email" value={email} />
            <input type="hidden" name="again" value="1" />
            {next === null ? null : <input type="hidden" name="next" value={next} />}
            <TurnstileField siteKey={siteKey} action="signup" onWaiting={setWaiting} />
            <Button variant="quiet" disabled={busy}>
              {checkedLabel({ waiting, busy }, t('Send it again'), t('Sending…'))}
            </Button>
          </Form>
        </div>
      </AuthLayout>
    </>
  )
}

export default function Signup({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== 'idle'
  const [waiting, setWaiting] = useState(false)
  const { next, siteKey } = loaderData

  if (actionData?.outcome === 'sent') {
    return <Sent email={actionData.email} again={actionData.again} next={next} siteKey={siteKey} />
  }

  if (actionData?.outcome === 'full') {
    return (
      <>
        <title>{t('Registration is full — Portofoliu')}</title>
        <AuthOutcome
          title={t('Registration is full for now')}
          lede={t('Portofoliu admits a limited number of members while it grows.')}
          note={t('Nothing was stored about your address. Try again in a few weeks.')}
          footer={<AccentLink to="/welcome">{t('Back to the front page')}</AccentLink>}
        />
      </>
    )
  }

  const refused = actionData?.outcome === 'refused' ? actionData : null
  return (
    <>
      <title>{t('Sign up — Portofoliu')}</title>
      <AuthLayout
        title={t('Sign up')}
        lede={t('Enter your email address. We will send you a link to set your password.')}
        footer={
          <div className="space-y-1.5">
            <p>
              {rich('Already a member? <a>Sign in</a>', {
                a: (inner) => <AccentLink to={withNext('/login', next)}>{inner}</AccentLink>,
              })}
            </p>
            <p>
              {rich(
                'Signing up means you are {MINIMUM_AGE} or older and accept <a>the terms</a>. How your data is handled: <a2>the privacy notice</a2>.',
                {
                  MINIMUM_AGE,
                  a: (inner) => <AccentLink to="/terms">{inner}</AccentLink>,
                  a2: (inner) => <AccentLink to="/privacy">{inner}</AccentLink>,
                },
              )}
            </p>
          </div>
        }
      >
        <SocialAuthButtons
          apple={loaderData.social.apple}
          google={loaderData.social.google}
          next={next}
        />
        <Form method="post" className="mt-8 space-y-5">
          <Field
            label={t('Email')}
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            invalid={refused?.field === 'email'}
          />
          {next === null ? null : <input type="hidden" name="next" value={next} />}
          <TurnstileField siteKey={siteKey} action="signup" onWaiting={setWaiting} />
          {refused === null ? null : (
            <FormAlert key={refused.error}>{said(refused.error)}</FormAlert>
          )}
          <Button disabled={busy}>
            {checkedLabel({ waiting, busy }, t('Send me the link'), t('Sending…'))}
          </Button>
        </Form>
      </AuthLayout>
    </>
  )
}

export const ErrorBoundary = AuthErrorBoundary
