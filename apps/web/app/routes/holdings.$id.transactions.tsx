import { type IndexReturn, LIABILITY_KIND, type Performance } from '@portfolio/shared'
import type { ReactNode } from 'react'
import { data, Form, redirect } from 'react-router'
import { FailureNotice } from '../components/form'
import { RouteErrorBoundary } from '../components/route-error'
import { HEAD_ROW } from '../components/table'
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
import { asRecord, asRelationId } from '../lib/cms-json'
import { cmsReader, keepingDraft } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { formatDay, formatSignedPct, rounded } from '../lib/formats'
import { EDITED_FROM, savedOf } from '../lib/ledger-fields'
import { saveEdited } from '../lib/ledger-write.server'
import { NO_FAILURE } from '../lib/payload-errors'
import { refreshAfterSave } from '../lib/portfolio.server'
import { notFound, requireRow, requireRowId } from '../lib/row.server'
import { ENTRIES_SHOWN, GAP_LINES, savedLine } from '../lib/transactions'
import { readHoldingTransactions } from '../lib/transactions.server'
import type { Route } from './+types/holdings.$id.transactions'

export function meta({ loaderData }: Route.MetaArgs) {
  const name = loaderData === undefined ? '' : `${loaderData.name}: `
  return [{ title: `${name}transactions — Portofoliu` }]
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const id = requireRowId(params.id)
  const found = await readHoldingTransactions(cms, id)
  if (found === null) {
    throw notFound()
  }
  const { holding, entries, baseCurrency, read, indexes } = found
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
    baseCurrency,
    value: holding.manualValue,
    updatedAt: holding.updatedAt ?? '',
    read,
    indexes,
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

function ReturnRow({
  children,
  total,
  rate,
  currency,
}: {
  children: ReactNode
  total: number
  rate: number | null
  currency: string
}) {
  return (
    <tr className="border-hairline border-b">
      <th scope="row" className="py-2 text-left font-normal">
        {children}
      </th>
      <td className="figure py-2 text-right">{rate === null ? '—' : formatSignedPct(rate)}</td>
      <td className="figure py-2 text-right">
        <Gained amount={total} currency={currency} />
      </td>
    </tr>
  )
}

/** What the same amounts, on the same days, would have made in an index. */
function IndexPanel({
  performance,
  indexes,
}: {
  performance: Performance
  indexes: readonly IndexReturn[]
}) {
  const { currency, total, rate, yearly } = performance
  if (indexes.length === 0) {
    return null
  }
  return (
    <section aria-label="The same money in an index" className="space-y-3">
      <h2 className="font-display text-xl font-medium tracking-tightest">
        The same money in an index
      </h2>
      <table className="w-full text-sm">
        <thead>
          <tr className={HEAD_ROW}>
            <th scope="col" className="py-2 font-medium">
              Index
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              {yearly ? 'Return per year' : 'Return'}
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              Gained in total
            </th>
          </tr>
        </thead>
        <tbody>
          <ReturnRow total={total} rate={rate} currency={currency}>
            <strong>This holding</strong>
          </ReturnRow>
          {indexes.map(({ series, name, ...made }) => (
            <ReturnRow key={series} {...made} currency={currency}>
              {name}
            </ReturnRow>
          ))}
        </tbody>
      </table>
      <p className="text-ink-soft text-xs">
        Each amount you paid or received goes in or out of the index on the same day, dividends
        reinvested. FTSE All-World, MSCI World and BET are read from a fund that follows them, so
        its costs are included. An index is left out when it has no prices for those days, or could
        not have paid what you took out. A comparison with the past, not advice.
      </p>
    </section>
  )
}

export default function HoldingTransactions({ loaderData, actionData }: Route.ComponentProps) {
  const { id, name, shown, count, value, updatedAt, baseCurrency, read, indexes, notice } =
    loaderData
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
      <FailureNotice failure={actionData?.failure ?? NO_FAILURE} />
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
            <>
              <PerformancePanel performance={read.performance} />
              <IndexPanel performance={read.performance} indexes={indexes} />
            </>
          ) : (
            <Notice title="Return">
              <p>{GAP_LINES[read.gap]}</p>
              {read.gap === 'outdated' && value !== null ? (
                <Form method="post" className="mt-4">
                  <input type="hidden" name={EDITED_FROM} value={updatedAt} />
                  <Button type="submit" variant="quiet">
                    It is worth{' '}
                    <Money amount={value.amount} currency={value.currency ?? baseCurrency} /> now
                  </Button>
                </Form>
              ) : null}
            </Notice>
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
