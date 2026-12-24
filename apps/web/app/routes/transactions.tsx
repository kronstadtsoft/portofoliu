import { useState } from 'react'
import { RouteErrorBoundary } from '../components/route-error'
import { Ledger, LedgerBody, LedgerHead, Row, Td, Th } from '../components/table'
import { TransactionsTable } from '../components/transactions-table'
import { Button, ButtonLink, Card, EmptyState, KICKER, Money, PageHeading } from '../components/ui'
import { getSettings, listHoldings, readMarket } from '../lib/cms-docs.server'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { counted } from '../lib/formats'
import { todayIso } from '../lib/ledger-fields'
import { type IncomeRow, type IncomeView, incomeOf } from '../lib/transactions'
import { factorBetween, listTransactions } from '../lib/transactions.server'
import type { Route } from './+types/transactions'

const SHOWN = 50

export function meta() {
  return [{ title: 'Transactions and income — Portofoliu' }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const [settings, holdings, market, entries] = await Promise.all([
    getSettings(cms),
    listHoldings(cms),
    readMarket(cms, 'mine'),
    listTransactions(cms),
  ])
  const { baseCurrency, timeZone } = settings
  const names = new Map(holdings.map(({ id, name }) => [id, name]))
  return {
    baseCurrency,
    entries,
    names,
    income: incomeOf(
      entries,
      names,
      (currency) => factorBetween(market, currency, baseCurrency),
      todayIso(timeZone),
    ),
  }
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

export default function Transactions({ loaderData }: Route.ComponentProps) {
  const { baseCurrency, entries, names, income } = loaderData
  const [all, setAll] = useState(false)
  const shown = all ? entries : entries.slice(0, SHOWN)
  return (
    <div className="max-w-3xl space-y-8">
      <PageHeading
        kicker="Holdings"
        title="Transactions and income"
        aside={<ButtonLink to="/transactions/new">Record transaction</ButtonLink>}
      />
      {income === null ? null : <Income income={income} currency={baseCurrency} />}
      {entries.length === 0 ? (
        <EmptyState title="No transactions yet">
          Record what you bought, sold and received in dividends and interest. Each holding then
          shows its real return, and this page shows your income.
        </EmptyState>
      ) : (
        <section aria-label="All transactions" className="space-y-4">
          <TransactionsTable entries={shown} names={names} />
          {shown.length === entries.length ? null : (
            <Button
              type="button"
              variant="quiet"
              onClick={() => {
                setAll(true)
              }}
            >
              Show all {entries.length}
            </Button>
          )}
        </section>
      )}
    </div>
  )
}
