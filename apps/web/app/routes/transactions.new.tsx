import { data, Form, redirect } from 'react-router'
import { DividendFacts } from '../components/dividends'
import { FailureNotice, SubmitRow } from '../components/form'
import { RouteErrorBoundary } from '../components/route-error'
import { TransactionFields } from '../components/transaction-form'
import { ButtonLink, EmptyState, PageHeading } from '../components/ui'
import { rich, t } from '../i18n/text'
import { getSettings, listAccounts, listHoldings, readMarket } from '../lib/cms-docs.server'
import { cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { dividendsToRecord } from '../lib/dividends.server'
import { type Draft, todayIso } from '../lib/ledger-fields'
import { draftOf, NO_FAILURE } from '../lib/payload-errors'
import {
  distinctNames,
  dividendDraft,
  holdingChoices,
  newEntryIn,
  onForm,
} from '../lib/transactions'
import { recordOnce } from '../lib/transactions.server'
import type { Route } from './+types/transactions.new'

export function meta() {
  return [{ title: t('Record a transaction — Portofoliu') }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const [settings, holdings, accounts, market] = await Promise.all([
    getSettings(cms),
    listHoldings(cms),
    listAccounts(cms),
    readMarket(cms, 'mine', { rates: false }),
  ])
  const choices = holdingChoices(holdings, distinctNames(holdings, accounts), ({ symbol }) =>
    symbol === null ? null : (market.prices.get(symbol)?.currency ?? null),
  )
  const { searchParams } = new URL(request.url)
  const asked = searchParams.get('holding')
  const today = todayIso(settings.timeZone)
  const day = searchParams.get('dividend')
  const dividends =
    day === null
      ? []
      : await dividendsToRecord(
          cms,
          holdings.filter(({ id }) => String(id) === asked),
          market,
          today,
        )
  return {
    choices,
    picked: choices.find(({ value }) => value === asked)?.value ?? null,
    baseCurrency: settings.baseCurrency,
    today,
    dividend: dividends.find((one) => one.day === day) ?? null,
    requestId: crypto.randomUUID(),
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  return await keepingDraft(
    async () => {
      const read = newEntryIn(form)
      const saved = read.ok ? await recordOnce(cms, read.value) : read
      if (!saved.ok) {
        return data({ failure: onForm(saved.failure), draft: draftOf(form) }, { status: 400 })
      }
      const { holding, id } = saved.value
      throw redirect(`/holdings/${holding}/transactions?saved=added&id=${id}`)
    },
    (failure) => data({ failure, draft: draftOf(form) }, { status: 400 }),
  )
}

export const ErrorBoundary = RouteErrorBoundary

export default function NewTransaction({ loaderData, actionData }: Route.ComponentProps) {
  const { choices, picked, baseCurrency, today, dividend, requestId } = loaderData
  const failure = actionData?.failure ?? NO_FAILURE
  const opening: Draft = {
    date: today,
    holding: picked ?? '',
    ...(dividend === null ? {} : dividendDraft(dividend)),
  }
  const draft: Draft = actionData?.draft ?? opening
  return (
    <div className="max-w-xl space-y-6">
      <PageHeading kicker={t('New')} title={t('Record a transaction')} />
      {choices.length === 0 ? (
        <EmptyState
          title={t('Nothing to record it on')}
          action={<ButtonLink to="/holdings/new">{t('Add a holding')}</ButtonLink>}
        >
          {t('A transaction belongs to a holding. Add the holding first.')}
        </EmptyState>
      ) : (
        <>
          <p className="text-sm leading-relaxed text-ink-soft">
            {dividend === null ? (
              t(
                'Something that already happened: a purchase, a sale, or income that reached you. Nothing is bought or sold here.',
              )
            ) : (
              <>
                {rich('{dividendFacts} Enter what reached you, and the day it did.', {
                  dividendFacts: <DividendFacts dividend={dividend} />,
                })}
              </>
            )}
          </p>
          <Form method="post" className="space-y-5">
            <FailureNotice failure={failure} />
            <input type="hidden" name="requestId" value={draft['requestId'] ?? requestId} />
            <TransactionFields
              draft={draft}
              errors={failure.fields}
              baseCurrency={baseCurrency}
              holdings={choices}
            />
            <SubmitRow
              label={t('Record transaction')}
              busyLabel={t('Recording…')}
              cancelTo={picked === null ? '/transactions' : `/holdings/${picked}/transactions`}
            />
          </Form>
        </>
      )}
    </div>
  )
}
