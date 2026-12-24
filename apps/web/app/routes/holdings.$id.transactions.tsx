import { LIABILITY_KIND, type Performance, performanceOf } from '@portfolio/shared'
import { redirect } from 'react-router'
import { RouteErrorBoundary } from '../components/route-error'
import { TransactionsTable } from '../components/transactions-table'
import {
  ButtonLink,
  EmptyState,
  Money,
  Notice,
  PageHeading,
  SavedNotice,
  Stat,
  toneFor,
} from '../components/ui'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { formatDay, formatSignedPct, rounded } from '../lib/formats'
import { savedOf, todayIso } from '../lib/ledger-fields'
import { computePortfolio } from '../lib/portfolio.server'
import { notFound, requireRowId } from '../lib/row.server'
import { ENTRIES_SHOWN, GAP_LINES, savedLine } from '../lib/transactions'
import { heldOf, listTransactions } from '../lib/transactions.server'
import type { Route } from './+types/holdings.$id.transactions'

export function meta({ loaderData }: Route.MetaArgs) {
  const name = loaderData === undefined ? '' : `${loaderData.name}: `
  return [{ title: `${name}transactions — Portofoliu` }]
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const [portfolio, entries] = await Promise.all([
    computePortfolio(cms),
    listTransactions(cms, { 'where[holding][equals]': id }),
  ])
  const holding = portfolio.holdings.find((row) => String(row.id) === id)
  if (holding === undefined) {
    throw notFound()
  }
  if (holding.kind === LIABILITY_KIND) {
    throw redirect(`/holdings/${id}/edit`)
  }
  const { searchParams } = new URL(request.url)
  const saved = savedOf(searchParams)
  return {
    id,
    name: holding.name,
    shown: searchParams.has('all') ? entries : entries.slice(0, ENTRIES_SHOWN),
    count: entries.length,
    read: performanceOf(entries, heldOf(holding, portfolio, entries), todayIso(portfolio.timeZone)),
    notice: savedLine(
      saved,
      entries.find((entry) => entry.id === saved?.id),
      holding.closedAt !== null,
    ),
  }
}

export const ErrorBoundary = RouteErrorBoundary

/** An amount gained or lost, with its sign and tone. */
function Gained({ amount, currency }: { amount: number; currency: string }) {
  return (
    <span className={toneFor(amount, 2)}>
      {rounded(amount, 2) > 0 ? '+' : ''}
      <Money amount={amount} currency={currency} />
    </span>
  )
}

function PerformancePanel({ performance }: { performance: Performance }) {
  const { currency, rate, yearly, since } = performance
  const start = formatDay(since)
  return (
    <section aria-label="Return" className="space-y-4">
      <div className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-3 sm:gap-x-8">
        <Stat
          label={yearly ? 'Return per year' : 'Return'}
          footnote={
            yearly
              ? `Money-weighted, since ${start}: it counts when each amount went in and came out.`
              : `Since ${start}, on everything you paid in. A yearly figure needs a full year.`
          }
        >
          {rate === null ? '—' : <span className={toneFor(rate)}>{formatSignedPct(rate)}</span>}
        </Stat>
        <Stat label="Gained in total" footnote="Sold, held and received, less fees.">
          <Gained amount={performance.total} currency={currency} />
        </Stat>
        <Stat label="Paid in">
          <Money amount={performance.invested} currency={currency} />
        </Stat>
        <Stat label="On what you sold" footnote="Against the average cost. Not a tax figure.">
          <Gained amount={performance.realised} currency={currency} />
        </Stat>
        <Stat label="On what you hold">
          <Gained amount={performance.unrealised} currency={currency} />
        </Stat>
        <Stat
          label="Income"
          footnote={
            performance.fees === 0 ? undefined : (
              <>
                Separate fees paid: <Money amount={performance.fees} currency={currency} />
              </>
            )
          }
        >
          <Money amount={performance.income} currency={currency} />
        </Stat>
      </div>
    </section>
  )
}

export default function HoldingTransactions({ loaderData }: Route.ComponentProps) {
  const { id, name, shown, count, read, notice } = loaderData
  const add = `/transactions/new?holding=${id}`
  return (
    <div className="max-w-3xl space-y-8">
      <PageHeading
        kicker="Transactions"
        title={name}
        aside={
          <>
            <ButtonLink to={`/holdings/${id}/edit`} variant="quiet">
              Edit holding
            </ButtonLink>
            <ButtonLink to={add}>Record transaction</ButtonLink>
          </>
        }
      />
      {notice === null ? null : (
        <SavedNotice to={`/holdings/${id}/transactions`}>{notice}</SavedNotice>
      )}
      {count === 0 ? (
        <EmptyState title="No transactions yet">
          Record what you bought, sold and received. With every purchase and sale recorded, this
          page shows the real return, dividends and fees included.
        </EmptyState>
      ) : (
        <>
          {read.ok ? (
            <PerformancePanel performance={read.performance} />
          ) : (
            <Notice title="Return">{GAP_LINES[read.gap]}</Notice>
          )}
          <TransactionsTable entries={shown} />
          {shown.length === count ? null : (
            <ButtonLink to={`/holdings/${id}/transactions?all=1`} variant="quiet">
              Show all {count}
            </ButtonLink>
          )}
        </>
      )}
    </div>
  )
}
