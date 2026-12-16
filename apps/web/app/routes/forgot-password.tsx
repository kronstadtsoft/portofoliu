import { data, Form, redirect, useNavigation } from 'react-router'
import { AuthErrorBoundary, AuthLayout, AuthOutcome } from '../components/auth-layout'
import { TurnstileField } from '../components/turnstile'
import { AccentLink, Button, Field, FormAlert } from '../components/ui'
import { forgotPassword } from '../lib/cms-auth.server'
import { cloudflareContext } from '../lib/context'
import { guardPublicForm } from '../lib/guard.server'
import { turnstileSiteKey } from '../lib/turnstile.server'
import type { Route } from './+types/forgot-password'

export function meta() {
  return [{ title: 'Reset your password — Portofoliu' }]
}

export function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  return {
    sent: new URL(request.url).searchParams.get('sent') === '1',
    siteKey: turnstileSiteKey(env),
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const guard = await guardPublicForm(env, request, {
    action: 'forgot-password',
    binding: 'RECOVERY_LIMITER',
    challenge: true,
  })
  if (!guard.ok) {
    return data({ error: guard.error }, { status: guard.status })
  }
  await forgotPassword(env, String(guard.form.get('email') ?? '').trim())
  throw redirect('/forgot-password?sent=1')
}

export default function ForgotPassword({ loaderData, actionData }: Route.ComponentProps) {
  const navigation = useNavigation()
  const busy = navigation.state !== 'idle'

  if (loaderData.sent) {
    return (
      <AuthOutcome
        title="Check your inbox"
        lede="If that address belongs to a member, a reset link is on its way to it."
        note="The link works once and stops working an hour from now. Opening it brings you back here to choose the new password."
        footer={<AccentLink to="/login">Back to sign in</AccentLink>}
      />
    )
  }

  return (
    <AuthLayout
      title="Reset your password"
      lede="Tell us the address you sign in with and we will send a link that sets a new password."
      footer={<AccentLink to="/login">Back to sign in</AccentLink>}
    >
      <Form method="post" className="mt-8 space-y-5">
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
        />
        <TurnstileField siteKey={loaderData.siteKey} action="forgot-password" />
        {actionData === undefined ? null : (
          <FormAlert key={actionData.error}>{actionData.error}</FormAlert>
        )}
        <Button disabled={busy}>{busy ? 'Sending…' : 'Send the link'}</Button>
      </Form>
    </AuthLayout>
  )
}

export const ErrorBoundary = AuthErrorBoundary
