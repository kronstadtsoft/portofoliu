import { TRANSACTION_TYPE_LABELS, TRANSACTION_TYPES } from '@portfolio/shared'
import { useEffect, useRef } from 'react'
import { data, Form, Link, redirect } from 'react-router'
import { UnrecordedDividends } from '../components/dividends'
import { ExpectedIncomeSection } from '../components/expected-income'
import { FailureNotice, SEARCH_INPUT } from '../components/form'
import { RouteErrorBoundary } from '../components/route-error'
import { Ledger, LedgerBody, LedgerHead, Row, Td, Th } from '../components/table'
import { TransactionsTable } from '../components/transactions-table'
import {
  Button,
  ButtonLink,
  Card,
  Dash,
  EmptyState,
  KICKER,
  Money,
  PageHeading,
  SavedNotice,
} from '../components/ui'
import { counted, said, t } from '../i18n/text'
import { type ActivityFilter, activityFilterOf, isFiltered } from '../lib/activity-filter'
import { readAllTransactions } from '../lib/all-transactions.server'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { skipDividend } from '../lib/dividends.server'
import { textOf } from '../lib/ledger-fields'
import { NO_FAILURE } from '../lib/payload-errors'
import { requireRowId } from '../lib/row.server'
import { type IncomeRow, type IncomeView, incomeRows } from '../lib/transactions'
import { importedTradesNotice } from '../lib/transactions-import'
import type { Route } from './+types/transactions'

export function meta() {
  return [{ title: t('Transactions and income — Portofoliu') }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const { searchParams } = new URL(request.url)
  const filter = activityFilterOf(searchParams)
  const {
    entries,
    names: named,
    income,
    ...rest
  } = await readAllTransactions(cms, searchParams.has('all'), filter)
  const names = new Map(named)
  return {
    ...rest,
    filter,
    shown: entries,
    names,
    notice: importedTradesNotice(searchParams),
    income: incomeRows(income, names),
  }
}

/** Leaves out a dividend that did not reach the member, or that they do not want to record. */
export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const form = await request.formData()
  const id = requireRowId(textOf(form, 'holding'))
  const failure = await skipDividend(cmsReader(env, request), id, textOf(form, 'day'))
  if (failure !== null) {
    return data({ failure }, { status: 400 })
  }
  throw redirect(
    textOf(form, 'from') === 'holding' ? `/holdings/${id}/transactions` : '/transactions',
  )
}

export const ErrorBoundary = RouteErrorBoundary

function IncomeTable({
  label,
  head,
  rows,
  currency,
}: {
  label: string
  head: string
  rows: readonly IncomeRow[]
  currency: string
}) {
  const taxed = rows.some(({ tax }) => typeof tax === 'number')
  return (
    <Card className="min-w-0 px-4 pb-1 sm:px-5">
      <Ledger label={label}>
        <LedgerHead>
          <Th>{head}</Th>
          {taxed ? <Th align="right">{t('Tax withheld')}</Th> : null}
          <Th align="right" flush={true}>
            {t('Received')}
          </Th>
        </LedgerHead>
        <LedgerBody>
          {rows.map((row) => (
            <Row key={row.key}>
              <Td className="[overflow-wrap:anywhere]">{row.label}</Td>
              {taxed ? (
                <Td align="right" className="whitespace-nowrap">
                  {typeof row.tax === 'number' ? (
                    <Money amount={row.tax} currency={currency} />
                  ) : (
                    <Dash />
                  )}
                </Td>
              ) : null}
              <Td align="right" flush={true} className="whitespace-nowrap">
                <Money amount={row.amount} currency={currency} />
              </Td>
            </Row>
          ))}
        </LedgerBody>
      </Ledger>
    </Card>
  )
}

function Income({ income, currency }: { income: IncomeView; currency: string }) {
  return (
    <section aria-label={t('Income')} className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <div>
          <h2 className={KICKER}>{t('Income in the last 12 months')}</h2>
          <p className="mt-1 text-xs text-ink-faint">
            {t('Dividends and interest you recorded, at today’s exchange rates.')}
            {income.unconverted === 0
              ? null
              : ` ${t('{count} left out because no exchange rate is stored.', { count: counted(income.unconverted, 'entry is', 'entries are') })}`}
          </p>
        </div>
        <Money amount={income.lastYear} currency={currency} className="text-lg" />
      </div>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <IncomeTable
          label={t('Income by year')}
          head={t('Year')}
          rows={income.byYear}
          currency={currency}
        />
        {income.byHolding.length === 0 ? null : (
          <IncomeTable
            label={t('Income by holding in the last 12 months')}
            head={t('Last 12 months')}
            rows={income.byHolding}
            currency={currency}
          />
        )}
      </div>
    </section>
  )
}

function Filters({ filter }: { filter: ActivityFilter }) {
  const form = useRef<HTMLFormElement>(null)
  // The boxes keep what was typed, so the back button and "Clear" have to fill them in again. A new
  // form for each filter would do that too, but would take the focus away.
  useEffect(() => {
    for (const [name, value] of Object.entries({ ...filter, q: filter.query })) {
      const box = form.current?.elements.namedItem(name)
      if (box instanceof HTMLInputElement || box instanceof HTMLSelectElement) {
        box.value = value
      }
    }
  }, [filter])
  return (
    <Form
      method="get"
      role="search"
      // The list is far down the page, so its filters must not send the member back up.
      preventScrollReset={true}
      aria-label={t('Find transactions')}
      ref={form}
      className="flex flex-wrap items-end gap-2"
    >
      <label className="block flex-1 basis-40">
        <span className="sr-only">{t('Holding or symbol')}</span>
        <input
          type="search"
          name="q"
          defaultValue={filter.query}
          placeholder={t('Holding or symbol')}
          className={`w-full ${SEARCH_INPUT}`}
        />
      </label>
      <label className="block">
        <span className="sr-only">{t('Type')}</span>
        <select name="type" defaultValue={filter.type} className={SEARCH_INPUT}>
          <option value="">{t('All types')}</option>
          {TRANSACTION_TYPES.map((type) => (
            <option key={type} value={type}>
              {said(TRANSACTION_TYPE_LABELS[type])}
            </option>
          ))}
        </select>
      </label>
      {(['from', 'to'] as const).map((end) => (
        <label key={end} className="flex items-center gap-2 text-sm text-ink-soft">
          {end === 'from' ? t('From') : t('To')}
          <input type="date" name={end} defaultValue={filter[end]} className={SEARCH_INPUT} />
        </label>
      ))}
      <Button type="submit" variant="quiet">
        {t('Apply')}
      </Button>
      {isFiltered(filter) ? (
        <Link
          to="/transactions"
          preventScrollReset={true}
          className="px-2 py-2 text-sm text-accent underline-offset-2 hover:underline"
        >
          {t('Clear')}
        </Link>
      ) : null}
    </Form>
  )
}

/** The address with the same filters and every entry on the page. */
const allOf = (filter: ActivityFilter): string =>
  `/transactions?${new URLSearchParams({
    ...(filter.query === '' ? {} : { q: filter.query }),
    ...(filter.type === '' ? {} : { type: filter.type }),
    ...(filter.from === '' ? {} : { from: filter.from }),
    ...(filter.to === '' ? {} : { to: filter.to }),
    all: '1',
  }).toString()}`

function Recorded({
  filter,
  shown,
  count,
  names,
}: Pick<Route.ComponentProps['loaderData'], 'filter' | 'shown' | 'count' | 'names'>) {
  return (
    <section aria-label={t('All transactions')} className="space-y-4">
      <Filters filter={filter} />
      {isFiltered(filter) ? (
        <p role="status" className="text-sm text-ink-soft">
          {count === 0
            ? t('No transaction matches.')
            : counted(count, 'transaction matches', 'transactions match')}
        </p>
      ) : null}
      {count === 0 ? null : <TransactionsTable entries={shown} names={names} />}
      {shown.length === count ? null : (
        <ButtonLink to={allOf(filter)} variant="quiet">
          {t('Show all {count}', { count })}
        </ButtonLink>
      )}
    </section>
  )
}

export default function Transactions({ loaderData, actionData }: Route.ComponentProps) {
  const { dividends, expected, baseCurrency, filter, shown, count, names, income, notice } =
    loaderData
  return (
    <div className="max-w-3xl space-y-8">
      <PageHeading
        kicker={t('Holdings')}
        title={t('Transactions and income')}
        aside={
          <div className="flex flex-wrap gap-3">
            <ButtonLink to="/transactions/import" variant="quiet">
              {t('Import')}
            </ButtonLink>
            <ButtonLink to="/transactions/new">{t('Record transaction')}</ButtonLink>
          </div>
        }
      />
      {notice === null ? null : <SavedNotice to="/transactions">{notice}</SavedNotice>}
      <FailureNotice failure={actionData?.failure ?? NO_FAILURE} />
      <UnrecordedDividends dividends={dividends} />
      {income === null ? null : <Income income={income} currency={baseCurrency} />}
      <ExpectedIncomeSection expected={expected} />
      {count === 0 && !isFiltered(filter) ? (
        <EmptyState
          title={t('No transactions yet')}
          action={<ButtonLink to="/transactions/import">{t('Import from a file')}</ButtonLink>}
        >
          {t(
            'Record what you bought, sold and received in dividends and interest. Each holding then shows its real return, and this page shows your income.',
          )}
        </EmptyState>
      ) : (
        <Recorded filter={filter} shown={shown} count={count} names={names} />
      )}
    </div>
  )
}
