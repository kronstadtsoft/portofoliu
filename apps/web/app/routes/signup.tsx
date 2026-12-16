import { EMAIL_SHAPE, MINIMUM_AGE, SIGNUP_LINK_HOURS } from '@portfolio/shared'
import { data, Form, redirect, useNavigation } from 'react-router'
import { AuthErrorBoundary, AuthLayout, AuthOutcome } from '../components/auth-layout'
import { TurnstileField } from '../components/turnstile'
import { AccentLink, Button, Field, FormAlert } from '../components/ui'
import { currentUser } from '../lib/cms.server'
import { register } from '../lib/cms-auth.server'
import { cloudflareContext } from '../lib/context'
import { guardPublicForm } from '../lib/guard.server'
import { turnstileSiteKey } from '../lib/turnstile.server'
import type { Route } from './+types/signup'

const UNAVAILABLE_MESSAGE = 'Something went wrong on our side. Try again in a moment.'

export function meta() {
  return [{ title: 'Sign up — Portofoliu' }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const user = await currentUser(env, request)
  if (user !== null) {
    throw redirect('/')
  }
  const outcome = new URL(request.url).searchParams.get('outcome')
  return {
    outcome: outcome === 'sent' || outcome === 'full' ? outcome : null,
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
    return data({ error: guard.error, field: '' }, { status: guard.status })
  }
  const email = String(guard.form.get('email') ?? '').trim()
  if (!EMAIL_SHAPE.test(email)) {
    return data(
      { error: 'That does not look like an email address.', field: 'email' },
      { status: 400 },
    )
  }

  const result = await register(env, email)
  if (result === 'sent' || result === 'full') {
    throw redirect(`/signup?outcome=${result}`)
  }
  if (result === 'invalid') {
    return data(
      { error: 'That address cannot receive mail from us. Use another one.', field: 'email' },
      { status: 400 },
    )
  }
  return data({ error: UNAVAILABLE_MESSAGE, field: '' }, { status: 502 })
}

export default function Signup({ loaderData, actionData }: Route.ComponentProps) {
  const navigation = useNavigation()
  const busy = navigation.state !== 'idle'

  if (loaderData.outcome === 'sent') {
    return (
      <AuthOutcome
        title="Check your inbox"
        lede="A link to set your password is on its way to that address."
        note={`Open it within ${SIGNUP_LINK_HOURS} hours and choose a password, and the membership is yours. If nothing arrives, the address may already be a member’s: sign in, or reset the password.`}
        footer={<AccentLink to="/login">Back to sign in</AccentLink>}
      />
    )
  }

  if (loaderData.outcome === 'full') {
    return (
      <AuthOutcome
        title="Registration is full for now"
        lede="Portofoliu admits a limited number of members while it grows."
        note="Nothing was stored about your address. Try again in a few weeks."
        footer={<AccentLink to="/welcome">Back to the front page</AccentLink>}
      />
    )
  }

  return (
    <AuthLayout
      title="Sign up"
      lede="Give an address. We send it a link to set your password, and the membership is yours."
      footer={
        <div className="space-y-1.5">
          <p>
            Already have one? <AccentLink to="/login">Sign in</AccentLink>
          </p>
          <p>
            Signing up means you are {MINIMUM_AGE} or older and accept{' '}
            <AccentLink to="/terms">the terms</AccentLink>. How your data is handled:{' '}
            <AccentLink to="/privacy">the privacy notice</AccentLink>.
          </p>
        </div>
      }
    >
      <Form method="post" className="mt-8 space-y-5">
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          invalid={actionData?.field === 'email'}
        />
        <TurnstileField siteKey={loaderData.siteKey} action="signup" />
        {actionData === undefined ? null : (
          <FormAlert key={actionData.error}>{actionData.error}</FormAlert>
        )}
        <Button disabled={busy}>{busy ? 'Sending…' : 'Send me the link'}</Button>
      </Form>
    </AuthLayout>
  )
}

export const ErrorBoundary = AuthErrorBoundary
