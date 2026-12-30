import { useState } from 'react'
import { data, Form, redirect, useNavigation } from 'react-router'
import { AuthErrorBoundary, AuthLayout, AuthOutcome } from '../components/auth-layout'
import { checkedLabel, TurnstileField } from '../components/turnstile'
import { AccentLink, Button, Field, FormAlert } from '../components/ui'
import { phrase, said, t } from '../i18n/text'
import { requestReset } from '../lib/cms-auth.server'
import { cloudflareContext } from '../lib/context'
import { guardPublicForm } from '../lib/guard.server'
import { turnstileSiteKey } from '../lib/turnstile.server'
import type { Route } from './+types/forgot-password'

const MAYBE_SENT = phrase(
  'If that address has a membership, a link is in its inbox or on its way. We send one at most every ten minutes, so look for an earlier one too.',
)

export function meta() {
  return [{ title: t('Reset your password — Portofoliu') }]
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
  await requestReset(env, String(guard.form.get('email') ?? '').trim())
  throw redirect('/forgot-password?sent=1')
}

export default function ForgotPassword({ loaderData, actionData }: Route.ComponentProps) {
  const navigation = useNavigation()
  const busy = navigation.state !== 'idle'
  const [waiting, setWaiting] = useState(false)

  if (loaderData.sent) {
    return (
      <AuthOutcome
        title={t('Check your inbox')}
        lede={said(MAYBE_SENT)}
        note={t(
          'A reset link works once, within the hour after it was first sent, and the email says how long it has left. If you never finished signing up, the email holds the link to set your first password instead. If nothing arrives within a few minutes, check your spam folder.',
        )}
        footer={<AccentLink to="/login">{t('Back to sign in')}</AccentLink>}
      />
    )
  }

  return (
    <AuthLayout
      title={t('Reset your password')}
      lede={t(
        'Tell us the address you sign in with and we will send a link that sets a new password.',
      )}
      footer={<AccentLink to="/login">{t('Back to sign in')}</AccentLink>}
    >
      <Form method="post" className="mt-8 space-y-5">
        <Field
          label={t('Email')}
          name="email"
          type="email"
          autoComplete="username"
          placeholder="you@example.com"
        />
        <TurnstileField
          siteKey={loaderData.siteKey}
          action="forgot-password"
          onWaiting={setWaiting}
        />
        {actionData === undefined ? null : (
          <FormAlert key={actionData.error}>{said(actionData.error)}</FormAlert>
        )}
        <Button disabled={busy}>
          {checkedLabel({ waiting, busy }, t('Send the link'), t('Sending…'))}
        </Button>
      </Form>
    </AuthLayout>
  )
}

export const ErrorBoundary = AuthErrorBoundary
