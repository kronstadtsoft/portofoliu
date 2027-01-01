import { SUMMARY_PERIODS, type SummaryPeriod, summaryPeriodOf } from '@portfolio/shared'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { eventHref, TypeChip } from '../components/calendar-grid'
import { Gained } from '../components/returns'
import { RouteErrorBoundary } from '../components/route-error'
import {
  ButtonLink,
  Card,
  ChoiceLinks,
  Delta,
  EmptyState,
  KICKER,
  Money,
  PageHeading,
  QUIET_LINK,
  Stat,
} from '../components/ui'
import { counted, phrase, said, t } from '../i18n/text'
import { firedLine } from '../lib/alerts'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { formatDay } from '../lib/formats'
import { type PeriodSummary, readPeriodSummary } from '../lib/period-summary.server'
import type { Route } from './+types/summary'

const PERIOD_LABELS: Record<SummaryPeriod, string> = {
  '7d': phrase('7 days'),
  '30d': phrase('30 days'),
  'last-month': phrase('Last month'),
}

export function meta() {
  return [{ title: t('Summary — Portofoliu') }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const period = summaryPeriodOf(new URL(request.url).searchParams.get('period'))
  return await readPeriodSummary(cmsReader(env, request), period, new Date())
}

export const ErrorBoundary = RouteErrorBoundary

type Change = Exclude<PeriodSummary['change'], string | null>

/** Money that moved, which is neither a gain nor a loss. */
function Moved({ amount, currency }: { amount: number; currency: string }) {
  return (
    <>
      {amount > 0 ? '+' : ''}
      <Money amount={amount} currency={currency} />
    </>
  )
}

function ChangePanel({ change, currency }: { change: Change; currency: string }) {
  const { from, to, changePct, market, traded, revalued } = change
  return (
    <section
      aria-label={t('Net worth')}
      className="grid gap-x-6 gap-y-6 min-[30rem]:grid-cols-2 sm:grid-cols-3"
    >
      <Stat
        label={t('Change in net worth')}
        footnote={changePct === null ? undefined : <Delta pct={changePct} />}
      >
        <Gained amount={to - from} currency={currency} />
      </Stat>
      <Stat label={t('At the start')} footnote={formatDay(change.since)}>
        <Money amount={from} currency={currency} />
      </Stat>
      <Stat label={t('At the end')} footnote={formatDay(change.until)}>
        <Money amount={to} currency={currency} />
      </Stat>
      <Stat
        label={t('Prices and exchange rates')}
        footnote={t('On the units you held at the start.')}
      >
        <Gained amount={market} currency={currency} />
      </Stat>
      <Stat
        label={t('Bought, sold, added, removed')}
        footnote={t(
          'What you sold in full counts at its value at the start. The cash counts once you record it.',
        )}
      >
        <Moved amount={traded} currency={currency} />
      </Stat>
      <Stat
        label={t('Values you entered')}
        footnote={t('Cash, debts, property and other values kept by hand.')}
      >
        <Moved amount={revalued} currency={currency} />
      </Stat>
    </section>
  )
}

function Movers({
  title,
  rows,
  currency,
}: {
  title: string
  rows: Change['up']
  currency: string
}) {
  if (rows.length === 0) {
    return null
  }
  return (
    <Panel title={title}>
      <ul className="divide-y divide-hairline text-sm">
        {rows.map(({ holdingId, name, amount, changePct, exists }) => (
          <li key={holdingId} className="flex items-baseline justify-between gap-4 py-2.5">
            {exists ? (
              <Link
                to={`/holdings/${holdingId}/transactions`}
                className="min-w-0 underline-offset-2 [overflow-wrap:anywhere] hover:underline"
              >
                {name}
              </Link>
            ) : (
              <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
            )}
            <span className="text-right whitespace-nowrap">
              <Gained amount={amount} currency={currency} />
              <span className="block">
                <Delta pct={changePct} />
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="min-w-0">
      <Card className="h-full px-5 py-4">
        <h2 className={KICKER}>{title}</h2>
        <div className="mt-1">{children}</div>
      </Card>
    </section>
  )
}

function Unread({ title }: { title: string }) {
  return (
    <Panel title={title}>
      <p className="py-2 text-sm text-flag">{t('This could not be read just now.')}</p>
    </Panel>
  )
}

function More({ count }: { count: number }) {
  return count === 0 ? null : (
    <p className="mt-2 text-xs text-ink-faint">{t('and {more} more', { more: count })}</p>
  )
}

function Recorded({
  recorded,
  currency,
}: {
  recorded: PeriodSummary['recorded']
  currency: string
}) {
  if (recorded === null) {
    return <Unread title={t('Transactions')} />
  }
  const { bought, sold, income, fees, unconverted } = recorded
  const trades = [
    ...(bought === 0 ? [] : [counted(bought, 'purchase', 'purchases')]),
    ...(sold === 0 ? [] : [counted(sold, 'sale', 'sales')]),
  ]
  const quiet = trades.length === 0 && income === 0 && fees === 0 && unconverted === 0
  return (
    <Panel title={t('Transactions')}>
      {quiet ? (
        <p className="py-2 text-sm text-ink-soft">{t('None recorded in these days.')}</p>
      ) : (
        <dl className="divide-y divide-hairline text-sm">
          {trades.length === 0 ? null : (
            <Line label={t('Bought and sold')}>
              <Link to="/transactions" className="underline-offset-2 hover:underline">
                {trades.join(', ')}
              </Link>
            </Line>
          )}
          {income === 0 ? null : (
            <Line label={t('Dividends and interest')}>
              <Money amount={income} currency={currency} />
            </Line>
          )}
          {fees === 0 ? null : (
            <Line label={t('Separate fees')}>
              <Money amount={fees} currency={currency} />
            </Line>
          )}
        </dl>
      )}
      {income === 0 && fees === 0 ? null : (
        <p className="mt-2 text-xs text-ink-faint">{t('At the exchange rates of today.')}</p>
      )}
      {unconverted === 0 ? null : (
        <p className="mt-2 text-xs text-flag">
          {t('{count} out of the sums: no exchange rate is stored for the currency.', {
            count: counted(unconverted, 'transaction is', 'transactions are'),
          })}
        </p>
      )}
    </Panel>
  )
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="text-ink-soft">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  )
}

function Alerts({ alerts }: { alerts: PeriodSummary['alerts'] }) {
  if (alerts === null) {
    return <Unread title={t('Alerts')} />
  }
  return alerts.rows.length === 0 ? null : (
    <Panel title={t('Alerts')}>
      <ul className="divide-y divide-hairline text-sm">
        {alerts.rows.map(({ id, message, ago }) => (
          <li key={id} className="py-2.5 [overflow-wrap:anywhere]">
            {firedLine(message)}
            <span className="block text-xs text-ink-faint">{ago}</span>
          </li>
        ))}
      </ul>
      <More count={alerts.more} />
    </Panel>
  )
}

function Notes({ notes }: { notes: PeriodSummary['notes'] }) {
  if (notes === null) {
    return <Unread title={t('Research you last changed in these days')} />
  }
  return notes.rows.length === 0 ? null : (
    <Panel title={t('Research you last changed in these days')}>
      <ul className="divide-y divide-hairline text-sm">
        {notes.rows.map(({ id, company }) => (
          <li key={id} className="py-2.5 [overflow-wrap:anywhere]">
            <Link to={`/research/${id}`} className="underline-offset-2 hover:underline">
              {company}
            </Link>
          </li>
        ))}
      </ul>
      <More count={notes.more} />
    </Panel>
  )
}

function ComingUp({ events, until }: { events: PeriodSummary['events']; until: string | null }) {
  if (until === null) {
    return null
  }
  const title = t('Coming up, until {day}', { day: formatDay(until) ?? '' })
  if (events === null) {
    return <Unread title={title} />
  }
  return (
    <Panel title={title}>
      {events.rows.length === 0 ? (
        <p className="py-2 text-sm text-ink-soft">{t('Nothing in your calendar by then.')}</p>
      ) : (
        <ul className="divide-y divide-hairline text-sm">
          {events.rows.map(({ id, title: name, type, date }) => (
            <li key={id} className="py-2.5 [overflow-wrap:anywhere]">
              <Link to={eventHref(id)} className="underline-offset-2 hover:underline">
                {name}
              </Link>
              <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-faint">
                {date}
                <TypeChip type={type} />
              </span>
            </li>
          ))}
        </ul>
      )}
      <More count={events.more} />
      <p className="mt-2">
        <Link to="/calendar" className={QUIET_LINK}>
          {t('Open the calendar')}
        </Link>
      </p>
    </Panel>
  )
}

export default function Summary({ loaderData }: Route.ComponentProps) {
  const { period, empty, currency, first, last, eventsUntil } = loaderData
  const change = typeof loaderData.change === 'string' ? null : loaderData.change
  return (
    <div className="max-w-3xl space-y-8">
      <PageHeading
        kicker={t('Net worth')}
        title={t('Summary')}
        aside={
          <ChoiceLinks
            label={t('Period')}
            choices={SUMMARY_PERIODS.map((key) => ({
              key,
              name: said(PERIOD_LABELS[key]),
              to: key === '7d' ? '/summary' : `/summary?period=${key}`,
            }))}
            chosen={period}
          />
        }
      />
      {empty ? (
        <EmptyState
          title={t('Nothing to sum up yet')}
          action={<ButtonLink to="/holdings/new">{t('Add a holding')}</ButtonLink>}
        >
          {t('Add what you own. This page then shows what changed in a week or a month, and why.')}
        </EmptyState>
      ) : (
        <>
          <p className="-mt-4 text-xs text-ink-faint">
            {t('{first} to {last}', { first: formatDay(first) ?? '', last: formatDay(last) ?? '' })}
          </p>
          {change === null ? (
            <p className="text-sm text-ink-soft">
              {loaderData.change === null
                ? t('This could not be read just now.')
                : t(
                    'The change in net worth needs a stored total in {currency} from the start of these days. One is kept for each day.',
                    { currency },
                  )}
            </p>
          ) : (
            <>
              <ChangePanel change={change} currency={currency} />
              {change.leftOut.length === 0 ? null : (
                <p className="text-xs text-flag [overflow-wrap:anywhere]">
                  {t(
                    'Left out of both totals, because a price or an exchange rate was missing at one end, or a stock split makes the two days impossible to compare: {names}.',
                    { names: change.leftOut.join(', ') },
                  )}
                </p>
              )}
            </>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Movers title={t('Rose the most')} rows={change?.up ?? []} currency={currency} />
            <Movers title={t('Fell the most')} rows={change?.down ?? []} currency={currency} />
            <Recorded recorded={loaderData.recorded} currency={currency} />
            <ComingUp events={loaderData.events} until={eventsUntil} />
            <Alerts alerts={loaderData.alerts} />
            <Notes notes={loaderData.notes} />
          </div>
        </>
      )}
    </div>
  )
}
