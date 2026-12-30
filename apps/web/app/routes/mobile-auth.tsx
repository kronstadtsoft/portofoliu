import { useEffect } from 'react'
import { Form, redirect } from 'react-router'
import { AuthErrorBoundary, AuthLayout } from '../components/auth-layout'
import { AccentLink, Button, Card, KICKER, Notice, useBusy } from '../components/ui'
import { said, t } from '../i18n/text'
import { currentUser } from '../lib/cms.server'
import { cloudflareContext } from '../lib/context'
import { tokenFromCookie } from '../lib/cookies.server'
import {
  jwtExpiryOf,
  mobileCallbackUrl,
  parseMobileAuthParams,
  sealMobileAuthCode,
} from '../lib/mobile-auth.server'
import type { Route } from './+types/mobile-auth'

export function meta() {
  return [{ title: t('Sign in to mobile app — Portofoliu') }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const url = new URL(request.url)
  const auth = parseMobileAuthParams(url.searchParams)
  if (auth === null) {
    return { valid: false as const, email: '' }
  }
  const user = await currentUser(env, request)
  if (user === null) {
    const next = `${url.pathname}${url.search}`
    throw redirect(`/login?next=${encodeURIComponent(next)}`)
  }
  if (user.status !== 'active') {
    throw redirect('/account-suspended')
  }
  return { valid: true as const, email: user.email }
}

type Outcome =
  | { readonly outcome: 'continue'; readonly continueTo: string; readonly cancelled: boolean }
  | { readonly outcome: 'error'; readonly message: string }

export async function action({ request, context }: Route.ActionArgs): Promise<Outcome> {
  const { env } = context.get(cloudflareContext)
  const url = new URL(request.url)
  const auth = parseMobileAuthParams(url.searchParams)
  if (auth === null) {
    return { outcome: 'error', message: t('This mobile sign-in request is invalid or incomplete.') }
  }
  const form = await request.formData()
  if (String(form.get('intent') ?? '') === 'cancel') {
    return {
      outcome: 'continue',
      cancelled: true,
      continueTo: mobileCallbackUrl({ error: 'access_denied', state: auth.state }),
    }
  }
  const user = await currentUser(env, request)
  const token = tokenFromCookie(request)
  if (user === null || token === null) {
    const next = `${url.pathname}${url.search}`
    throw redirect(`/login?next=${encodeURIComponent(next)}`)
  }
  if (user.status !== 'active') {
    throw redirect('/account-suspended')
  }
  try {
    const code = await sealMobileAuthCode(
      env.SIGNUP_SECRET ?? '',
      { token, exp: jwtExpiryOf(token), challenge: auth.challenge, userId: user.id },
      new Date(),
    )
    return {
      outcome: 'continue',
      cancelled: false,
      continueTo: mobileCallbackUrl({ code, state: auth.state }),
    }
  } catch {
    return {
      outcome: 'error',
      message: t('Could not complete mobile sign-in just now. Return to the app and try again.'),
    }
  }
}

export const ErrorBoundary = AuthErrorBoundary

function HandOff({ continueTo, cancelled }: { continueTo: string; cancelled: boolean }) {
  useEffect(() => {
    globalThis.location.assign(continueTo)
  }, [continueTo])
  return (
    <AuthLayout
      title={cancelled ? t('Sign-in cancelled') : t('Returning to Portofoliu')}
      lede={
        cancelled
          ? t('Nothing was signed in. You can close this window and return to the app.')
          : t('Your device is ready. If the app does not open automatically, tap below.')
      }
      footer={<AccentLink to="/">{t('Open web ledger')}</AccentLink>}
    >
      <div className="mt-8 space-y-4">
        <a
          href={continueTo}
          className="inline-flex min-h-11 items-center justify-center rounded-md bg-accent px-5 py-2.5 text-sm font-medium text-on-accent"
        >
          {cancelled ? t('Return to app') : t('Open Portofoliu app')}
        </a>
      </div>
    </AuthLayout>
  )
}

export default function MobileAuth({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useBusy()

  if (actionData?.outcome === 'continue') {
    return <HandOff continueTo={actionData.continueTo} cancelled={actionData.cancelled} />
  }

  if (!loaderData.valid) {
    return (
      <AuthLayout
        title={t('Invalid sign-in link')}
        lede={t(
          'Start sign-in from the Portofoliu mobile app so this device can verify the request.',
        )}
        footer={<AccentLink to="/">{t('Back to Portofoliu')}</AccentLink>}
      >
        <div className="mt-8">
          <Notice tone="warn">
            {t('The sign-in challenge or state parameter is missing or malformed.')}
          </Notice>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title={t('Continue to the app')}
      lede={t('Confirm that you want to sign the Portofoliu mobile app into this membership.')}
      footer={<AccentLink to="/">{t('Stay on the web')}</AccentLink>}
    >
      <div className="mt-8 space-y-5">
        <Card className="px-5 py-4">
          <p className={KICKER}>{t('Signed in as')}</p>
          <p className="mt-1.5 break-all font-mono text-sm text-ink">{loaderData.email}</p>
        </Card>
        {actionData?.outcome === 'error' ? (
          <Notice tone="alert">{said(actionData.message)}</Notice>
        ) : null}
        <Form method="post" className="flex flex-wrap gap-3">
          <Button name="intent" value="approve" disabled={busy}>
            {busy ? t('Opening app…') : t('Continue to Portofoliu app')}
          </Button>
          <Button name="intent" value="cancel" variant="quiet" disabled={busy}>
            {t('Cancel')}
          </Button>
        </Form>
        <p className="text-xs leading-relaxed text-ink-soft">
          {t(
            'This opens a session for this device only. You can sign out in the app at any time, or change your password in Settings to end every session.',
          )}
        </p>
      </div>
    </AuthLayout>
  )
}
