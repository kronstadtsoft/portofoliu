import { data, Form, redirect, useNavigation } from 'react-router'
import { AuthErrorBoundary, AuthLayout } from '../components/auth-layout'
import { TurnstileField } from '../components/turnstile'
import { AccentLink, Button, Field, FormAlert, Notice } from '../components/ui'
import { currentUser, safeNext } from '../lib/cms.server'
import { login } from '../lib/cms-auth.server'
import { cloudflareContext } from '../lib/context'
import { sessionCookie } from '../lib/cookies.server'
import { guardPublicForm } from '../lib/guard.server'
import { turnstileSiteKey } from '../lib/turnstile.server'
import type { Route } from './+types/login'

const ENDED_NOTES = {
  expired:
    'You were signed out and the old cookie has been cleared. A session ends when it runs out, when the password changes, and when the membership is suspended. Signing in again will say which of those it was.',
  reset: 'Password changed. Sign in again.',
} as const

type EndedReason = keyof typeof ENDED_NOTES

function endedReason(params: URLSearchParams): EndedReason | null {
  if (params.get('reset') === 'done') {
    return 'reset'
  }
  return params.get('ended') === 'expired' ? 'expired' : null
}

export function meta() {
  return [{ title: 'Sign in — Portofoliu' }]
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
  return { ended: endedReason(url.searchParams), siteKey: turnstileSiteKey(env) }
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
        unverified: false,
        challenged: guard.challenged,
      },
      { status: guard.status },
    )
  }
  const email = String(guard.form.get('email') ?? '')
  const password = String(guard.form.get('password') ?? '')
  const result = await login(env, email, password)
  if (!result.ok) {
    if (result.kind === 'suspended') {
      throw redirect('/account-suspended')
    }
    return data(
      {
        error: result.message,
        wrongCredentials: result.kind === 'credentials',
        unverified: result.kind === 'unverified',
        challenged: guard.challenged,
      },
      { status: result.kind === 'unavailable' ? 502 : 401 },
    )
  }
  const destination = safeNext(new URL(request.url).searchParams.get('next'))
  throw redirect(destination, {
    headers: { 'Set-Cookie': sessionCookie(result.token, result.exp) },
  })
}

export default function Login({ loaderData, actionData }: Route.ComponentProps) {
  const navigation = useNavigation()
  const busy = navigation.state !== 'idle'
  const invalid = actionData?.wrongCredentials === true
  return (
    <AuthLayout
      title="Sign in"
      lede="With the email and password you set here."
      footer={
        <div className="space-y-1.5">
          <p>
            Not a member yet? <AccentLink to="/signup">Sign up</AccentLink>
          </p>
          <p>
            <AccentLink to="/privacy">Privacy</AccentLink> ·{' '}
            <AccentLink to="/terms">Terms</AccentLink>
          </p>
        </div>
      }
    >
      {loaderData.ended === null ? null : (
        <div className="mt-8">
          <Notice title="Signed out">{ENDED_NOTES[loaderData.ended]}</Notice>
        </div>
      )}
      <Form method="post" className="mt-8 space-y-5">
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          invalid={invalid}
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          invalid={invalid}
        />
        {actionData?.challenged === true ? (
          <TurnstileField siteKey={loaderData.siteKey} action="login" />
        ) : null}
        {actionData === undefined ? null : (
          <FormAlert key={actionData.error}>
            {actionData.error}
            {actionData.unverified ? (
              <>
                {' '}
                <AccentLink to="/verify">Send me a new link</AccentLink>
              </>
            ) : null}
          </FormAlert>
        )}
        <Button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
        <p className="text-sm text-ink-soft">
          <AccentLink to="/forgot-password">Forgotten your password?</AccentLink>
        </p>
      </Form>
    </AuthLayout>
  )
}

export const ErrorBoundary = AuthErrorBoundary
