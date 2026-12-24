import { data, Form, redirect } from 'react-router'
import { FailureNotice, SubmitRow } from '../components/form'
import { RouteErrorBoundary } from '../components/route-error'
import { TransactionFields } from '../components/transaction-form'
import { ButtonLink, EmptyState, PageHeading } from '../components/ui'
import { getSettings, listHoldings, readMarket } from '../lib/cms-docs.server'
import { cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { textOf, todayIso } from '../lib/ledger-fields'
import { writeDoc } from '../lib/ledger-write.server'
import { draftOf, NO_FAILURE } from '../lib/payload-errors'
import { holdingChoices, newEntryIn, onForm } from '../lib/transactions'
import type { Route } from './+types/transactions.new'

export function meta() {
  return [{ title: 'Record a transaction — Portofoliu' }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const [settings, holdings, { prices }] = await Promise.all([
    getSettings(cms),
    listHoldings(cms),
    readMarket(cms, 'mine', { rates: false }),
  ])
  const choices = holdingChoices(holdings, ({ symbol }) =>
    symbol === null ? null : (prices.get(symbol)?.currency ?? null),
  )
  const asked = new URL(request.url).searchParams.get('holding')
  return {
    choices,
    picked: choices.find(({ value }) => value === asked)?.value ?? null,
    baseCurrency: settings.baseCurrency,
    today: todayIso(settings.timeZone),
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  return await keepingDraft(
    async () => {
      const read = newEntryIn(form)
      const saved = read.ok ? await writeDoc(cms, '/api/transactions', 'POST', read.value) : read
      if (!saved.ok) {
        return data({ failure: onForm(saved.failure), draft: draftOf(form) }, { status: 400 })
      }
      const id = 'id' in saved ? saved.id : null
      throw redirect(`/holdings/${textOf(form, 'holding')}/transactions?saved=added&id=${id}`)
    },
    (failure) => data({ failure, draft: draftOf(form) }, { status: 400 }),
  )
}

export const ErrorBoundary = RouteErrorBoundary

export default function NewTransaction({ loaderData, actionData }: Route.ComponentProps) {
  const { choices, picked, baseCurrency, today } = loaderData
  const failure = actionData?.failure ?? NO_FAILURE
  const opening = picked === null ? { date: today } : { date: today, holding: picked }
  const draft = actionData?.draft ?? opening
  return (
    <div className="max-w-xl space-y-6">
      <PageHeading kicker="New" title="Record a transaction" />
      {choices.length === 0 ? (
        <EmptyState
          title="Nothing to record it on"
          action={<ButtonLink to="/holdings/new">Add a holding</ButtonLink>}
        >
          A transaction belongs to a holding. Add the holding first.
        </EmptyState>
      ) : (
        <>
          <p className="text-sm leading-relaxed text-ink-soft">
            Something that already happened: a purchase, a sale, or income that reached you. Nothing
            is bought or sold here.
          </p>
          <Form method="post" className="space-y-5">
            <FailureNotice failure={failure} />
            <TransactionFields
              draft={draft}
              errors={failure.fields}
              baseCurrency={baseCurrency}
              holdings={choices}
            />
            <SubmitRow
              label="Record transaction"
              busyLabel="Recording…"
              cancelTo={picked === null ? '/transactions' : `/holdings/${picked}/transactions`}
            />
          </Form>
        </>
      )}
    </div>
  )
}
