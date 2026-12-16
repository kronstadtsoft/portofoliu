import { MIN_PASSWORD_LENGTH, PASSWORD_RULE, SHORT_PASSWORD_MESSAGE } from '@portfolio/shared'
import { data, Form, redirect, useNavigation } from 'react-router'
import { AuthErrorBoundary, AuthLayout, AuthOutcome } from '../components/auth-layout'
import { AccentLink, AddressField, Button, Field, FormAlert } from '../components/ui'
import { SUSPENDED_SAVED_COPY } from '../lib/account-status'
import {
  linkAddress,
  refusedAsSuspended,
  resetPassword,
  UNAVAILABLE_MESSAGE,
  UNKNOWN_LINK_OWNER,
} from '../lib/cms-auth.server'
import { cloudflareContext } from '../lib/context'
import {
  clearedResetTokenCookie,
  resetTokenCookie,
  resetTokenFromCookie,
  sessionCookie,
} from '../lib/cookies.server'
import { guardPublicForm } from '../lib/guard.server'
import type { Route } from './+types/reset-password'

const SERVER_ERROR = 500

export function meta() {
  return [{ title: 'Choose a new password — Portofoliu' }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const url = new URL(request.url)
  const fromLink = url.searchParams.get('token')
  if (fromLink !== null) {
    throw redirect('/reset-password', {
      headers: { 'Set-Cookie': resetTokenCookie(fromLink) },
    })
  }
  const token = resetTokenFromCookie(request)
  const owner = token === null ? UNKNOWN_LINK_OWNER : await linkAddress(env, 'reset', token)
  return {
    ...owner,
    hasToken: token !== null,
    suspended: url.searchParams.get('saved') === 'suspended',
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const guard = await guardPublicForm(env, request, {
    action: 'reset-password',
    binding: 'RECOVERY_LIMITER',
    challenge: false,
  })
  if (!guard.ok) {
    return data({ error: guard.error, invalid: false }, { status: guard.status })
  }
  const token = resetTokenFromCookie(request) ?? ''
  const password = String(guard.form.get('password') ?? '')
  const confirmation = String(guard.form.get('confirmation') ?? '')

  if (password !== confirmation) {
    return data({ error: 'Those two passwords are not the same.', invalid: true }, { status: 400 })
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return data({ error: SHORT_PASSWORD_MESSAGE, invalid: true }, { status: 400 })
  }

  const result = await resetPassword(env, token, password)

  if (result.ok && result.token !== null) {
    const headers = new Headers()
    headers.append('Set-Cookie', sessionCookie(result.token, result.exp))
    headers.append('Set-Cookie', clearedResetTokenCookie())
    throw redirect('/', { headers })
  }

  if (refusedAsSuspended(result.error)) {
    throw redirect('/reset-password?saved=suspended', {
      headers: { 'Set-Cookie': clearedResetTokenCookie() },
    })
  }

  if (result.status >= SERVER_ERROR || !result.error.parsed) {
    return data({ error: UNAVAILABLE_MESSAGE, invalid: false }, { status: 502 })
  }

  return data(
    { error: 'That reset link is invalid or has expired. Ask for a new one.', invalid: false },
    { status: 400 },
  )
}

export default function ResetPassword({ loaderData, actionData }: Route.ComponentProps) {
  const navigation = useNavigation()
  const busy = navigation.state !== 'idle'

  if (loaderData.suspended) {
    return (
      <AuthOutcome
        title="Password saved"
        lede={SUSPENDED_SAVED_COPY.lede}
        note={SUSPENDED_SAVED_COPY.note}
        footer={<AccentLink to="/account-suspended">What this means</AccentLink>}
      />
    )
  }

  if (!loaderData.hasToken || loaderData.link !== null) {
    const [title, lede] =
      loaderData.link === null
        ? ['That reset link did not carry a token', 'Nothing here can set a password without one.']
        : [
            'That reset link no longer works',
            'It was already used, or it is more than an hour old.',
          ]
    return (
      <AuthOutcome
        title={title}
        lede={lede}
        note="A reset link works once and stops working an hour after it was sent. Open the newest one from your inbox, or ask for another."
        footer={<AccentLink to="/forgot-password">Ask for a new link</AccentLink>}
      />
    )
  }

  return (
    <AuthLayout
      title="Choose a new password"
      lede="Pick something long. This link works once."
      footer={
        <span>
          Link expired? <AccentLink to="/forgot-password">Ask for another</AccentLink>
        </span>
      }
    >
      <Form method="post" className="mt-8 space-y-5">
        <AddressField email={loaderData.email} />
        <Field
          label="New password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          hint={PASSWORD_RULE}
          invalid={actionData?.invalid === true}
        />
        <Field
          label="Repeat it"
          name="confirmation"
          type="password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          invalid={actionData?.invalid === true}
        />
        {actionData === undefined ? null : (
          <FormAlert key={actionData.error}>{actionData.error}</FormAlert>
        )}
        <Button disabled={busy}>{busy ? 'Saving…' : 'Save the password'}</Button>
      </Form>
    </AuthLayout>
  )
}

export const ErrorBoundary = AuthErrorBoundary
