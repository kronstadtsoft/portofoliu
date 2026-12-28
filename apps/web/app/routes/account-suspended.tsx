import { Form, redirect, useNavigation } from 'react-router'
import { AuthErrorBoundary, AuthLayout } from '../components/auth-layout'
import { AccentLink, Button, Notice } from '../components/ui'
import { said, t } from '../i18n/text'
import { SUSPENDED_COPY, suspendedNote } from '../lib/account-status'
import { currentUser } from '../lib/cms.server'
import { cloudflareContext } from '../lib/context'
import type { Route } from './+types/account-suspended'

export function meta() {
  return [{ title: t('Membership suspended — Portofoliu') }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const user = await currentUser(env, request)
  if (user !== null && user.status === 'active') {
    throw redirect('/')
  }
  return { email: user === null ? null : user.email }
}

export default function AccountSuspended({ loaderData }: Route.ComponentProps) {
  const navigation = useNavigation()
  const busy = navigation.state !== 'idle'

  return (
    <AuthLayout
      title={said(SUSPENDED_COPY.title)}
      lede={said(SUSPENDED_COPY.lede)}
      footer={
        loaderData.email === null ? (
          <AccentLink to="/login">{t('Back to sign in')}</AccentLink>
        ) : (
          <Form method="post" action="/logout">
            <Button variant="quiet" disabled={busy}>
              {t('Sign out')}
            </Button>
          </Form>
        )
      }
    >
      <div className="mt-8 space-y-4">
        {loaderData.email === null ? null : (
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-ink-faint">
            {loaderData.email}
          </p>
        )}
        <Notice>{suspendedNote()}</Notice>
      </div>
    </AuthLayout>
  )
}

export const ErrorBoundary = AuthErrorBoundary
