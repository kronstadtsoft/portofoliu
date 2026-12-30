import { data, Form, redirect } from 'react-router'
import { AuthErrorBoundary, AuthLayout } from '../components/auth-layout'
import { AccentLink, Button, Field, FormAlert, useBusy } from '../components/ui'
import { said, t } from '../i18n/text'
import { safeNext } from '../lib/cms.server'
import { finishSecondStep } from '../lib/cms-auth.server'
import { cloudflareContext } from '../lib/context'
import { challengeFromCookie, clearedChallengeCookie, sessionCookie } from '../lib/cookies.server'
import { guardPublicForm } from '../lib/guard.server'
import type { Route } from './+types/login.code'

const STATUS = { 'wrong-code': 401, 'too-many': 429, unavailable: 502 } as const

export function meta() {
  return [{ title: t('Enter your code — Portofoliu') }]
}

const nextOf = (request: Request): string => safeNext(new URL(request.url).searchParams.get('next'))

/** Back to the first step, with the page the person was going to. */
function startAgain(request: Request, ended: 'late' | null): Response {
  const params = new URLSearchParams(ended === null ? {} : { ended })
  const next = nextOf(request)
  if (next !== '/') {
    params.set('next', next)
  }
  return redirect(params.size === 0 ? '/login' : `/login?${params}`, {
    headers: { 'Set-Cookie': clearedChallengeCookie() },
  })
}

export function loader({ request }: Route.LoaderArgs) {
  if (challengeFromCookie(request) === null) {
    throw startAgain(request, null)
  }
  return null
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const guard = await guardPublicForm(env, request, {
    action: 'two-step',
    binding: 'LOGIN_LIMITER',
    challenge: false,
  })
  if (!guard.ok) {
    return data({ error: guard.error, wrong: false }, { status: guard.status })
  }
  const challenge = challengeFromCookie(request)
  if (challenge === null) {
    throw startAgain(request, 'late')
  }
  const done = await finishSecondStep(env, challenge, String(guard.form.get('code') ?? ''))
  if (done.ok) {
    const headers = new Headers()
    headers.append('Set-Cookie', sessionCookie(done.token, done.exp))
    headers.append('Set-Cookie', clearedChallengeCookie())
    throw redirect(nextOf(request), { headers })
  }
  if (done.kind === 'suspended') {
    throw redirect('/account-suspended', {
      headers: { 'Set-Cookie': clearedChallengeCookie() },
    })
  }
  if (done.kind === 'expired') {
    throw startAgain(request, 'late')
  }
  return data(
    { error: done.message, wrong: done.kind === 'wrong-code' },
    { status: STATUS[done.kind] },
  )
}

export default function LoginCode({ actionData }: Route.ComponentProps) {
  const busy = useBusy()
  return (
    <AuthLayout
      title={t('Enter your code')}
      lede={t('Open your authenticator app and type the six-digit code it shows for Portofoliu.')}
      footer={<AccentLink to="/login">{t('Sign in as someone else')}</AccentLink>}
    >
      <Form method="post" className="mt-8 space-y-5">
        <Field
          label={t('Code')}
          name="code"
          autoComplete="one-time-code"
          hint={t('No phone at hand? Type one of your recovery codes instead.')}
          invalid={actionData?.wrong === true}
        />
        {actionData === undefined ? null : (
          <FormAlert key={actionData.error}>{said(actionData.error)}</FormAlert>
        )}
        <Button disabled={busy}>{busy ? t('Checking…') : t('Sign in')}</Button>
      </Form>
    </AuthLayout>
  )
}

export const ErrorBoundary = AuthErrorBoundary
