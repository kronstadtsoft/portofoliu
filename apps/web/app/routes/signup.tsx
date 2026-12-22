import { connectNext, EMAIL_SHAPE, MINIMUM_AGE, SIGNUP_LINK_HOURS } from '@portfolio/shared'
import { useState } from 'react'
import { data, Form, redirect, useNavigation } from 'react-router'
import { AuthErrorBoundary, AuthLayout, AuthOutcome } from '../components/auth-layout'
import { SocialAuthButtons } from '../components/social-auth'
import { checkedLabel, TurnstileField } from '../components/turnstile'
import { AccentLink, Button, Field, FormAlert, Notice } from '../components/ui'
import { currentUser } from '../lib/cms.server'
import { register } from '../lib/cms-auth.server'
import { cloudflareContext } from '../lib/context'
import { guardPublicForm } from '../lib/guard.server'
import { socialProvidersOf } from '../lib/social-auth.server'
import { turnstileSiteKey } from '../lib/turnstile.server'
import type { Route } from './+types/signup'

const UNAVAILABLE_MESSAGE = 'Something went wrong on our side. Try again in a moment.'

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
        error: 'That does not look like an email address.',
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
        error: 'That address cannot receive mail from us. Use another one.',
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
      <title>Check your inbox — Portofoliu</title>
      <AuthLayout
        title="Check your inbox"
        lede={
          <>
            We sent a link to set your password to <strong className="text-ink">{email}</strong>.
          </>
        }
        footer={<AccentLink to={withNext('/signup', next)}>Use a different address</AccentLink>}
      >
        <div className="mt-8 space-y-5">
          <p className="text-sm leading-relaxed text-ink-soft">
            Open it within {SIGNUP_LINK_HOURS} hours to choose a password. If nothing arrives within
            a few minutes, check your spam folder. If this address is already a member, we sent a
            note with a sign-in link instead.
          </p>
          {again ? (
            <Notice>
              Asked again. We send one link at most every ten minutes, so if one went out in the
              last ten minutes no new one was sent. Use the newest email you have.
            </Notice>
          ) : null}
          <Form method="post" className="space-y-5">
            <input type="hidden" name="email" value={email} />
            <input type="hidden" name="again" value="1" />
            {next === null ? null : <input type="hidden" name="next" value={next} />}
            <TurnstileField siteKey={siteKey} action="signup" onWaiting={setWaiting} />
            <Button variant="quiet" disabled={busy}>
              {checkedLabel({ waiting, busy }, 'Send it again', 'Sending…')}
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
        <title>Registration is full — Portofoliu</title>
        <AuthOutcome
          title="Registration is full for now"
          lede="Portofoliu admits a limited number of members while it grows."
          note="Nothing was stored about your address. Try again in a few weeks."
          footer={<AccentLink to="/welcome">Back to the front page</AccentLink>}
        />
      </>
    )
  }

  const refused = actionData?.outcome === 'refused' ? actionData : null
  return (
    <>
      <title>Sign up — Portofoliu</title>
      <AuthLayout
        title="Sign up"
        lede="Enter your email address. We will send you a link to set your password."
        footer={
          <div className="space-y-1.5">
            <p>
              Already a member? <AccentLink to={withNext('/login', next)}>Sign in</AccentLink>
            </p>
            <p>
              Signing up means you are {MINIMUM_AGE} or older and accept{' '}
              <AccentLink to="/terms">the terms</AccentLink>. How your data is handled:{' '}
              <AccentLink to="/privacy">the privacy notice</AccentLink>.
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
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            invalid={refused?.field === 'email'}
          />
          {next === null ? null : <input type="hidden" name="next" value={next} />}
          <TurnstileField siteKey={siteKey} action="signup" onWaiting={setWaiting} />
          {refused === null ? null : <FormAlert key={refused.error}>{refused.error}</FormAlert>}
          <Button disabled={busy}>
            {checkedLabel({ waiting, busy }, 'Send me the link', 'Sending…')}
          </Button>
        </Form>
      </AuthLayout>
    </>
  )
}

export const ErrorBoundary = AuthErrorBoundary
