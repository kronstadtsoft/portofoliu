import {
  PASSWORD_MESSAGES,
  PASSWORD_RULE,
  PASSWORD_SAVED_CODE,
  passwordProblem,
} from '@portfolio/shared'
import { data, Form, redirect, useNavigation } from 'react-router'
import { AuthErrorBoundary, AuthLayout, AuthOutcome } from '../components/auth-layout'
import { MISMATCH_MESSAGE, PasswordField } from '../components/password-field'
import { AccentLink, AddressField, Button, FormAlert } from '../components/ui'
import { SUSPENDED_SAVED_COPY } from '../lib/account-status'
import {
  linkAddress,
  refusedAsSuspended,
  refusedPassword,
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
import { passwordSaved } from '../lib/settings-write.server'
import type { Route } from './+types/reset-password'

const SERVER_ERROR = 500

function titleOf(state: {
  hasToken: boolean
  link: string | null
  suspended: boolean
  savedOnly: boolean
}): string {
  if (state.suspended || state.savedOnly) {
    return 'Password saved'
  }
  if (!state.hasToken) {
    return 'Open the link from your email'
  }
  return state.link === null ? 'Choose a new password' : 'That reset link no longer works'
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [
    {
      title: `${loaderData === undefined ? 'Choose a new password' : titleOf(loaderData)} — Portofoliu`,
    },
  ]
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
    savedOnly: url.searchParams.get('saved') === 'password',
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
    return data({ error: MISMATCH_MESSAGE, invalid: true }, { status: 400 })
  }
  const problem = passwordProblem(password, { email: String(guard.form.get('username') ?? '') })
  if (problem !== null) {
    return data({ error: problem, invalid: true }, { status: 400 })
  }

  const result = await resetPassword(env, token, password)

  if (result.ok && result.token !== null) {
    const headers = new Headers()
    headers.append('Set-Cookie', sessionCookie(result.token, result.exp))
    headers.append('Set-Cookie', clearedResetTokenCookie())
    throw redirect(`/settings?saved=${passwordSaved(result.access)}`, { headers })
  }

  if (refusedAsSuspended(result.error)) {
    throw redirect('/reset-password?saved=suspended', {
      headers: { 'Set-Cookie': clearedResetTokenCookie() },
    })
  }

  // The CMS changed the password but could not sign the member in; the link is spent.
  if (result.error.data?.['code'] === PASSWORD_SAVED_CODE) {
    throw redirect('/reset-password?saved=password', {
      headers: { 'Set-Cookie': clearedResetTokenCookie() },
    })
  }

  const refused = refusedPassword(result.status, result.error)
  if (refused !== null) {
    return data({ error: PASSWORD_MESSAGES[refused], invalid: true }, { status: 400 })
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

  if (loaderData.savedOnly) {
    return (
      <AuthOutcome
        title="Password saved"
        lede="Your password was changed. Sign in with the new one."
        note="We could not sign you in just now, but the new password is in place and the reset link is used up."
        footer={<AccentLink to="/login">Sign in</AccentLink>}
      />
    )
  }

  if (!loaderData.hasToken || loaderData.link !== null) {
    return (
      <AuthOutcome
        title={titleOf(loaderData)}
        lede={
          loaderData.link === null
            ? 'This page sets a new password only when opened from a reset email.'
            : 'It was already used, or it is more than an hour old.'
        }
        note="A reset link works once and stops working an hour after it was sent. Open the newest one from your inbox, or ask for another."
        footer={<AccentLink to="/forgot-password">Ask for a new link</AccentLink>}
      />
    )
  }

  return (
    <AuthLayout
      title="Choose a new password"
      lede="Pick a long password, or let your password manager make one. This link works once."
      footer={
        <span>
          Link expired? <AccentLink to="/forgot-password">Ask for another</AccentLink>
        </span>
      }
    >
      <Form method="post" className="mt-8 space-y-5">
        <AddressField email={loaderData.email} />
        <PasswordField
          label="New password"
          name="password"
          autoComplete="new-password"
          hint={PASSWORD_RULE}
          rule={{ email: loaderData.email }}
          error={actionData?.invalid === true ? actionData.error : null}
        />
        <PasswordField
          label="Repeat the password"
          name="confirmation"
          autoComplete="new-password"
          matches="password"
        />
        {actionData === undefined || actionData.invalid ? null : (
          <FormAlert key={actionData.error}>{actionData.error}</FormAlert>
        )}
        <Button disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</Button>
      </Form>
    </AuthLayout>
  )
}

export const ErrorBoundary = AuthErrorBoundary
