import { data, Form, redirect } from 'react-router'
import { AccountFields } from '../components/account-form'
import { FailureNotice, SubmitRow } from '../components/form'
import { RouteErrorBoundary } from '../components/route-error'
import { PageHeading } from '../components/ui'
import { t } from '../i18n/text'
import { getSettings } from '../lib/cms-docs.server'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { accountBody } from '../lib/ledger-fields'
import { writeDoc } from '../lib/ledger-write.server'
import { draftOf, NO_FAILURE } from '../lib/payload-errors'
import type { Route } from './+types/accounts.new'

export function meta() {
  return [{ title: t('Add account — Portofoliu') }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const settings = await getSettings(cmsReader(env, request))
  return { baseCurrency: settings.baseCurrency }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  const result = await writeDoc(cms, '/api/accounts', 'POST', accountBody(form, false))
  if (!result.ok) {
    return data({ failure: result.failure, draft: draftOf(form) }, { status: 400 })
  }
  throw redirect(`/accounts?saved=added&id=${result.id ?? ''}`)
}

export const ErrorBoundary = RouteErrorBoundary

export default function NewAccount({ loaderData, actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  const draft = actionData?.draft ?? { currency: loaderData.baseCurrency }
  return (
    <div className="max-w-xl space-y-6">
      <PageHeading kicker={t('New')} title={t('Add account')} />

      <p className="text-sm leading-relaxed text-ink-soft">
        {t(
          'An account is where a holding sits: a broker, a bank. Anything held directly needs none.',
        )}
      </p>

      <Form method="post" className="space-y-5">
        <FailureNotice failure={failure} />
        <AccountFields draft={draft} errors={failure.fields} />
        <SubmitRow label={t('Create account')} busyLabel={t('Creating…')} cancelTo="/accounts" />
      </Form>
    </div>
  )
}
