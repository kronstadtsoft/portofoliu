import { LIABILITY_KIND, type Performance } from '@portfolio/shared'
import { data, Form, redirect } from 'react-router'
import { UnrecordedDividends } from '../components/dividends'
import { FailureNotice } from '../components/form'
import { Gained, IndexPanel } from '../components/returns'
import { RouteErrorBoundary } from '../components/route-error'
import { TransactionsTable } from '../components/transactions-table'
import {
  Button,
  ButtonLink,
  EmptyState,
  Money,
  Notice,
  PageHeading,
  SavedNotice,
  Stat,
  toneFor,
} from '../components/ui'
import { rich, said, t } from '../i18n/text'
import { asRecord, asRelationId } from '../lib/cms-json'
import { cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { formatDay, formatDayOf, formatSignedPct } from '../lib/formats'
import { EDITED_FROM, savedOf } from '../lib/ledger-fields'
import { saveEdited } from '../lib/ledger-write.server'
import { NO_FAILURE } from '../lib/payload-errors'
import { refreshAfterSave } from '../lib/portfolio.server'
import { notFound, requireRow, requireRowId } from '../lib/row.server'
import { ratioLabel } from '../lib/split-notices'
import { ENTRIES_SHOWN, GAP_LINES, savedLine } from '../lib/transactions'
import { readHoldingTransactions } from '../lib/transactions.server'
import type { Route } from './+types/holdings.$id.transactions'

export function meta({ loaderData }: Route.MetaArgs) {
  return [
    {
      title: `${loaderData === undefined ? t('Transactions') : t('{name}: transactions', { name: loaderData.name })} — Portofoliu`,
    },
  ]
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const found = await readHoldingTransactions(cms, id)
  if (found === null) {
    throw notFound()
  }
  const { holding, entries, dividends, baseCurrency, read, indexes, splits, timeZone } = found
  if (holding.kind === LIABILITY_KIND) {
    throw redirect(`/holdings/${id}/edit`)
  }
  const { searchParams } = new URL(request.url)
  const saved = savedOf(searchParams)
  return {
    id,
    name: holding.name,
    dividends,
    shown: searchParams.has('all') ? entries : entries.slice(0, ENTRIES_SHOWN),
    count: entries.length,
    baseCurrency,
    value: holding.manualValue,
    updatedAt: holding.updatedAt ?? '',
    read,
    indexes,
    splits: splits.map(({ at, ratio }) =>
      t('{ratioLabel} split on {dayOf}.', {
        ratioLabel: ratioLabel(ratio),
        dayOf: formatDayOf(at, timeZone),
      }),
    ),
    notice: savedLine(
      saved,
      entries.find((entry) => entry.id === saved?.id),
      holding.closedAt !== null,
    ),
  }
}

/** Dates the hand-written value today, for a member who says that it already counts the trade. */
export async function action({ request, params, context }: Route.ActionArgs) {
  const { env, ctx } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const form = await request.formData()
  return await keepingDraft(
    async () => {
      const path = `/api/holdings/${id}`
      const doc = requireRow(await cms.readMaybe(`${path}?depth=0`))
      const value = asRecord(doc['manualValue'])
      const manualValue = { ...value, asOf: new Date().toISOString() }
      const saved = await saveEdited(cms, path, { manualValue }, form)
      if (!saved.ok) {
        return data({ failure: saved.failure }, { status: 400 })
      }
      ctx.waitUntil(refreshAfterSave(env, asRelationId(doc['owner']) ?? saved.owner ?? request))
      throw redirect(`/holdings/${id}/transactions`)
    },
    (failure) => data({ failure }, { status: 400 }),
  )
}

export const ErrorBoundary = RouteErrorBoundary

function PerformancePanel({ performance }: { performance: Performance }) {
  const { currency, rate, yearly, since } = performance
  const start = formatDay(since)
  return (
    <section aria-label={t('Return')} className="space-y-4">
      <div className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-3 sm:gap-x-8">
        <Stat
          label={yearly ? t('Return per year') : t('Return')}
          footnote={
            yearly
              ? t(
                  'Money-weighted, since {start}: it counts when each amount went in and came out.',
                  { start },
                )
              : t('Since {start}, on everything you paid in. A yearly figure needs a full year.', {
                  start,
                })
          }
        >
          {rate === null ? '—' : <span className={toneFor(rate)}>{formatSignedPct(rate)}</span>}
        </Stat>
        <Stat label={t('Gained in total')} footnote={t('Sold, held and received, less fees.')}>
          <Gained amount={performance.total} currency={currency} />
        </Stat>
        <Stat label={t('Paid in')}>
          <Money amount={performance.invested} currency={currency} />
        </Stat>
        <Stat
          label={t('On what you sold')}
          footnote={t('Against the average cost. Not a tax figure.')}
        >
          <Gained amount={performance.realised} currency={currency} />
        </Stat>
        <Stat label={t('On what you hold')}>
          <Gained amount={performance.unrealised} currency={currency} />
        </Stat>
        <Stat
          label={t('Income')}
          footnote={
            performance.fees === 0 ? undefined : (
              <>
                {rich('Separate fees paid: {money}', {
                  money: <Money amount={performance.fees} currency={currency} />,
                })}
              </>
            )
          }
        >
          <Money amount={performance.income} currency={currency} />
        </Stat>
      </div>
      {performance.converted ? (
        <p className="text-xs text-ink-faint">
          {t(
            'In {currency}. Amounts in another currency are converted at the rate of their day, so exchange rates are part of the return.',
            { currency },
          )}
        </p>
      ) : null}
    </section>
  )
}

export default function HoldingTransactions({ loaderData, actionData }: Route.ComponentProps) {
  const { id, name, dividends, shown, count, value, updatedAt, baseCurrency, read, indexes } =
    loaderData
  const { notice, splits } = loaderData
  const add = `/transactions/new?holding=${id}`
  return (
    <div className="max-w-3xl space-y-8">
      <PageHeading
        kicker={t('Transactions')}
        title={name}
        aside={
          <>
            <ButtonLink to={`/holdings/${id}/edit`} variant="quiet">
              {t('Edit holding')}
            </ButtonLink>
            <ButtonLink to={add}>{t('Record transaction')}</ButtonLink>
          </>
        }
      />
      <FailureNotice failure={actionData?.failure ?? NO_FAILURE} />
      {notice === null ? null : (
        <SavedNotice to={`/holdings/${id}/transactions`}>{notice}</SavedNotice>
      )}
      <UnrecordedDividends dividends={dividends} onHolding={true} />
      {count === 0 ? (
        <EmptyState title={t('No transactions yet')}>
          {t(
            'Record what you bought, sold and received. With every purchase and sale recorded, this page shows the real return, dividends and fees included.',
          )}
        </EmptyState>
      ) : (
        <>
          {read.ok ? (
            <>
              <PerformancePanel performance={read.performance} />
              <IndexPanel
                subject={t('This holding')}
                performance={read.performance}
                indexes={indexes}
              />
            </>
          ) : (
            <Notice title={t('Return')}>
              <p>{said(GAP_LINES[read.gap])}</p>
              {read.gap === 'outdated' && value !== null ? (
                <Form method="post" className="mt-4">
                  <input type="hidden" name={EDITED_FROM} value={updatedAt} />
                  <Button type="submit" variant="quiet">
                    {rich('It is worth {money} now', {
                      money: (
                        <Money amount={value.amount} currency={value.currency ?? baseCurrency} />
                      ),
                    })}
                  </Button>
                </Form>
              ) : null}
            </Notice>
          )}
          <TransactionsTable entries={shown} />
          {splits.length === 0 ? null : (
            <p className="text-xs text-ink-faint">
              {t('{value} Each quantity is shown as it was recorded.', { value: splits.join(' ') })}
            </p>
          )}
          {shown.length === count ? null : (
            <ButtonLink to={`/holdings/${id}/transactions?all=1`} variant="quiet">
              {t('Show all {count}', { count })}
            </ButtonLink>
          )}
        </>
      )}
    </div>
  )
}
