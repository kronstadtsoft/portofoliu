import { connectNext, PASSWORD_MESSAGES, PASSWORD_RULE, SIGNUP_LINK_HOURS } from '@portfolio/shared'
import { useState } from 'react'
import { data, Form, redirect, useNavigation } from 'react-router'
import { AuthErrorBoundary, AuthLayout, AuthOutcome } from '../components/auth-layout'
import { MISMATCH_MESSAGE, PasswordField } from '../components/password-field'
import { checkedLabel, TurnstileField } from '../components/turnstile'
import { AccentLink, AddressField, Button, Field, FormAlert, Notice } from '../components/ui'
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
    return 'A fresh link is on its way'
  }
  if (!state.hasToken) {
    return 'Open the link from your email'
  }
  if (state.link === null) {
    return 'Set your password'
  }
  return state.link === 'expired' ? 'That link has expired' : 'That link did not work'
}

function deadLinkLede(state: { hasToken: boolean; link: string | null }): string {
  if (!state.hasToken) {
    return 'This page sets your password only when opened from the sign-up email.'
  }
  return state.link === 'expired'
    ? `A link to set your password works for ${SIGNUP_LINK_HOURS} hours.`
    : 'The link was already used, or it is not one of ours.'
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [
    {
      title: `${loaderData === undefined ? 'Set your password' : titleOf(loaderData)} — Portofoliu`,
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
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        placeholder="you@example.com"
      />
      <TurnstileField siteKey={siteKey} action="resend-verification" onWaiting={setWaiting} />
      {error === null ? null : <Notice tone="alert">{error}</Notice>}
      <Button disabled={busy}>
        {checkedLabel({ waiting, busy }, 'Send a new link', 'Sending…')}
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
        title="A fresh link is on its way"
        lede="If that address has a membership still waiting for its password, a new link has just been sent to it."
        note="Use the newest email: an earlier link stops working once a new one is issued, and only one link goes out every ten minutes. If nothing arrives, the membership may already be set up. Sign in, or reset the password."
        footer={<AccentLink to="/login">Back to sign in</AccentLink>}
      />
    )
  }

  if (!loaderData.hasToken || loaderData.link !== null) {
    return (
      <AuthLayout
        title={titleOf(loaderData)}
        lede={deadLinkLede(loaderData)}
        footer={<AccentLink to="/login">Back to sign in</AccentLink>}
      >
        <div className="mt-8 space-y-5">
          <Notice>
            A link works once. If you already chose a password, sign in. Otherwise ask for a new
            link below.
          </Notice>
          <ResendForm siteKey={loaderData.siteKey} error={resendError} />
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title="Set your password"
      lede="Choose the password for your membership. Once it is set, you are signed in."
      footer={<AccentLink to="/login">Already set it? Sign in</AccentLink>}
    >
      {loaderData.signedInAs === null ? null : (
        <div className="mt-8">
          <Notice>
            You are signed in as {loaderData.signedInAs}. Setting this password signs you in as{' '}
            {loaderData.email ?? 'the new member'} instead.
          </Notice>
        </div>
      )}
      <Form method="post" action={loaderData.completeTo} className="mt-8 space-y-5">
        <AddressField email={loaderData.email} />
        <Field
          label="Name"
          name="name"
          autoComplete="name"
          required={false}
          placeholder="Optional"
        />
        <PasswordField
          label="Password"
          name="password"
          autoComplete="new-password"
          hint={PASSWORD_RULE}
          rule={{ email: loaderData.email }}
        />
        <PasswordField
          label="Repeat the password"
          name="confirmation"
          autoComplete="new-password"
          matches="password"
        />
        {loaderData.problem === null ? null : (
          <FormAlert key={loaderData.problem}>{loaderData.problem}</FormAlert>
        )}
        <Button disabled={busy}>{busy ? 'Setting up…' : 'Set password and sign in'}</Button>
      </Form>
    </AuthLayout>
  )
}

export const ErrorBoundary = AuthErrorBoundary
