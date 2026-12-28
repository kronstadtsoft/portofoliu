import type { PortfolioReturn, ReturnFigures } from '@portfolio/shared'
import { Link } from 'react-router'
import { OverTime } from '../components/return-over-time'
import { Gained, IndexPanel } from '../components/returns'
import { RouteErrorBoundary } from '../components/route-error'
import { Ledger, LedgerBody, LedgerHead, Row, Td, Th } from '../components/table'
import {
  ButtonLink,
  Card,
  EmptyState,
  KICKER,
  Money,
  PageHeading,
  QUIET_LINK,
  Stat,
  toneFor,
} from '../components/ui'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { counted, formatDay, formatSignedPct } from '../lib/formats'
import { LEFT_OUT_LINES } from '../lib/transactions'
import { readWholeReturn, shownOverTime } from '../lib/transactions.server'
import type { Route } from './+types/return'

export function meta() {
  return [{ title: 'Return — Portofoliu' }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const { overTime, ...whole } = await readWholeReturn(cmsReader(env, request), {
    overTime: true,
  })
  return { ...whole, overTime: shownOverTime(overTime, new URL(request.url).searchParams) }
}

export const ErrorBoundary = RouteErrorBoundary

function Rate({ rate }: { rate: number | null }) {
  return rate === null ? '—' : <span className={toneFor(rate)}>{formatSignedPct(rate)}</span>
}

const staleLine = (stale: number): string | undefined =>
  stale === 0
    ? undefined
    : `${counted(stale, 'holding has', 'holdings have')} an old price, value or exchange rate.`

function WholePanel({
  whole,
  currency,
  stale,
}: {
  whole: ReturnFigures
  currency: string
  stale: number
}) {
  const start = formatDay(whole.since)
  return (
    <section
      aria-label="Return"
      className="grid gap-x-6 gap-y-6 min-[30rem]:grid-cols-2 sm:grid-cols-3"
    >
      <Stat
        label={whole.yearly ? 'Return per year' : 'Return'}
        footnote={
          whole.yearly
            ? `Money-weighted, since ${start}: it counts when each amount went in and came out.`
            : `Since ${start}, on everything you bought. A yearly figure needs a full year.`
        }
      >
        <Rate rate={whole.rate} />
      </Stat>
      <Stat label="Gained in total" footnote="Sold, held and received, less fees.">
        <Gained amount={whole.total} currency={currency} />
      </Stat>
      <Stat label="Worth today" footnote={staleLine(stale)}>
        <Money amount={whole.value} currency={currency} />
      </Stat>
      <Stat label="Bought in total" footnote="Also with money from earlier sales.">
        <Money amount={whole.invested} currency={currency} />
      </Stat>
      <Stat label="Income">
        <Money amount={whole.income} currency={currency} />
      </Stat>
      <Stat label="Separate fees">
        <Money amount={whole.fees} currency={currency} />
      </Stat>
    </section>
  )
}

function ByHolding({ rows, currency }: { rows: PortfolioReturn['counted']; currency: string }) {
  return (
    <section aria-label="By holding" className="space-y-3">
      <h2 className={KICKER}>By holding</h2>
      <Card className="min-w-0 px-4 pb-1 sm:px-5">
        <Ledger label="Return by holding">
          <LedgerHead>
            <Th>Holding</Th>
            <Th align="right">Return</Th>
            <Th align="right" flush={true}>
              Gained
            </Th>
          </LedgerHead>
          <LedgerBody>
            {rows.map(({ holdingId, name, rate, yearly, total, stale }) => (
              <Row key={holdingId}>
                <Td className="[overflow-wrap:anywhere]">
                  <Link to={`/holdings/${holdingId}/transactions`} className={QUIET_LINK}>
                    {name}
                  </Link>
                  {stale ? (
                    <span className="block text-xs text-flag">Old price or value</span>
                  ) : null}
                </Td>
                <Td align="right" className="whitespace-nowrap">
                  <Rate rate={rate} />
                  <span className="block text-xs text-ink-faint">
                    {yearly ? 'per year' : 'in total'}
                  </span>
                </Td>
                <Td align="right" flush={true} className="whitespace-nowrap">
                  <Gained amount={total} currency={currency} />
                </Td>
              </Row>
            ))}
          </LedgerBody>
        </Ledger>
      </Card>
    </section>
  )
}

function LeftOut({ rows }: { rows: PortfolioReturn['leftOut'] }) {
  if (rows.length === 0) {
    return null
  }
  return (
    <section aria-label="Not counted" className="space-y-3">
      <h2 className={KICKER}>Not counted</h2>
      <ul className="space-y-2 text-sm">
        {rows.map(({ holdingId, name, gap }) => (
          <li key={holdingId} className="[overflow-wrap:anywhere]">
            <Link to={`/holdings/${holdingId}/transactions`} className={QUIET_LINK}>
              {name}
            </Link>
            <span className="block text-xs text-ink-faint">{LEFT_OUT_LINES[gap]}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Says how much of the ledger the figure stands for, before the figure. */
const coverage = ({
  counted: parts,
  leftOut,
}: Pick<PortfolioReturn, 'counted' | 'leftOut'>): string => {
  const base = `${counted(parts.length, 'holding', 'holdings')} counted, sold ones included.`
  return leftOut.length === 0
    ? base
    : `${base} ${counted(leftOut.length, 'holding is', 'holdings are')} not counted: see why below.`
}

export default function WholeReturn({ loaderData }: Route.ComponentProps) {
  const { currency, whole, counted: parts, leftOut, indexes } = loaderData
  return (
    <div className="max-w-3xl space-y-8">
      <PageHeading
        kicker="Holdings"
        title="Return"
        aside={
          <ButtonLink to="/transactions" variant="quiet">
            Transactions
          </ButtonLink>
        }
      />
      {whole === null ? (
        <EmptyState
          title="No return yet"
          action={<ButtonLink to="/transactions/import">Import from a file</ButtonLink>}
        >
          Record what you bought and sold, from the first purchase. This page then shows what your
          investments returned together, and what the same money would have made in an index.
        </EmptyState>
      ) : (
        <>
          <p className="-mt-4 text-xs text-ink-faint">
            {coverage(loaderData)} Debts, and cash without a recorded purchase, are left out.
            Amounts in another currency are converted at the rate of their day, so exchange rates
            are part of the return.
          </p>
          <WholePanel
            whole={whole}
            currency={currency}
            stale={parts.filter((part) => part.stale).length}
          />
          <OverTime shown={loaderData.overTime} yearlyAbove={whole.yearly} />
          <IndexPanel
            subject="Your investments"
            performance={{ ...whole, currency }}
            indexes={indexes}
          />
          {indexes.length > 0 ? null : (
            <p className="text-xs text-ink-soft">
              No comparison with an index is shown. It needs index prices for every day you bought
              or sold, and an index that would have had enough to pay what you took out.
            </p>
          )}
          <ByHolding rows={parts} currency={currency} />
        </>
      )}
      <LeftOut rows={leftOut} />
    </div>
  )
}
