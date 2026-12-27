import { data, Form, redirect } from 'react-router'
import { FailureNotice, SubmitRow } from '../components/form'
import { HoldingFields } from '../components/holding-form'
import { RouteErrorBoundary } from '../components/route-error'
import { AccentLink, PageHeading } from '../components/ui'
import { rich, t } from '../i18n/text'
import { accountOptions, getSettings, listAccounts } from '../lib/cms-docs.server'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { holdingBody, readForm } from '../lib/ledger-fields'
import { writeDoc } from '../lib/ledger-write.server'
import { draftOf, NO_FAILURE } from '../lib/payload-errors'
import { refreshAfterSave } from '../lib/portfolio.server'
import { showsSample } from '../lib/sample/session.server'
import type { Route } from './+types/holdings.new'

const NO_MANUAL_VALUE = { amount: null, asOf: null }

export function meta() {
  return [{ title: t('Add holding — Portofoliu') }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const [accounts, settings] = await Promise.all([listAccounts(cms), getSettings(cms)])
  const wanted = new URL(request.url).searchParams.get('account')
  const prefill = accounts.find((account) => String(account.id) === wanted)
  return {
    accounts: accountOptions(accounts),
    baseCurrency: settings.baseCurrency,
    // A visitor of the sample has not agreed to anything, so nothing they type leaves it.
    findable: !showsSample(request),
    draft: prefill === undefined ? {} : { account: String(prefill.id) },
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env, ctx } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  const read = readForm(() => holdingBody(form, NO_MANUAL_VALUE, new Date()))
  const result = read.ok ? await writeDoc(cms, '/api/holdings', 'POST', read.value) : read
  if (!result.ok) {
    return data({ failure: result.failure, draft: draftOf(form) }, { status: 400 })
  }
  if (
    read.ok &&
    read.value['valuation'] === 'price-feed' &&
    read.value['lifecycle'] !== 'delisted' &&
    read.value['symbol'] !== null
  ) {
    ctx.waitUntil(refreshAfterSave(env, result.owner ?? request))
  }
  throw redirect(`/holdings?saved=added&id=${result.id ?? ''}`)
}

export const ErrorBoundary = RouteErrorBoundary

export default function NewHolding({ loaderData, actionData }: Route.ComponentProps) {
  const failure = actionData?.failure ?? NO_FAILURE
  const draft = actionData?.draft ?? loaderData.draft
  return (
    <div className="max-w-xl space-y-6">
      <PageHeading kicker={t('New holding')} title={t('Add holding')} />

      <p className="text-sm leading-relaxed text-ink-soft">
        {rich('In a bank or brokerage account, or held directly. <a>Manage accounts</a>', {
          a: (inner) => <AccentLink to="/accounts">{inner}</AccentLink>,
        })}
      </p>

      <Form method="post" className="space-y-5">
        <FailureNotice failure={failure} />
        <HoldingFields
          draft={draft}
          errors={failure.fields}
          accounts={loaderData.accounts}
          baseCurrency={loaderData.baseCurrency}
          findable={loaderData.findable}
        />
        <SubmitRow label={t('Add holding')} busyLabel={t('Adding…')} cancelTo="/holdings" />
      </Form>
    </div>
  )
}
