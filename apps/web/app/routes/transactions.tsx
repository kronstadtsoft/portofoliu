import { factorsTo, type LedgerTransaction } from '@portfolio/shared'
import { data, redirect } from 'react-router'
import { UnrecordedDividends } from '../components/dividends'
import { ExpectedIncomeSection } from '../components/expected-income'
import { FailureNotice } from '../components/form'
import { RouteErrorBoundary } from '../components/route-error'
import { Ledger, LedgerBody, LedgerHead, Row, Td, Th } from '../components/table'
import { TransactionsTable } from '../components/transactions-table'
import {
  ButtonLink,
  Card,
  EmptyState,
  KICKER,
  Money,
  PageHeading,
  SavedNotice,
} from '../components/ui'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { dividendsToRecord, skipDividend } from '../lib/dividends.server'
import { counted } from '../lib/formats'
import { textOf, todayIso } from '../lib/ledger-fields'
import { NO_FAILURE } from '../lib/payload-errors'
import { computePortfolio } from '../lib/portfolio.server'
import { requireRowId } from '../lib/row.server'
import { distinctNames, type IncomeRow, type IncomeView, incomeOf } from '../lib/transactions'
import {
  incomeFilter,
  latestTransactions,
  listTransactions,
  readExpected,
} from '../lib/transactions.server'
import { importedTradesNotice } from '../lib/transactions-import'
import type { Route } from './+types/transactions'

const whole = (entries: readonly LedgerTransaction[]) => ({ entries, count: entries.length })

export function meta() {
  return [{ title: 'Transactions and income — Portofoliu' }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const { searchParams } = new URL(request.url)
  const all = searchParams.has('all')
  const [portfolio, received, latest] = await Promise.all([
    computePortfolio(cms),
    listTransactions(cms, incomeFilter),
    all ? listTransactions(cms).then(whole) : latestTransactions(cms),
  ])
  const { baseCurrency } = portfolio.breakdown
  const names = distinctNames(portfolio.holdings, portfolio.accounts)
  const today = todayIso(portfolio.timeZone)
  const named = {
    ...portfolio,
    holdings: portfolio.holdings.map((row) => ({ ...row, name: names.get(row.id) ?? row.name })),
  }
  const [dividends, expected] = await Promise.all([
    dividendsToRecord(cms, named.holdings, named, today),
    readExpected(cms, named, received),
  ])
  return {
    dividends,
    expected,
    baseCurrency,
    shown: latest.entries,
    count: latest.count,
    names,
    notice: importedTradesNotice(searchParams),
    income: incomeOf(received, names, factorsTo(portfolio.fxRates, baseCurrency), today),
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
  return (
    <Card className="min-w-0 px-4 pb-1 sm:px-5">
      <Ledger label={label}>
        <LedgerHead>
          <Th>{head}</Th>
          <Th align="right" flush={true}>
            Received
          </Th>
        </LedgerHead>
        <LedgerBody>
          {rows.map((row) => (
            <Row key={row.key}>
              <Td className="[overflow-wrap:anywhere]">{row.label}</Td>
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
    <section aria-label="Income" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <div>
          <h2 className={KICKER}>Income in the last 12 months</h2>
          <p className="mt-1 text-xs text-ink-faint">
            Dividends and interest you recorded, at today’s exchange rates.
            {income.unconverted === 0
              ? null
              : ` ${counted(income.unconverted, 'entry is', 'entries are')} left out because no exchange rate is stored.`}
          </p>
        </div>
        <Money amount={income.lastYear} currency={currency} className="text-lg" />
      </div>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <IncomeTable label="Income by year" head="Year" rows={income.byYear} currency={currency} />
        {income.byHolding.length === 0 ? null : (
          <IncomeTable
            label="Income by holding in the last 12 months"
            head="Last 12 months"
            rows={income.byHolding}
            currency={currency}
          />
        )}
      </div>
    </section>
  )
}

export default function Transactions({ loaderData, actionData }: Route.ComponentProps) {
  const { dividends, expected, baseCurrency, shown, count, names, income, notice } = loaderData
  return (
    <div className="max-w-3xl space-y-8">
      <PageHeading
        kicker="Holdings"
        title="Transactions and income"
        aside={
          <div className="flex flex-wrap gap-3">
            <ButtonLink to="/transactions/import" variant="quiet">
              Import
            </ButtonLink>
            <ButtonLink to="/transactions/new">Record transaction</ButtonLink>
          </div>
        }
      />
      {notice === null ? null : <SavedNotice to="/transactions">{notice}</SavedNotice>}
      <FailureNotice failure={actionData?.failure ?? NO_FAILURE} />
      <UnrecordedDividends dividends={dividends} />
      {income === null ? null : <Income income={income} currency={baseCurrency} />}
      <ExpectedIncomeSection expected={expected} />
      {count === 0 ? (
        <EmptyState
          title="No transactions yet"
          action={<ButtonLink to="/transactions/import">Import from a file</ButtonLink>}
        >
          Record what you bought, sold and received in dividends and interest. Each holding then
          shows its real return, and this page shows your income.
        </EmptyState>
      ) : (
        <section aria-label="All transactions" className="space-y-4">
          <TransactionsTable entries={shown} names={names} />
          {shown.length === count ? null : (
            <ButtonLink to="/transactions?all=1" variant="quiet">
              Show all {count}
            </ButtonLink>
          )}
        </section>
      )}
    </div>
  )
}
